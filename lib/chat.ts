"use client";

import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { recordMessageSent } from "@/lib/activity";
import { tsMillis } from "@/lib/utils";
import { attachmentPreview } from "@/lib/attachments";
import { validImageThumbnail } from "@/lib/files";
import { pushChatMessage } from "@/lib/admin/chat-push";
import type { AppUser, Attachment, Conversation, LastMention, PersonLite, ReplyRef, Role } from "@/types";

export const TEAM_ID = "team";
export const MAX_MESSAGE = 4000;
export const MAX_MENTIONS = 20;
export const EVERYONE = "everyone";
/** lastMention.{uid}.text keeps this many characters of the message. */
export const MENTION_PREVIEW = 120;
/** A typing marker older than this is ignored. */
export const TYPING_STALE_MS = 6000;
/** At most one typing write per this interval while typing. */
export const TYPING_THROTTLE_MS = 3000;

/** Deterministic id for a 1:1 chat. Firebase uids never contain "_". */
export function dmId(a: string, b: string) {
  return `dm_${[a, b].sort().join("_")}`;
}

export function dmPartner(conversationId: string, me: string): string | null {
  if (!conversationId.startsWith("dm_")) return null;
  const [, x, y] = conversationId.split("_");
  return x === me ? y : x;
}

export const isGroupRoom = (id: string) => id === TEAM_ID || id.startsWith("client_") || id.startsWith("group_");

/** The deleted-for-everyone preview text (also checked by the rules). */
export const DELETED_PREVIEW = "This message was deleted";
/** Delete-for-everyone window for your own messages (mirrors the rules). */
export const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000;

/** When I cleared this chat, or 0. */
export function clearedTime(c: Conversation | undefined, me: string) {
  return tsMillis(c?.clearedAt?.[me]);
}

/** Nothing newer than my "Clear chat": no preview, no unread badge. */
export function isClearedForMe(c: Conversation, me: string) {
  const cleared = clearedTime(c, me);
  return cleared > 0 && tsMillis(c.lastMessageAt) <= cleared;
}

/** "Delete chat" (1:1): hidden from my sidebar until a newer message arrives. */
export function isHiddenForMe(c: Conversation, me: string) {
  return !!c.hiddenFor?.includes(me) && isClearedForMe(c, me);
}

export function isUnread(c: Conversation, me: string) {
  if (!c.lastMessageAt || c.lastSenderId === me || isClearedForMe(c, me)) return false;
  return tsMillis(c.lastMessageAt) > tsMillis(c.lastRead?.[me]);
}

/** When I was last @mentioned in this room (including @everyone in Team), or 0. */
export function mentionTime(c: Conversation, me: string) {
  const mine = tsMillis(c.mentionedAt?.[me]);
  const all = c.id === TEAM_ID ? tsMillis(c.mentionedAt?.[EVERYONE]) : 0;
  const t = Math.max(mine, all);
  // A mention is always written with its message, so it can't be newer than the last message.
  // Mentions from before I cleared the chat don't count.
  return t && t <= tsMillis(c.lastMessageAt) + 1000 && t > clearedTime(c, me) ? t : 0;
}

/** Cuts to at most `max` UTF-16 units without splitting an emoji. */
export function clip(text: string, max: number) {
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

/**
 * The newest lastMention entry addressed to me (or to @everyone in Team) that I haven't
 * read yet and that wasn't written by me. Used by the mention pop-up.
 */
export function unreadLastMention(c: Conversation, me: string): LastMention | null {
  const options = [c.lastMention?.[me], c.id === TEAM_ID ? c.lastMention?.[EVERYONE] : undefined];
  let best: LastMention | null = null;
  for (const lm of options) {
    if (!lm || lm.by === me || !lm.messageId) continue;
    const t = tsMillis(lm.at);
    if (!t || t <= tsMillis(c.lastRead?.[me]) || t <= clearedTime(c, me)) continue;
    if (!best || t > tsMillis(best.at)) best = lm;
  }
  return best;
}

/** Where a mention lives, per role: the chat page, opened at that conversation and message. */
export function mentionHref(role: Role, conversationId: string, messageId: string) {
  const m = `m=${encodeURIComponent(messageId)}`;
  if (role === "client") return `/client/chat?${m}`;
  const base = role === "admin" ? "/admin/chat" : "/dashboard/chat";
  return `${base}?c=${encodeURIComponent(conversationId)}&${m}`;
}

export function hasUnreadMention(c: Conversation, me: string) {
  const t = mentionTime(c, me);
  return t > 0 && c.lastSenderId !== undefined && t > tsMillis(c.lastRead?.[me]);
}

/** Creates the shared team room the first time anyone opens chat. */
export async function ensureTeamRoom() {
  const ref = doc(db(), "conversations", TEAM_ID);
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  await setDoc(ref, { type: "group", title: "Team", members: [], createdAt: serverTimestamp() });
}

interface Sender {
  uid: string;
  name: string;
  role: Role;
}

export interface OutgoingMessage {
  /** Pre-generated message id (lets the UI track and retry the same message). */
  id: string;
  text: string;
  mentions?: string[];
  replyTo?: ReplyRef | null;
  /** Already uploaded to Storage. `text` is then an optional caption. */
  attachments?: Attachment[];
}

export function newMessageId(conversationId: string) {
  return doc(collection(db(), "conversations", conversationId, "messages")).id;
}

/**
 * Sends a message.
 * - Existing rooms use a batched write, which Firestore applies locally at once, so the
 *   bubble appears instantly (with hasPendingWrites) and the promise settles on the server ack.
 * - A 1:1 chat that doesn't exist yet is created in a transaction with its first message.
 */
export async function sendMessage(
  conversationId: string,
  sender: Sender,
  msg: OutgoingMessage,
  opts: {
    exists: boolean;
    newDirectWith?: Pick<AppUser, "id" | "name" | "role">;
    /** I "deleted" this 1:1 chat earlier: sending brings it back to my sidebar. */
    unhide?: boolean;
  },
) {
  const body = msg.text.trim().slice(0, MAX_MESSAGE);
  const atts = (msg.attachments ?? []).slice(0, 10);
  if (!body && !atts.length) return;
  const convRef = doc(db(), "conversations", conversationId);
  const msgRef = doc(convRef, "messages", msg.id);
  const preview = (atts.length ? attachmentPreview(atts, body) : body).replace(/\s+/g, " ").slice(0, 140);
  const group = isGroupRoom(conversationId);
  const mentions = group ? [...new Set(msg.mentions ?? [])].filter((m) => m !== sender.uid).slice(0, MAX_MENTIONS) : [];

  const message: Record<string, unknown> = {
    senderId: sender.uid,
    senderName: sender.name,
    senderRole: sender.role,
    text: body,
    createdAt: serverTimestamp(),
  };
  if (mentions.length) message.mentions = mentions;
  if (atts.length) {
    message.attachments = atts.map((a) => {
      const clean: Record<string, unknown> = { kind: a.kind, path: a.path, name: a.name.slice(0, 200), size: a.size, mime: a.mime };
      if (a.width) clean.width = Math.round(a.width);
      if (a.height) clean.height = Math.round(a.height);
      if (a.blur) clean.blur = a.blur;
      if (a.thumbnail !== undefined) {
        if (a.kind !== "image" || !validImageThumbnail(a.thumbnail)) throw new Error("Invalid image thumbnail.");
        clean.thumbnail = a.thumbnail;
      }
      if (a.pages) clean.pages = a.pages;
      return clean;
    });
    message.hasAttachments = true;
  }
  if (msg.replyTo) {
    message.replyTo = {
      id: msg.replyTo.id,
      senderName: msg.replyTo.senderName.slice(0, 80),
      text: msg.replyTo.text.replace(/\s+/g, " ").slice(0, 140),
    };
  }

  const last = {
    lastMessage: preview,
    lastMessageAt: serverTimestamp(),
    lastSenderId: sender.uid,
  };

  if (opts.exists || !conversationId.startsWith("dm_")) {
    const batch = writeBatch(db());
    const convUpdate: Record<string, unknown> = {
      ...last,
      [`typing.${sender.uid}`]: deleteField(),
    };
    for (const m of mentions) convUpdate[`mentionedAt.${m}`] = serverTimestamp();
    // The "Priya mentioned you" pop-up reads this (one entry per mentioned person).
    if (mentions.length) {
      const entry = {
        by: sender.uid,
        byName: sender.name.slice(0, 80),
        text: clip((body || preview).replace(/\s+/g, " "), MENTION_PREVIEW),
        messageId: msg.id,
        at: serverTimestamp(),
      };
      for (const m of mentions) convUpdate[`lastMention.${m}`] = entry;
      convUpdate.lastMentionId = msg.id;
    }
    if (opts.unhide) convUpdate.hiddenFor = arrayRemove(sender.uid);
    batch.update(convRef, convUpdate);
    batch.set(msgRef, message);
    await batch.commit();
  } else {
    await runTransaction(db(), async (tx) => {
      const conv = await tx.get(convRef);
      if (!conv.exists()) {
        if (!opts.newDirectWith) throw new Error("Conversation not found");
        tx.set(convRef, {
          type: "direct",
          members: [sender.uid, opts.newDirectWith.id].sort(),
          memberInfo: {
            [sender.uid]: { name: sender.name, role: sender.role },
            [opts.newDirectWith.id]: { name: opts.newDirectWith.name, role: opts.newDirectWith.role },
          },
          createdAt: serverTimestamp(),
          ...last,
          lastRead: {},
        });
      } else {
        tx.update(convRef, last);
      }
      tx.set(msgRef, message);
    });
  }

  // Await the dispatch action so a navigation/closed tab doesn't cancel it after commit.
  // Push remains best effort; a failed notification must never resend the message.
  await pushChatMessage(conversationId, msg.id).catch(() => {});
  if (sender.role !== "client") void recordMessageSent(sender.uid);
}

export async function markDelivered(conversationId: string, uid: string) {
  try {
    await updateDoc(doc(db(), "conversations", conversationId), { [`lastDelivered.${uid}`]: serverTimestamp() });
  } catch { /* A removed room or signed-out session needs no acknowledgement. */ }
}

export async function markRead(conversationId: string, uid: string) {
  try {
    await updateDoc(doc(db(), "conversations", conversationId), { [`lastRead.${uid}`]: serverTimestamp() });
  } catch {
    // Not critical (e.g. the conversation was just removed).
  }
}

/* ---------------- deleting & clearing ---------------- */

const msgDoc = (cid: string, id: string) => doc(db(), "conversations", cid, "messages", id);

/** "Delete for me" (any message): hides it on all my devices only. One batched write. */
export async function hideMessages(cid: string, ids: string[], uid: string) {
  const batch = writeBatch(db());
  ids.forEach((id) => batch.update(msgDoc(cid, id), { hiddenFor: arrayUnion(uid) }));
  await batch.commit();
}

/** Undo for "Delete for me". */
export async function unhideMessages(cid: string, ids: string[], uid: string) {
  const batch = writeBatch(db());
  ids.forEach((id) => batch.update(msgDoc(cid, id), { hiddenFor: arrayRemove(uid) }));
  await batch.commit();
}

/**
 * "Delete for everyone": turns each message into a tombstone (the doc stays, so order,
 * replies and read ticks keep working). If the conversation's latest message is among them,
 * its sidebar preview changes in the same batch.
 */
export async function deleteForEveryone(cid: string, ids: string[], uid: string, opts: { latestDeleted: boolean }) {
  const batch = writeBatch(db());
  ids.forEach((id) =>
    batch.update(msgDoc(cid, id), {
      text: "",
      deleted: true,
      deletedAt: serverTimestamp(),
      deletedBy: uid,
      mentions: deleteField(),
      replyTo: deleteField(),
      attachments: deleteField(),
      hasAttachments: deleteField(),
    }),
  );
  if (opts.latestDeleted) batch.update(doc(db(), "conversations", cid), { lastMessage: DELETED_PREVIEW });
  await batch.commit();
}

/** "Clear chat": my history only. Everything up to now disappears for me. */
export async function clearChatForMe(cid: string, uid: string) {
  await updateDoc(doc(db(), "conversations", cid), { [`clearedAt.${uid}`]: serverTimestamp() });
}

/** "Delete chat" (1:1 only): clear it and take it off my sidebar until a new message. */
export async function deleteChatForMe(cid: string, uid: string) {
  await updateDoc(doc(db(), "conversations", cid), {
    [`clearedAt.${uid}`]: serverTimestamp(),
    hiddenFor: arrayUnion(uid),
  });
}

/** A new message arrived in a chat I'd deleted: bring it back. */
export async function unhideConversation(cid: string, uid: string) {
  try {
    await updateDoc(doc(db(), "conversations", cid), { hiddenFor: arrayRemove(uid) });
  } catch {}
}

/** "…is typing" marker. Best effort: a DM that doesn't exist yet simply fails. */
export async function setTyping(conversationId: string, uid: string, typing: boolean) {
  try {
    await updateDoc(doc(db(), "conversations", conversationId), {
      [`typing.${uid}`]: typing ? serverTimestamp() : deleteField(),
    });
  } catch {}
}

/** Who is typing right now (fresh markers only), excluding me. */
export function typingNow(c: Conversation | undefined, me: string, now = Date.now()): string[] {
  if (!c?.typing) return [];
  return Object.entries(c.typing)
    .filter(([id, t]) => id !== me && t && now - tsMillis(t) < TYPING_STALE_MS && tsMillis(t) - now < TYPING_STALE_MS)
    .map(([id]) => id);
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/* ---------------- mentions & message text ---------------- */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** uids whose "@Full Name" appears in the text (plus "everyone" when allowed). */
export function findMentions(text: string, candidates: PersonLite[], allowEveryone: boolean): string[] {
  const out: string[] = [];
  const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length);
  for (const p of sorted) {
    const re = new RegExp(`(^|[^\\w@])@${escapeRe(p.name)}(?![\\w])`, "i");
    if (re.test(text)) out.push(p.id);
  }
  if (allowEveryone && /(^|[^\w@])@everyone(?![\w])/i.test(text)) out.push(EVERYONE);
  return [...new Set(out)].slice(0, MAX_MENTIONS);
}

export type Token =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string }
  | { kind: "mention"; text: string; id: string };

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}]/;

/**
 * Splits plain message text into text / link / mention tokens.
 * Nothing here is ever rendered as HTML.
 */
export function tokenize(text: string, mentioned: { id: string; name: string }[]): Token[] {
  const names = [...mentioned].filter((m) => m.name).sort((a, b) => b.name.length - a.name.length);
  const parts = [URL_RE.source, ...names.map((m) => `@${escapeRe(m.name)}(?![\\w])`)];
  const re = new RegExp(parts.map((p) => `(${p})`).join("|"), "gi");
  const out: Token[] = [];
  let last = 0;
  for (const match of text.matchAll(re)) {
    const i = match.index ?? 0;
    if (i > last) out.push({ kind: "text", text: text.slice(last, i) });
    const s = match[0];
    if (match[1]) {
      out.push({ kind: "link", text: s, href: s });
    } else {
      const who = names.find((m) => `@${m.name}`.toLowerCase() === s.toLowerCase());
      out.push(who ? { kind: "mention", text: s, id: who.id } : { kind: "text", text: s });
    }
    last = i + s.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/**
 * 1–3 when the message is only emoji (rendered big, without a bubble), else 0.
 */
export function emojiOnlyCount(text: string): number {
  const t = text.trim();
  if (!t || t.length > 48 || typeof Intl === "undefined" || !("Segmenter" in Intl)) return 0;
  let n = 0;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(t)) {
    if (/^\s+$/.test(segment)) continue;
    if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(segment)) return 0;
    if (++n > 3) return 0;
  }
  return n;
}
