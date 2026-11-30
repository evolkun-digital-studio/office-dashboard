"use client";

import { Timestamp } from "firebase/firestore";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { ClearDialog, DeleteDialog, Menu, NoEntryIcon, type ClearKind, type EveryoneState, type MenuItem } from "@/components/chat/ChatActions";
import { AttachmentPreview } from "@/components/chat/AttachmentPreview";
import { DocCard, ImageGrid, Lightbox, type ViewAttachment } from "@/components/chat/Attachments";
import { Composer, type ComposerHandle } from "@/components/chat/Composer";
import { useInbox } from "@/components/chat/InboxProvider";
import { MessageText } from "@/components/chat/MessageText";
import { MessageInfo } from "@/components/chat/MessageInfo";
import { MessageTicks } from "@/components/chat/MessageTicks";
import { messageReceipt, type MessageStatus } from "@/lib/chat-status";
import { PersonAvatar } from "@/components/chat/People";
import { Modal } from "@/components/ui/Modal";
import { useNow } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { clearChatForEveryone, deleteMessageFiles } from "@/lib/admin/chat";
import {
  attachmentPreview,
  DOC_TYPES,
  ext,
  pdfPageCount,
  prepareImage,
  safeFileName,
  stageFiles,
  startUpload,
  type Staged,
  type FileUpload,
} from "@/lib/attachments";
import {
  clearChatForMe,
  DELETE_WINDOW_MS,
  DELETED_PREVIEW,
  deleteChatForMe,
  deleteForEveryone,
  emojiOnlyCount,
  findMentions,
  hideMessages,
  isGroupRoom,
  markRead,
  newMessageId,
  sendMessage,
  setTyping,
  TEAM_ID,
  TYPING_THROTTLE_MS,
  typingNow,
  unhideMessages,
} from "@/lib/chat";
import { useMessages, type LiveMessage } from "@/lib/firebase/hooks";
import { formatDay, localDate, tsMillis } from "@/lib/utils";
import type { AppUser, Attachment, Conversation, PersonLite, ReplyRef } from "@/types";

const PAGE = 50;
const GROUP_GAP_MS = 5 * 60_000;
const NEAR_BOTTOM_PX = 120;
const UNDO_MS = 5000;

interface Props {
  conversationId: string;
  conversation?: Conversation;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerRight?: React.ReactNode;
  /** For a 1:1 chat that hasn't started yet. */
  newDirectWith?: AppUser;
  onBack?: () => void;
  onProfile?: (uid: string) => void;
  emptyText?: string;
  /** Everyone this viewer may know about (names/avatars), keyed by uid. */
  people?: Map<string, PersonLite>;
  /** Called after "Delete chat" (1:1), e.g. to go back to the list. */
  onChatDeleted?: () => void;
  /** Clicking the header opens the contact / group info panel. */
  onHeaderClick?: () => void;
  infoOpen?: boolean;
  headerAvatar?: React.ReactNode;
}

/** A file being uploaded with an outgoing message. */
interface OutFile {
  key: string;
  kind: "image" | "file";
  file: File;
  name: string;
  size: number;
  mime: string;
  /** Object URL for instant image bubbles. */
  local?: string;
  /** The compressed image, kept for retries. */
  blob?: Blob;
  width?: number;
  height?: number;
  blur?: string;
  pages?: number;
  progress: number;
  state: "queued" | "uploading" | "done" | "failed";
  /** Set once uploaded. */
  att?: Attachment;
}

/** A message on screen: from Firestore, or still only in our local outbox. */
type Item = LiveMessage & { local?: "sending" | "failed" | "uploading"; localFiles?: OutFile[] };
type ReadState = MessageStatus;

interface Outgoing {
  cid: string;
  id: string;
  text: string;
  mentions: string[];
  replyTo: ReplyRef | null;
  at: number;
  status: "uploading" | "sending" | "sent" | "failed";
  files?: OutFile[];
}

const ms = (m: { createdAt: Timestamp | null }) => (m.createdAt ? m.createdAt.toMillis() : Date.now());
const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);

export function ChatThread({
  conversationId,
  conversation,
  title,
  subtitle,
  headerRight,
  newDirectWith,
  onBack,
  onProfile,
  emptyText = "No messages yet. Say hello.",
  people,
  onChatDeleted,
  onHeaderClick,
  infoOpen,
  headerAvatar,
}: Props) {
  const { uid, role, profile } = useSession();
  const { setActiveId, receiptPeople } = useInbox();
  const toast = useToast();
  const now = useNow(2000);
  const [max, setMax] = useState(PAGE);
  const clearedAt = conversation?.clearedAt?.[uid] ?? null;
  const clearedMs = tsMillis(clearedAt);
  const { data: live, loading, hasMore } = useMessages(conversationId, max, uid, clearedAt);
  const [outbox, setOutbox] = useState<Outgoing[]>([]);
  const [replyTo, setReplyTo] = useState<ReplyRef | null>(null);
  const [infoFor, setInfoFor] = useState<Item | null>(null);
  const [sheetFor, setSheetFor] = useState<Item | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  /** My lastRead when the chat was opened: everything after it gets the "unread" divider. */
  const [anchor, setAnchor] = useState<{ cid: string; at: number } | null>(null);
  /** Newest message time the person has actually seen at the bottom. */
  const [seenUpTo, setSeenUpTo] = useState(0);
  const [atBottom, setAtBottom] = useState(true);
  // deleting & clearing
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<Item[] | null>(null);
  const [clearKind, setClearKind] = useState<ClearKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // attachments
  const [staged, setStaged] = useState<Staged[]>([]);
  const [stageErrors, setStageErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [viewer, setViewer] = useState<{ items: ViewAttachment[]; index: number } | null>(null);
  const uploads = useRef(new Map<string, FileUpload[]>());
  const cancelled = useRef(new Set<string>());

  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const nearBottom = useRef(true);
  const justSent = useRef(false);
  const restore = useRef<{ h: number; top: number } | null>(null);
  const initialised = useRef<string | null>(null);
  const typingAt = useRef(0);

  const group = isGroupRoom(conversationId);
  const isAdmin = role === "admin";
  const allowEveryone = conversationId === TEAM_ID && isAdmin;

  const exitSelection = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);

  useEffect(() => {
    setActiveId(conversationId);
    setMax(PAGE);
    setReplyTo(null);
    exitSelection();
    nearBottom.current = true;
    initialised.current = null;
    restore.current = null;
    return () => setActiveId(null);
  }, [conversationId, setActiveId, exitSelection]);

  // Capture the read marker BEFORE marking the chat read (effects run in order).
  useEffect(() => {
    if (anchor?.cid === conversationId) return;
    if (!conversation && !newDirectWith) return; // wait for the room
    const at = conversation ? tsMillis(conversation.lastRead?.[uid]) : Number.POSITIVE_INFINITY;
    setAnchor({ cid: conversationId, at });
    setSeenUpTo(at);
  }, [anchor?.cid, conversation, conversationId, newDirectWith, uid]);

  /* ----- people ----- */

  const personOf = useCallback(
    (id: string, fallbackName = "", fallbackRole?: PersonLite["role"]): PersonLite => {
      if (id === uid && profile)
        return { id, name: profile.name, role, photo: profile.photoThumb ?? profile.photo, avatarTint: profile.avatarTint };
      const p = people?.get(id);
      if (p) return p;
      const m = conversation?.memberInfo?.[id];
      if (m) return { id, ...m };
      return { id, name: fallbackName, role: fallbackRole ?? "employee" };
    },
    [uid, profile, role, people, conversation?.memberInfo],
  );
  const nameOf = useCallback((id: string) => personOf(id).name || undefined, [personOf]);

  const candidates = useMemo(() => {
    if (!group) return [];
    const map = new Map<string, PersonLite>();
    if (conversationId === TEAM_ID) people?.forEach((p) => p.role !== "client" && map.set(p.id, p));
    Object.entries(conversation?.memberInfo ?? {}).forEach(([id, m]) => map.set(id, { id, ...m, ...people?.get(id) }));
    map.delete(uid);
    return [...map.values()].filter((p) => p.name).sort((a, b) => a.name.localeCompare(b.name));
  }, [group, conversationId, people, conversation?.memberInfo, uid]);

  /* ----- items: server messages + my outbox ----- */

  const items = useMemo<Item[]>(() => {
    const ids = new Set(live.map((m) => m.id));
    const local: Item[] = outbox
      .filter((o) => o.cid === conversationId && !ids.has(o.id) && o.at > clearedMs)
      .map((o) => ({
        id: o.id,
        senderId: uid,
        senderName: profile?.name ?? "",
        senderRole: role,
        text: o.text,
        mentions: o.mentions,
        replyTo: o.replyTo,
        createdAt: Timestamp.fromMillis(o.at),
        pending: true,
        local: o.status === "failed" ? "failed" : o.status === "uploading" ? "uploading" : "sending",
        localFiles: o.files,
      }));
    return [...live, ...local].sort((a, b) => ms(a) - ms(b));
  }, [live, outbox, conversationId, uid, profile?.name, role, clearedMs]);

  // Drop outbox entries once the server copy is in the list.
  useEffect(() => {
    const ids = new Set(live.filter((m) => !m.pending).map((m) => m.id));
    if (outbox.some((o) => o.status === "sent" && ids.has(o.id))) {
      setOutbox((xs) =>
        xs.filter((o) => {
          const done = o.status === "sent" && ids.has(o.id);
          // The server copy has arrived: release the local photo previews.
          if (done) setTimeout(() => o.files?.forEach((f) => f.local && URL.revokeObjectURL(f.local)), 5000);
          return !done;
        }),
      );
    }
  }, [live, outbox]);

  const byId = useMemo(() => new Map(items.map((m) => [m.id, m])), [items]);
  // Selection only holds messages that are still on screen.
  const selectedItems = useMemo(() => [...selected].map((id) => byId.get(id)).filter(Boolean) as Item[], [selected, byId]);

  const anchorAt = anchor?.cid === conversationId ? anchor.at : Number.POSITIVE_INFINITY;
  const firstUnread = useMemo(
    () => items.find((m) => m.senderId !== uid && !m.system && ms(m) > anchorAt && !m.pending),
    [items, uid, anchorAt],
  );
  const unreadTotal = useMemo(
    () => (firstUnread ? items.filter((m) => m.senderId !== uid && !m.system && ms(m) >= ms(firstUnread)).length : 0),
    [items, uid, firstUnread],
  );
  const days = useMemo(() => groupItems(items, firstUnread?.id), [items, firstUnread?.id]);
  const latest = items.length ? ms(items[items.length - 1]) : 0;
  const unseen = useMemo(() => items.filter((m) => m.senderId !== uid && !m.system && ms(m) > seenUpTo).length, [items, uid, seenUpTo]);

  // One selector pass over the loaded messages and their current audience.
  const receipts = useMemo(() => new Map(items.map((m) => [m.id, conversation ? messageReceipt(conversation, m, receiptPeople) : undefined])),
    [items, conversation, receiptPeople]);
  const latestMine = [...items].reverse().find((m) => m.senderId === uid && !m.system);
  const newest = items[items.length - 1];
  const readWrittenAt = useRef(new Map<string, number>());
  useEffect(() => {
    if (!conversation || !newest || newest.pending || newest.local || !uid || infoFor || sheetFor || viewer) return;
    const targetAt = tsMillis(newest.createdAt);
    // A newer preview may arrive before its bubble, or the latest bubble may be hidden for me.
    if (!targetAt || targetAt < tsMillis(conversation.lastMessageAt) || targetAt <= tsMillis(conversation.lastRead?.[uid])) return;
    const bubble = document.getElementById(`m-${newest.id}`);
    const target = bubble?.querySelector("[data-read-marker]") ?? bubble;
    if (!target || !scroller.current) return;
    let onScreen = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const key = `${uid}:${conversationId}`;
    const mark = () => {
      if (timer) clearTimeout(timer);
      if (cancelled || !onScreen || document.visibilityState !== "visible" || !document.hasFocus()) return;
      const delay = Math.max(0, 2000 - (Date.now() - (readWrittenAt.current.get(key) ?? 0)));
      if (delay) { timer = setTimeout(mark, delay); return; }
      readWrittenAt.current.set(key, Date.now());
      setSeenUpTo(targetAt);
      void markRead(conversationId, uid);
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting && entry.intersectionRect.bottom >= entry.boundingClientRect.bottom - 1;
      mark();
    }, { root: scroller.current, threshold: [0, .1, .5, 1] });
    observer.observe(target);
    document.addEventListener("visibilitychange", mark);
    window.addEventListener("focus", mark);
    window.addEventListener("blur", mark);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", mark);
      window.removeEventListener("focus", mark);
      window.removeEventListener("blur", mark);
    };
  }, [conversationId, uid, newest?.id, newest?.pending, newest?.local, newest?.createdAt, conversation, infoFor, sheetFor, viewer]);

  /* ----- scrolling ----- */

  const updateBottom = () => {
    const el = scroller.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottom.current = dist < NEAR_BOTTOM_PX;
    setAtBottom(dist < 300);
    if (nearBottom.current) setSeenUpTo((s) => Math.max(s === Number.POSITIVE_INFINITY ? 0 : s, latest));
  };

  const onScroll = () => {
    updateBottom();
    const el = scroller.current;
    if (el && el.scrollTop < 160 && hasMore && !loading && !restore.current && initialised.current === conversationId) {
      restore.current = { h: el.scrollHeight, top: el.scrollTop };
      setMax((m) => m + PAGE);
    }
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;

    // Older page loaded above: keep the same messages under the reader's eyes.
    if (restore.current) {
      if (loading) return;
      el.scrollTop = el.scrollHeight - restore.current.h + restore.current.top;
      restore.current = null;
      return;
    }

    // First paint of this conversation: jump to the unread divider, or the bottom.
    if (initialised.current !== conversationId) {
      if (loading || anchor?.cid !== conversationId) return;
      initialised.current = conversationId;
      const divider = el.querySelector<HTMLElement>("[data-unread-divider]");
      if (divider) el.scrollTop = Math.max(0, divider.offsetTop - 56);
      else el.scrollTop = el.scrollHeight;
      updateBottom();
      return;
    }

    // New messages: follow only if already near the bottom or I just sent one.
    if (justSent.current || nearBottom.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: justSent.current ? "auto" : "smooth" });
      justSent.current = false;
      setSeenUpTo(latest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, loading, anchor, conversationId]);

  const toBottom = () => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
    setSeenUpTo(latest);
  };

  // ?m={messageId} (from the mention pop-up / notification): load older pages until that
  // message is on screen, scroll it to the middle and highlight it for 2 s. Then drop `m`.
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const focusId = params.get("m");
  const focusPages = useRef(0);
  useEffect(() => {
    if (!focusId || loading || initialised.current !== conversationId) return;
    const done = () => {
      focusPages.current = 0;
      const next = new URLSearchParams(params.toString());
      next.delete("m");
      const q = next.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    };
    const el = document.getElementById(`m-${focusId}`);
    if (el) {
      nearBottom.current = false;
      requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "center" }));
      setHighlight(focusId);
      setTimeout(() => setHighlight((h) => (h === focusId ? null : h)), 2000);
      done();
      return;
    }
    if (hasMore && focusPages.current < 10 && !restore.current) {
      focusPages.current += 1;
      const box = scroller.current;
      if (box) restore.current = { h: box.scrollHeight, top: box.scrollTop };
      setMax((m) => m + PAGE);
      return;
    }
    if (!hasMore || focusPages.current >= 10) {
      toast("That message is no longer in this chat.");
      done();
    }
  }, [focusId, items, loading, hasMore, conversationId, params, pathname, router, toast]);

  const jumpTo = (id: string) => {
    const el = document.getElementById(`m-${id}`);
    if (!el) return toast("That message is further up — scroll to load it.");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(id);
    setTimeout(() => setHighlight((h) => (h === id ? null : h)), 1400);
  };

  /* ----- sending ----- */

  const patchOut = (id: string, fn: (o: Outgoing) => Outgoing) => setOutbox((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));
  const patchFile = (id: string, key: string, f: Partial<OutFile>) =>
    patchOut(id, (o) => ({ ...o, files: o.files?.map((x) => (x.key === key ? { ...x, ...f } : x)) }));

  /** Compresses (images) and uploads one file with progress. Resolves to its attachment record. */
  const uploadOne = async (o: Outgoing, f: OutFile, index: number): Promise<Attachment> => {
    if (f.att) return f.att;
    let blob: Blob = f.blob ?? f.file;
    let { mime, width, height, blur, pages, name } = f;
    if (f.kind === "image" && !f.blob) {
      const img = await prepareImage(f.file);
      blob = img.blob;
      mime = img.mime;
      ({ width, height, blur } = img);
      if (img.mime !== f.file.type) name = name.replace(/\.[^.]+$/, "") + (img.mime === "image/webp" ? ".webp" : ".jpg");
      patchFile(o.id, f.key, { blob, mime, width, height, blur, name, size: blob.size });
    } else if (f.kind === "file" && ext(f.name) === "pdf" && pages === undefined) {
      pages = await pdfPageCount(f.file);
      patchFile(o.id, f.key, { pages });
    }
    if (cancelled.current.has(o.id)) throw new DOMException("Upload cancelled", "AbortError");
    const task = startUpload({ conversationId: o.cid, messageId: o.id, fileName: safeFileName(name, index) }, blob, mime,
      (progress) => patchFile(o.id, f.key, { progress }));
    uploads.current.set(o.id, [...(uploads.current.get(o.id) ?? []), task]);
    patchFile(o.id, f.key, { state: "uploading", progress: 0 });
    let path: string;
    try {
      ({ path } = await task.result);
    } catch (err) {
      patchFile(o.id, f.key, { state: "failed" });
      throw err;
    }
    const att: Attachment = { kind: f.kind, path, name, size: blob.size, mime, width, height, blur, pages };
    patchFile(o.id, f.key, { state: "done", progress: 1, att });
    return att;
  };

  const deliver = async (o: Outgoing) => {
    if (!profile) return;
    try {
      let attachments: Attachment[] | undefined;
      if (o.files?.length) {
        patchOut(o.id, (x) => ({ ...x, status: "uploading" }));
        try {
          const results = await Promise.allSettled(o.files.map((f, i) => uploadOne(o, f, i)));
          const failed = results.find((r) => r.status === "rejected");
          if (failed?.status === "rejected") throw failed.reason;
          attachments = results.map((r) => (r as PromiseFulfilledResult<Attachment>).value);
        } finally {
          uploads.current.delete(o.id);
        }
        if (cancelled.current.has(o.id)) return;
        patchOut(o.id, (x) => ({ ...x, status: "sending" }));
      }
      await sendMessage(
        o.cid,
        { uid, name: profile.name, role },
        { id: o.id, text: o.text, mentions: o.mentions, replyTo: o.replyTo, attachments },
        { exists: !!conversation, newDirectWith, unhide: !!conversation?.hiddenFor?.includes(uid) },
      );
      setOutbox((xs) => xs.map((x) => (x.id === o.id ? { ...x, status: "sent" } : x)));
    } catch (err) {
      if (cancelled.current.has(o.id)) return; // the person cancelled the upload
      console.error(err);
      setOutbox((xs) => xs.map((x) => (x.id === o.id ? { ...x, status: "failed" } : x)));
    }
  };

  /** Cancel an upload in progress (or drop a failed one). */
  const cancelUpload = (id: string) => {
    cancelled.current.add(id);
    uploads.current.get(id)?.forEach((t) => t.cancel());
    uploads.current.delete(id);
    setOutbox((xs) => {
      xs.filter((x) => x.id === id).forEach((x) => x.files?.forEach((f) => f.local && URL.revokeObjectURL(f.local)));
      return xs.filter((x) => x.id !== id);
    });
  };

  /* ----- staging files (picker, paste, drag & drop) ----- */

  const addFiles = (files: File[]) => {
    if (conversation?.archived) return;
    const { staged: next, errors } = stageFiles(files, staged.length);
    setStageErrors(errors);
    if (errors.length && !next.length && !staged.length) errors.forEach((e) => toast(e, "error"));
    if (next.length) setStaged((xs) => [...xs, ...next]);
  };

  const closeStaging = () => {
    staged.forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
    setStaged([]);
    setStageErrors([]);
  };

  const sendFiles = (caption: string) => {
    if (!staged.length) return;
    const o: Outgoing = {
      cid: conversationId,
      id: newMessageId(conversationId),
      text: caption,
      mentions: findMentions(caption, candidates, allowEveryone),
      replyTo,
      at: Date.now(),
      status: "uploading",
      files: staged.map((x) => ({
        key: x.key,
        kind: x.kind,
        file: x.file,
        name: x.file.name,
        size: x.file.size,
        mime: x.kind === "file" ? (x.file.type || "application/octet-stream") : x.file.type,
        local: x.preview, // kept for the bubble; revoked when the entry goes away
        progress: 0,
        state: "queued",
      })),
    };
    // Documents: normalize the MIME type for the signing route and private bucket.
    o.files = o.files!.map((f) => (f.kind === "file" ? { ...f, mime: docMime(f.name) } : f));
    setStaged([]);
    setStageErrors([]);
    setOutbox((xs) => [...xs, o]);
    setReplyTo(null);
    justSent.current = true;
    setAnchor((a) => (a ? { ...a, at: Number.POSITIVE_INFINITY } : a));
    void deliver(o);
  };

  const send = (text: string) => {
    const o: Outgoing = {
      cid: conversationId,
      id: newMessageId(conversationId),
      text,
      mentions: findMentions(text, candidates, allowEveryone),
      replyTo,
      at: Date.now(),
      status: "sending",
    };
    setOutbox((xs) => [...xs, o]);
    setReplyTo(null);
    justSent.current = true;
    typingAt.current = 0;
    setAnchor((a) => (a ? { ...a, at: Number.POSITIVE_INFINITY } : a)); // replying clears the divider
    void deliver(o);
  };

  const retry = (id: string) => {
    const o = outbox.find((x) => x.id === id);
    if (!o) return;
    const again: Outgoing = {
      ...o,
      status: o.files?.length ? "uploading" : "sending",
      files: o.files?.map((f) => (f.state === "done" ? f : { ...f, state: "queued", progress: 0 })),
    };
    setOutbox((xs) => xs.map((x) => (x.id === id ? again : x)));
    justSent.current = true;
    void deliver(again);
  };

  const reply = useCallback((m: Item) => {
    if (m.deleted || m.system || m.local) return;
    const text = m.text || (m.attachments?.length ? attachmentPreview(m.attachments, "") : "");
    setReplyTo({ id: m.id, senderName: m.senderName, text: text.replace(/\s+/g, " ").slice(0, 140) });
    composer.current?.focus();
  }, []);

  /* ----- deleting ----- */

  /** May I delete this message for everyone? */
  const everyoneFor = useCallback(
    (m: Item): EveryoneState => {
      if (m.deleted || m.system || m.local || m.pending) return "no";
      if (isAdmin && group) return "yes"; // moderation in Team + client rooms, no time limit
      if (m.senderId !== uid) return "no";
      return Date.now() - ms(m) < DELETE_WINDOW_MS ? "yes" : "expired";
    },
    [isAdmin, group, uid],
  );

  const everyoneForAll = (list: Item[]): EveryoneState => {
    const states = list.map(everyoneFor);
    if (states.some((s) => s === "no")) return "no";
    return states.every((s) => s === "yes") ? "yes" : "expired";
  };

  const askDelete = useCallback((list: Item[]) => {
    if (list.length) setToDelete(list);
  }, []);

  const doDeleteForMe = async (list: Item[]) => {
    const local = list.filter((m) => m.local).map((m) => m.id);
    const server = list.filter((m) => !m.local).map((m) => m.id);
    setToDelete(null);
    exitSelection();
    if (local.length) setOutbox((xs) => xs.filter((o) => !local.includes(o.id)));
    if (!server.length) return;
    // Firestore applies the write locally first (instant), and rolls it back if the server refuses.
    try {
      await hideMessages(conversationId, server, uid);
      toast(server.length === 1 ? "Message deleted for you" : `${server.length} messages deleted for you`, "default", {
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: () => void unhideMessages(conversationId, server, uid).catch(() => toast("Couldn’t undo", "error")),
        },
      });
    } catch (err) {
      console.error(err);
      toast("Couldn’t delete. Try again.", "error");
    }
  };

  const doDeleteForEveryone = async (list: Item[]) => {
    if (everyoneForAll(list) !== "yes") return;
    setBusy(true);
    const ids = list.map((m) => m.id);
    // Is the conversation's latest message among them? Then fix the sidebar preview too.
    const last = conversation?.lastMessageAt ? tsMillis(conversation.lastMessageAt) : -1;
    const latestDeleted = list.some((m) => ms(m) === last && m.senderId === conversation?.lastSenderId);
    try {
      await deleteForEveryone(conversationId, ids, uid, { latestDeleted });
      const withFiles = list.filter((m) => m.attachments?.length).map((m) => m.id);
      if (withFiles.length) {
        const cleanup = await deleteMessageFiles(conversationId, withFiles);
        if (!cleanup.ok) toast("Message deleted; file cleanup failed. Please contact an admin.", "error");
      }
      toast(ids.length === 1 ? "Deleted for everyone" : `${ids.length} messages deleted for everyone`);
      setToDelete(null);
      exitSelection();
    } catch (err) {
      console.error(err);
      toast("Couldn’t delete for everyone. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  const toggleSelect = useCallback((id: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);

  const startSelect = useCallback((m: Item) => {
    setSelecting(true);
    setSelected(new Set([m.id]));
  }, []);

  // Leaving selection when nothing is selected any more.
  useEffect(() => {
    if (selecting && selectedItems.length === 0 && selected.size > 0) exitSelection();
  }, [selecting, selectedItems.length, selected.size, exitSelection]);

  // Keyboard: Esc leaves selection; Delete/Backspace deletes the selection.
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (toDelete || isTyping(e.target)) return;
      if (e.key === "Escape") exitSelection();
      else if ((e.key === "Delete" || e.key === "Backspace") && selectedItems.length) {
        e.preventDefault();
        askDelete(selectedItems);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, selectedItems, toDelete, exitSelection, askDelete]);

  const copy = (m: Item) => navigator.clipboard?.writeText(m.text).then(() => toast("Copied")).catch(() => {});

  /** The same actions for the desktop chevron menu and the phone bottom sheet. */
  const actionsFor = useCallback(
    (m: Item): MenuItem[] => {
      if (m.local)
        return m.localFiles?.length
          ? [{ label: m.local === "failed" ? "Discard" : "Cancel upload", danger: true, onClick: () => cancelUpload(m.id) }]
          : [{ label: "Delete", danger: true, onClick: () => void doDeleteForMe([m]) }];
      const live = !m.deleted && !m.system;
      const list: MenuItem[] = [];
      if (live) list.push({ label: "Reply", onClick: () => reply(m) });
      if (live && m.text) list.push({ label: "Copy", onClick: () => void copy(m) });
      if (live && (m.senderId === uid || (isAdmin && group))) list.push({ label: "Info", onClick: () => setInfoFor(m) });
      list.push({ label: "Select", onClick: () => startSelect(m) });
      list.push({ label: "Delete", danger: true, onClick: () => askDelete([m]) });
      return list;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isAdmin, group, reply, startSelect, askDelete],
  );

  /* ----- clearing ----- */

  const doClear = async () => {
    if (!clearKind) return;
    setBusy(true);
    try {
      if (clearKind === "clear") {
        await clearChatForMe(conversationId, uid);
        toast("Chat cleared for you");
      } else if (clearKind === "delete-chat") {
        await deleteChatForMe(conversationId, uid);
        toast("Chat deleted");
        onChatDeleted?.();
      } else {
        const res = await clearChatForEveryone(conversationId);
        if (!res.ok) throw new Error(res.error);
        toast("Chat cleared for everyone");
      }
      setOutbox((xs) => xs.filter((o) => o.cid !== conversationId || o.status === "sending"));
      setClearKind(null);
    } catch (err) {
      console.error(err);
      toast(err instanceof Error && err.message ? err.message : "Couldn’t clear the chat", "error");
    } finally {
      setBusy(false);
    }
  };

  const chatMenu: MenuItem[] = conversation
    ? [
        { label: "Select messages", onClick: () => setSelecting(true) },
        { label: "Clear chat", onClick: () => setClearKind("clear") },
        ...(!group ? [{ label: "Delete chat", danger: true, onClick: () => setClearKind("delete-chat") }] : []),
        ...(isAdmin && group
          ? [{ label: "Clear chat for everyone", danger: true, onClick: () => setClearKind("clear-everyone") }]
          : []),
      ]
    : [];

  /* ----- typing ----- */

  const typists = typingNow(conversation, uid, now)
    .map((id) => nameOf(id)?.split(" ")[0])
    .filter(Boolean) as string[];
  const typingLine =
    typists.length === 0
      ? null
      : typists.length === 1
        ? `${typists[0]} is typing…`
        : typists.length === 2
          ? `${typists[0]} and ${typists[1]} are typing…`
          : "Several people are typing…";

  const openImages = useCallback((list: ViewAttachment[], index: number) => setViewer({ items: list, index }), []);

  const canOpenProfile = (r: string) => !!onProfile && role !== "client" && r !== "client";
  const deletedLabel = (m: Item) => {
    const by = m.deletedBy ? personOf(m.deletedBy) : null;
    if (m.deletedBy && m.deletedBy !== m.senderId && by?.role === "admin") return "Removed by an admin";
    return m.senderId === uid ? "You deleted this message" : "This message was deleted";
  };

  const onDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  };

  const bubbleActions = useStableEvent(actionsFor);
  const bubbleToggle = useStableEvent(toggleSelect);
  const bubbleReply = useStableEvent(reply);
  const bubbleRetry = useStableEvent(retry);
  const bubbleQuote = useStableEvent(jumpTo);
  const bubbleImages = useStableEvent(openImages);
  const bubbleCancel = useStableEvent(cancelUpload);
  const bubbleName = useStableEvent(nameOf);
  const bubbleProfile = useStableEvent((id: string) => onProfile?.(id));

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        addFiles([...e.dataTransfer.files]);
      }}
    >
      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute inset-2 z-50 flex items-center justify-center rounded-lg border border-dashed border-accent bg-accent-bg/85"
          >
            <p className="text-[15px] text-accent">Drop photos or documents to send</p>
          </motion.div>
        )}
      </AnimatePresence>
      <AttachmentPreview
        staged={staged}
        errors={stageErrors}
        onRemove={(key) =>
          setStaged((xs) => {
            xs.filter((x) => x.key === key).forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
            return xs.filter((x) => x.key !== key);
          })
        }
        onAdd={addFiles}
        onSend={sendFiles}
        onClose={closeStaging}
      />
      <Lightbox items={viewer?.items ?? []} index={viewer ? viewer.index : null} onClose={() => setViewer(null)} />
      <AnimatePresence mode="wait" initial={false}>
        {selecting ? (
          <motion.header
            key="select"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="flex min-h-[64px] items-center gap-3 border-b border-line bg-accent-bg/60 px-4 py-3 sm:px-6"
          >
            <button className="btn btn-ghost btn-sm -ml-2" onClick={exitSelection} aria-label="Cancel selection">
              ×
            </button>
            <p className="min-w-0 flex-1 text-[15px]" aria-live="polite">
              {selectedItems.length ? `${selectedItems.length} selected` : "Select messages"}
            </p>
            <button className="btn btn-sm btn-danger" disabled={!selectedItems.length} onClick={() => askDelete(selectedItems)}>
              Delete
            </button>
            <button className="btn btn-sm" onClick={exitSelection}>
              Cancel
            </button>
          </motion.header>
        ) : (
          <motion.header
            key="normal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="flex min-h-[64px] items-center gap-3 border-b border-line bg-surface px-4 py-3 sm:px-6"
          >
            {onBack && (
              <button className="btn btn-ghost btn-sm -ml-2 md:hidden" onClick={onBack} aria-label="Back to conversations">
                ←
              </button>
            )}
            <button
              type="button"
              onClick={onHeaderClick}
              disabled={!onHeaderClick}
              aria-label={onHeaderClick ? "Show chat info" : undefined}
              aria-expanded={onHeaderClick ? !!infoOpen : undefined}
              className={`flex min-w-0 flex-1 items-center gap-3 rounded-md text-left ${
                onHeaderClick ? "-mx-1.5 cursor-pointer px-1.5 py-0.5 transition-colors duration-200 hover:bg-hover" : "cursor-default"
              }`}
            >
              {headerAvatar}
              <span className="block min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{title}</span>
              <AnimatePresence mode="wait" initial={false}>
                {typingLine ? (
                  <motion.span key="typing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="block truncate text-[13px] text-accent">
                    {typingLine}
                  </motion.span>
                ) : (
                  subtitle && (
                    <motion.span key="sub" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="meta block truncate">
                      {subtitle}
                    </motion.span>
                  )
                )}
              </AnimatePresence>
              </span>
            </button>
            {headerRight}
            {chatMenu.length > 0 && (
              <div className="relative">
                <button
                  className="btn btn-ghost btn-sm w-8 px-0 text-[16px] leading-none text-muted"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Chat options"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  ⋯
                </button>
                <Menu open={menuOpen} onClose={() => setMenuOpen(false)} items={chatMenu} />
              </div>
            )}
          </motion.header>
        )}
      </AnimatePresence>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          className="chat-pattern relative h-full overflow-y-auto overscroll-contain px-3 pb-4 pt-2 sm:px-6 lg:px-10"
          role="log"
          aria-live="polite"
          aria-label="Messages"
        >
          {hasMore && (
            <p className="meta py-3 text-center text-[12px]" aria-hidden>
              {loading ? "Loading earlier messages…" : "Scroll up for earlier messages"}
            </p>
          )}
          {!hasMore && clearedMs > 0 && !loading && (
            <div className="my-3 flex justify-center">
              <span className="rounded-full border border-line px-3 py-0.5 text-[11.5px] text-faint">You cleared this chat</span>
            </div>
          )}
          {loading && items.length === 0 && <ThreadSkeleton />}
          {!loading && items.length === 0 && clearedMs === 0 && <p className="meta py-10 text-center">{emptyText}</p>}

          {days.map((day) => (
            <section key={day.key} aria-label={day.label}>
              <div className="pointer-events-none sticky top-2 z-10 my-3 flex justify-center">
                <span className="rounded-full border border-line bg-surface/90 px-3 py-0.5 text-[11.5px] text-muted backdrop-blur-sm">
                  {day.label}
                </span>
              </div>
              <AnimatePresence initial={false}>
                {day.rows.map((row) => {
                  if (row.kind === "divider")
                    return (
                      <motion.div key={row.key} data-unread-divider exit={{ opacity: 0 }} className="my-4 flex items-center gap-3" role="separator">
                        <span className="h-px flex-1 bg-accent/25" />
                        <span className="rounded-full bg-accent-bg px-3 py-0.5 text-[11.5px] text-accent">
                          {unreadTotal} unread message{unreadTotal === 1 ? "" : "s"}
                        </span>
                        <span className="h-px flex-1 bg-accent/25" />
                      </motion.div>
                    );
                  const m = row.m;
                  if (m.system)
                    return (
                      <motion.div
                        key={m.id}
                        id={`m-${m.id}`}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="my-3 flex justify-center overflow-hidden"
                      >
                        <span className="rounded-full bg-hover px-3 py-1 text-[12px] text-muted">{m.text}</span>
                      </motion.div>
                    );
                  const mine = m.senderId === uid;
                  const receipt = receipts.get(m.id);
                  return (
                    <motion.div key={m.id} layout="position" transition={{ duration: .2 }}>
                    <Bubble
                      key={m.id}
                      m={m}
                      mine={mine}
                      first={row.first}
                      group={group}
                      sender={personOf(m.senderId, m.senderName, m.senderRole)}
                      readState={mine ? receipts.get(m.id)?.status ?? "pending" : undefined}
                      highlight={highlight === m.id}
                      me={uid}
                      nameOf={bubbleName}
                      mentionNames={(m.mentions ?? []).map((id) => nameOf(id) ?? id).join("|")}
                      deletedLabel={m.deleted ? deletedLabel(m) : undefined}
                      quoteDeleted={!!m.replyTo && !!byId.get(m.replyTo.id)?.deleted}
                      selecting={selecting}
                      selected={selected.has(m.id)}
                      actions={bubbleActions}
                      onToggle={bubbleToggle}
                      onMention={role !== "client" ? bubbleProfile : undefined}
                      onProfile={canOpenProfile(m.senderRole) ? bubbleProfile : undefined}
                      onReply={bubbleReply}
                      onSheet={setSheetFor}
                      onRetry={bubbleRetry}
                      onQuote={bubbleQuote}
                      onOpenImages={bubbleImages}
                      onCancelUpload={bubbleCancel}
                    />
                    {m.id === latestMine?.id && !m.deleted && !m.pending && !m.local && !!receipt?.read.length && (
                      <motion.button layout layoutId={`readers-${conversationId}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                        transition={{ duration: .2 }} onClick={() => setInfoFor(m)}
                        className="ml-auto mt-1 flex items-center gap-1.5 text-[11px] text-faint" aria-label="Open message info">
                        {group ? <>
                          <span className="flex -space-x-1.5">{receipt.read.slice(0, 5).map(({ person }) =>
                            <motion.span layoutId={`reader-${conversationId}-${person.id}`} key={person.id} transition={{ duration: .2 }} className="rounded-full ring-2 ring-surface">
                              <PersonAvatar person={person} size={18} />
                            </motion.span>)}</span>
                          {receipt.read.length > 5 && <span>+{receipt.read.length - 5}</span>}
                          <span>{receipt.everyone ? "Seen by everyone" : `Seen by ${receipt.read.length}`}</span>
                        </> : <span>Seen {clock(receipt.read[0].at)}</span>}
                      </motion.button>
                    )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </section>
          ))}

          <AnimatePresence>
            {typingLine && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="mt-3 inline-flex items-center gap-1 rounded-[12px] border border-line bg-surface px-3 py-2"
                aria-hidden
              >
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="h-1.5 w-1.5 rounded-full bg-faint"
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.18 }}
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* jump to latest */}
        <AnimatePresence>
          {!atBottom && items.length > 0 && (
            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
              onClick={toBottom}
              className="absolute bottom-4 right-4 z-20 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-muted transition-colors duration-200 hover:text-fg"
              aria-label={unseen ? `${unseen} new messages — jump to latest` : "Jump to latest"}
            >
              ↓
              {unseen > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10.5px] leading-none text-white dark:text-[#0f0f10]">
                  {unseen > 99 ? "99+" : unseen}
                </span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {conversation?.archived ? <p className="border-t border-line p-4 text-center text-sm text-muted">This group is archived.</p> : <Composer
        ref={composer}
        conversationId={conversationId}
        candidates={candidates}
        allowEveryone={allowEveryone}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onSend={send}
        onFiles={addFiles}
        onTyping={() => {
          if (!conversation || Date.now() - typingAt.current < TYPING_THROTTLE_MS) return;
          typingAt.current = Date.now();
          void setTyping(conversationId, uid, true);
        }}
        onStopTyping={() => {
          if (!typingAt.current) return;
          typingAt.current = 0;
          void setTyping(conversationId, uid, false);
        }}
      />}

      {/* long-press menu (phones): the same actions as the desktop chevron */}
      <Modal open={!!sheetFor} onClose={() => setSheetFor(null)} title="Message" width="max-w-sm">
        {sheetFor && (
          <div className="-mx-2 flex flex-col">
            <p className={`mx-2 mb-3 line-clamp-3 text-[13.5px] text-muted ${sheetFor.deleted ? "italic" : ""}`}>
              {sheetFor.deleted ? deletedLabel(sheetFor) : sheetFor.text}
            </p>
            {actionsFor(sheetFor).map((a) => (
              <SheetButton
                key={a.label}
                danger={a.danger}
                onClick={() => {
                  setSheetFor(null);
                  a.onClick();
                }}
              >
                {a.label}
              </SheetButton>
            ))}
          </div>
        )}
      </Modal>

      <DeleteDialog
        open={!!toDelete}
        count={toDelete?.length ?? 0}
        everyone={toDelete ? everyoneForAll(toDelete) : "no"}
        busy={busy}
        onEveryone={() => toDelete && void doDeleteForEveryone(toDelete)}
        onMe={() => toDelete && void doDeleteForMe(toDelete)}
        onClose={() => setToDelete(null)}
      />

      <ClearDialog kind={clearKind} busy={busy} onConfirm={() => void doClear()} onClose={() => setClearKind(null)} />

      <MessageInfo
        message={infoFor ? byId.get(infoFor.id) && !byId.get(infoFor.id)?.deleted ? byId.get(infoFor.id)! : null : null}
        receipt={infoFor ? receipts.get(infoFor.id) : undefined}
        direct={!group}
        onClose={() => setInfoFor(null)}
      />
    </div>
  );
}

/* ---------------- grouping ---------------- */

type Row = { kind: "divider"; key: string } | { kind: "msg"; key: string; m: Item; first: boolean };
interface Day {
  key: string;
  label: string;
  rows: Row[];
}

/**
 * Days → a flat list of rows. A message is "first" when it starts a run (a different
 * sender, a gap over 5 minutes, a system note, or the unread divider before it).
 * Flat rows (not nested runs) let each bubble animate out on its own.
 */
function groupItems(items: Item[], firstUnreadId?: string): Day[] {
  const days: Day[] = [];
  let day: Day | null = null;
  let prev: Item | null = null;
  for (const m of items) {
    const d = localDate(new Date(ms(m)));
    if (!day || day.key !== d) {
      day = { key: d, label: formatDay(d), rows: [] };
      days.push(day);
      prev = null;
    }
    const divider = m.id === firstUnreadId;
    if (divider) day.rows.push({ kind: "divider", key: "unread-divider" });
    const first =
      divider || !prev || prev.system || m.system || prev.senderId !== m.senderId || ms(m) - ms(prev) >= GROUP_GAP_MS;
    day.rows.push({ kind: "msg", key: m.id, m, first });
    prev = m;
  }
  return days;
}

function useStableEvent<Args extends unknown[], Result>(fn: (...args: Args) => Result) {
  const current = useRef(fn);
  useLayoutEffect(() => { current.current = fn; });
  return useCallback((...args: Args) => current.current(...args), []);
}

/* ---------------- one bubble ---------------- */

const Bubble = memo(function Bubble(props: {
  m: Item;
  mine: boolean;
  first: boolean;
  group: boolean;
  sender: PersonLite;
  readState?: ReadState;
  highlight: boolean;
  me: string;
  nameOf: (id: string) => string | undefined;
  mentionNames?: string;
  /** Set when this is a deleted-for-everyone tombstone. */
  deletedLabel?: string;
  /** The quoted message has since been deleted. */
  quoteDeleted: boolean;
  selecting: boolean;
  selected: boolean;
  actions: (m: Item) => MenuItem[];
  onToggle: (id: string) => void;
  onMention?: (uid: string) => void;
  onProfile?: (uid: string) => void;
  onReply: (m: Item) => void;
  onSheet: (m: Item) => void;
  onRetry: (id: string) => void;
  onQuote: (id: string) => void;
  onOpenImages: (items: ViewAttachment[], index: number) => void;
  onCancelUpload: (id: string) => void;
}) {
  const { m, mine, first, group, sender, readState, selecting } = props;
  const tomb = !!props.deletedLabel;
  const view: ViewAttachment[] = useMemo(
    () =>
      m.localFiles
        ? m.localFiles.map((f) => ({
            key: f.key,
            kind: f.kind,
            name: f.name,
            size: f.size,
            mime: f.mime,
            local: f.local,
            width: f.width,
            height: f.height,
            blur: f.blur,
            pages: f.pages,
            progress: f.state === "done" ? undefined : f.progress,
            failed: f.state === "failed",
          }))
        : (m.attachments ?? []).map((a, i) => ({ key: `${m.id}-${i}`, ...a })),
    [m.localFiles, m.attachments, m.id],
  );
  const images = view.filter((a) => a.kind === "image");
  const docs = view.filter((a) => a.kind === "file");
  // 1–3 emoji and nothing else: big, without a bubble.
  const big = !tomb && !view.length && !m.replyTo ? emojiOnlyCount(m.text) : 0;
  const showName = group && !mine && first;
  const [menu, setMenu] = useState(false);
  const swipe = useSwipe(
    () => !selecting && !tomb && !m.local && props.onReply(m),
    // Long-press: the action sheet, or (while selecting) add/remove this one.
    () => (selecting ? props.onToggle(m.id) : props.onSheet(m)),
  );
  const time = clock(ms(m));

  return (
    <motion.div
      id={`m-${m.id}`}
      exit={{ opacity: 0, height: 0, marginTop: 0, overflow: "hidden" }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={`group/msg relative flex flex-col overflow-visible ${mine ? "items-end" : "items-start"} ${first ? "mt-3" : "mt-0.5"} ${
        selecting ? "-mx-2 cursor-pointer rounded-lg px-2 py-0.5 transition-colors duration-200" : ""
      } ${props.selected ? "bg-accent-bg/70" : ""}`}
      onClick={selecting ? () => props.onToggle(m.id) : undefined}
      aria-selected={selecting ? props.selected : undefined}
    >
      <span data-read-marker aria-hidden className="pointer-events-none absolute bottom-0 h-px w-px" />
      <div className={`flex w-full items-start gap-2 ${mine ? "justify-end" : "justify-start"}`}>
        {/* selection checkmark */}
        <AnimatePresence initial={false}>
          {selecting && (
            <motion.span
              initial={{ opacity: 0, width: 0 }}
              animate={{ opacity: 1, width: 22 }}
              exit={{ opacity: 0, width: 0 }}
              transition={{ duration: 0.2 }}
              className={`flex shrink-0 items-center self-center ${mine ? "mr-auto" : ""}`}
              aria-hidden
            >
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border text-[11px] leading-none transition-colors duration-200 ${
                  props.selected ? "border-accent bg-accent text-white dark:text-[#0f0f10]" : "border-line bg-surface"
                }`}
              >
                {props.selected ? "✓" : ""}
              </span>
            </motion.span>
          )}
        </AnimatePresence>

        {group && !mine && (
          <div className="w-7 shrink-0">
            {first && (
              <button
                onClick={selecting ? undefined : () => props.onProfile?.(m.senderId)}
                className={props.onProfile && !selecting ? "cursor-pointer" : "cursor-default"}
                tabIndex={props.onProfile ? 0 : -1}
                aria-label={`View ${sender.name}'s profile`}
              >
                <PersonAvatar person={sender} size={28} />
              </button>
            )}
          </div>
        )}

        <div
          {...swipe.handlers}
          style={{ transform: swipe.dx ? `translateX(${swipe.dx}px)` : undefined, transition: swipe.dx ? "none" : "transform 220ms ease-out" }}
          className={`relative max-w-[75%] touch-pan-y sm:max-w-[60%] [@media(pointer:coarse)]:select-none ${selecting ? "pointer-events-none" : ""}`}
        >
          {/* swipe-to-reply hint */}
          {swipe.dx > 0 && (
            <span
              className="absolute -left-8 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-accent-bg text-[12px] text-accent"
              style={{ opacity: Math.min(1, swipe.dx / 56) }}
              aria-hidden
            >
              ↩
            </span>
          )}

          <div
            className={`relative rounded-[12px] border transition-colors duration-300 ${
              big
                ? "border-transparent bg-transparent px-0.5 pb-4 pt-0"
                : `${mine ? "border-bubble-me-line bg-bubble-me" : "border-line bg-surface"} ${images.length ? "p-1 pb-1.5" : "px-2.5 pb-1.5 pt-1.5"}`
            } ${first && !big ? (mine ? "rounded-tr-none" : "rounded-tl-none") : ""} ${
              m.local === "failed" ? "border-danger/40" : ""
            } ${props.highlight ? "ring-2 ring-accent/40" : ""}`}
          >
            {first && !big && <Tail mine={mine} />}

            {/* hover chevron → message menu (desktop) */}
            {!selecting && (
              <div className={`absolute right-1 top-1 z-20 ${menu ? "" : "hidden [@media(hover:hover)]:block"}`}>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenu((v) => !v);
                  }}
                  aria-label="Message options"
                  aria-haspopup="menu"
                  aria-expanded={menu}
                  className={`flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-muted transition-opacity duration-200 hover:text-fg focus-visible:opacity-100 ${
                    mine ? "bg-bubble-me" : "bg-surface"
                  } ${menu ? "opacity-100" : "opacity-0 group-hover/msg:opacity-100"}`}
                >
                  <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                    <path d="M3 4.5 6 7.5l3-3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <Menu open={menu} onClose={() => setMenu(false)} items={props.actions(m)} align="right" />
              </div>
            )}

            {showName && (
              <button
                onClick={selecting ? undefined : () => props.onProfile?.(m.senderId)}
                className={`mb-0.5 block max-w-full truncate pr-5 text-[12.5px] font-medium text-accent ${
                  props.onProfile && !selecting ? "cursor-pointer hover:underline" : "cursor-default"
                } underline-offset-2`}
              >
                {m.senderName}
              </button>
            )}

            {tomb ? (
              <p className="flex items-center gap-1.5 pr-1 text-[14px] italic leading-[1.45] text-muted">
                <NoEntryIcon />
                <span>{props.deletedLabel}</span>
                <span className="inline-block w-[40px]" aria-hidden />
              </p>
            ) : (
              <>
                {m.replyTo && (
                  <button
                    onClick={() => !selecting && props.onQuote(m.replyTo!.id)}
                    className={`mb-1 block w-full cursor-pointer rounded-md border-l-2 border-accent px-2 py-1 text-left ${
                      mine ? "bg-accent/[0.07]" : "bg-hover"
                    }`}
                  >
                    <span className="block truncate text-[12px] text-accent">{m.replyTo.senderName}</span>
                    {props.quoteDeleted ? (
                      <span className="flex items-center gap-1 text-[12.5px] italic text-muted">
                        <NoEntryIcon className="h-3 w-3" /> {DELETED_PREVIEW}
                      </span>
                    ) : (
                      <span className="line-clamp-2 text-[12.5px] text-muted">{m.replyTo.text}</span>
                    )}
                  </button>
                )}
                {images.length > 0 && (
                  <div className={m.text || docs.length ? "mb-1" : "mb-4"}>
                    <ImageGrid items={images} onOpen={(i) => !selecting && props.onOpenImages(images, i)} />
                  </div>
                )}
                {docs.length > 0 && (
                  <div className={`space-y-1.5 ${m.text ? "mb-1" : "mb-4"} ${images.length ? "px-0.5" : ""}`}>
                    {docs.map((a) => (
                      <DocCard
                        key={a.key}
                        a={a}
                        onCancel={m.local === "uploading" ? () => props.onCancelUpload(m.id) : undefined}
                        onRetry={m.local === "failed" ? () => props.onRetry(m.id) : undefined}
                      />
                    ))}
                  </div>
                )}
                {m.local === "uploading" && images.length > 0 && (
                  <button
                    onClick={() => props.onCancelUpload(m.id)}
                    className="mb-1 ml-1 cursor-pointer text-[12px] text-muted hover:text-fg"
                  >
                    Cancel upload
                  </button>
                )}
                {big ? (
                  <p
                    className="leading-none"
                    style={{ fontSize: big === 1 ? 44 : big === 2 ? 38 : 32, fontFamily: '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif' }}
                  >
                    {m.text}
                  </p>
                ) : (
                  m.text && (
                    <p className={`whitespace-pre-wrap break-words text-[14.5px] leading-[1.45] ${images.length ? "px-1.5" : ""}`}>
                      <MessageText text={m.text} mentions={m.mentions} nameOf={props.nameOf} me={props.me} onMention={props.onMention} />
                      {/* room for the time + ticks */}
                      <span className={`inline-block ${mine ? "w-[68px]" : "w-[44px]"}`} aria-hidden />
                    </p>
                  )
                )}
              </>
            )}

            <span
              className={`absolute bottom-1 right-2 flex select-none items-center gap-1 text-[11px] leading-none ${
                big ? "rounded-full bg-surface/80 px-1.5 py-0.5 text-muted" : "text-faint"
              }`}
            >
              <time dateTime={new Date(ms(m)).toISOString()}>{time}</time>
              {mine && readState && !tomb && <MessageTicks state={readState} />}
            </span>
          </div>
        </div>
      </div>
      {m.local === "failed" && !selecting && (
        <button onClick={() => props.onRetry(m.id)} className="mt-1 cursor-pointer text-[12px] text-danger hover:underline">
          Not sent · Tap to retry
        </button>
      )}
    </motion.div>
  );
}, (before, after) => (Object.keys(after) as (keyof typeof after)[]).every((key) =>
  key === "sender" ? JSON.stringify(before.sender) === JSON.stringify(after.sender) : Object.is(before[key], after[key])));

/** The small tail on the first bubble of a run. */
function Tail({ mine }: { mine: boolean }) {
  const fill = mine ? "var(--bubble-me)" : "var(--surface)";
  const stroke = mine ? "var(--bubble-me-line)" : "var(--line)";
  return (
    <svg
      aria-hidden
      width="8"
      height="11"
      viewBox="0 0 8 11"
      className={`absolute -top-px ${mine ? "-right-[7px]" : "-left-[7px] -scale-x-100"}`}
    >
      <path d="M0 0H8L1.6 10H0Z" fill={fill} />
      <path d="M1 0.5H7.1L1.5 9.4" fill="none" stroke={stroke} strokeWidth="1" />
    </svg>
  );
}

function SheetButton({ onClick, children, danger }: { onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`cursor-pointer rounded-md px-2 py-3 text-left text-[14.5px] transition-colors duration-200 hover:bg-hover ${
        danger ? "text-danger" : ""
      }`}
    >
      {children}
    </button>
  );
}

/** Swipe right to reply, long-press (450 ms) for the menu — touch only. */
function useSwipe(onReply: () => void, onLongPress: () => void) {
  const [dx, setDx] = useState(0);
  const dxRef = useRef(0);
  const st = useRef<{ x: number; y: number; lock: "h" | "v" | null; timer: ReturnType<typeof setTimeout>; fired: boolean } | null>(null);

  const set = (v: number) => {
    dxRef.current = v;
    setDx(v);
  };
  const end = () => {
    const s = st.current;
    if (s) clearTimeout(s.timer);
    if (s?.lock === "h" && dxRef.current >= 56) onReply();
    st.current = null;
    set(0);
  };

  return {
    dx,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType !== "touch") return;
        const s = {
          x: e.clientX,
          y: e.clientY,
          lock: null as "h" | "v" | null,
          fired: false,
          timer: setTimeout(() => {
            if (st.current && !st.current.lock) {
              st.current.fired = true;
              navigator.vibrate?.(10);
              onLongPress();
            }
          }, 450),
        };
        st.current = s;
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = st.current;
        if (!s) return;
        const mx = e.clientX - s.x;
        const my = e.clientY - s.y;
        if (!s.lock && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
          clearTimeout(s.timer);
          s.lock = Math.abs(mx) > Math.abs(my) && mx > 0 ? "h" : "v";
        }
        if (s.lock === "h") set(Math.max(0, Math.min(72, mx)));
      },
      onPointerUp: end,
      onPointerCancel: end,
      onContextMenu: (e: React.MouseEvent) => {
        if (st.current?.fired) e.preventDefault();
      },
    },
  };
}

function ThreadSkeleton() {
  const rows = [
    { mine: false, w: "w-48" },
    { mine: false, w: "w-64" },
    { mine: true, w: "w-40" },
    { mine: false, w: "w-56" },
    { mine: true, w: "w-52" },
  ];
  return (
    <div className="space-y-2 py-6" aria-busy aria-label="Loading messages">
      {rows.map((r, i) => (
        <div key={i} className={`flex ${r.mine ? "justify-end" : "justify-start"}`}>
          <span className={`h-9 ${r.w} max-w-[70%] animate-pulse rounded-[12px] border border-line ${r.mine ? "bg-bubble-me" : "bg-surface"}`} />
        </div>
      ))}
    </div>
  );
}

function docMime(name: string) {
  return DOC_TYPES[ext(name)] ?? "application/octet-stream";
}
