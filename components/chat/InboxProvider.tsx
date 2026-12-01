"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/components/auth/SessionProvider";
import { repairReceiptDirectories, syncMyProfile } from "@/lib/admin/profile";
import {
  ensureTeamRoom,
  markDelivered,
  hasUnreadMention,
  isClearedForMe,
  isUnread,
  mentionHref,
  TEAM_ID,
  unhideConversation,
  unreadLastMention,
} from "@/lib/chat";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { setUnreadCount } from "@/lib/attention";
import { showNotification } from "@/lib/notify";
import { playSound, vibrate } from "@/lib/sounds";
import { useClientConversations, useDoc, useMyConversations, useStaff } from "@/lib/firebase/hooks";
import type { ReceiptPerson } from "@/lib/chat-status";
import { tsMillis } from "@/lib/utils";
import type { Conversation, LastMention, Role } from "@/types";

/** One "Priya mentioned you" pop-up. */
export interface MentionAlert {
  /** = messageId */
  id: string;
  conversationId: string;
  messageId: string;
  by: string;
  byName: string;
  text: string;
  /** ms */
  at: number;
  /** "Team", "Mukul — Evergreen site", … */
  room: string;
  photo?: string | null;
  tint?: number | null;
  senderRole?: Role;
  href: string;
}

const MAX_ALERTS = 20;
/** Remembered per tab so a refresh doesn't pop the same mention up again. */
const SHOWN_KEY = (uid: string) => `mentionShown:${uid}`;

function readShown(uid: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(SHOWN_KEY(uid));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function writeShown(uid: string, ids: Set<string>) {
  try {
    sessionStorage.setItem(SHOWN_KEY(uid), JSON.stringify([...ids].slice(-100)));
  } catch {}
}

interface InboxValue {
  receiptPeople: ReceiptPerson[];
  conversations: Conversation[];
  byId: Map<string, Conversation>;
  unreadCount: number;
  /** Conversations where I have an unread @mention. */
  mentionCount: number;
  loading: boolean;
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  /** Mention pop-ups waiting on screen, newest first. */
  mentionAlerts: MentionAlert[];
  dismissMention: (id: string) => void;
  dismissAllMentions: () => void;
}

const InboxContext = createContext<InboxValue | null>(null);
type InboxData = Pick<InboxValue, "conversations" | "byId" | "receiptPeople">;
const InboxDataContext = createContext<InboxData | null>(null);
const InboxSummaryContext = createContext<{ unreadCount: number; mentionCount: number } | null>(null);
const InboxThreadContext = createContext<Pick<InboxValue, "setActiveId" | "receiptPeople"> | null>(null);

export function useInboxData() {
  const value = useContext(InboxDataContext);
  if (!value) throw new Error("useInboxData must be used inside <InboxProvider>");
  return value;
}
export function useInboxSummary() {
  const value = useContext(InboxSummaryContext);
  if (!value) throw new Error("useInboxSummary must be used inside <InboxProvider>");
  return value;
}
export function useInboxThread() {
  const value = useContext(InboxThreadContext);
  if (!value) throw new Error("useInboxThread must be used inside <InboxProvider>");
  return value;
}

export function useInbox() {
  const v = useContext(InboxContext);
  if (!v) throw new Error("useInbox must be used inside <InboxProvider>");
  return v;
}

/**
 * One real-time view of every conversation this person can see:
 * - their 1:1 chats and client chats they're a member of
 * - the team room (admins + employees)
 * - every client chat (admins)
 */
export function InboxProvider({ children }: { children: React.ReactNode }) {
  const { uid, role, ready } = useSession();
  const staff = role !== "client";
  const mine = useMyConversations(uid);
  const team = useDoc<Conversation>(staff && ready ? `conversations/${TEAM_ID}` : null);
  const clientRooms = useClientConversations(role === "admin");
  const { data: staffData } = useStaff(staff && ready);
  const receiptPeople = useMemo(() => staffData.map((p) => ({ ...p, photo: p.photoThumb ?? p.photo })), [staffData]);
  const people = useMemo(() => new Map(receiptPeople.map((p) => [p.id, p])), [receiptPeople]);
  const { isMuted, prefs } = usePrefs();
  const router = useRouter();
  const toast = useToast();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mentionAlerts, setMentionAlerts] = useState<MentionAlert[]>([]);
  const dismissMention = useCallback((id: string) => setMentionAlerts((xs) => xs.filter((x) => x.id !== id)), []);
  const dismissAllMentions = useCallback(() => setMentionAlerts([]), []);
  /** When this tab loaded: older mentions never pop up. */
  const loadedAt = useRef(Date.now());
  /** Mentions already present on the first snapshot (history, not news). */
  const historic = useRef<Set<string> | null>(null);
  /** Mentions already popped up in this tab (also kept in sessionStorage). */
  const shown = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (staff && ready && !team.loading && !team.exists) ensureTeamRoom().catch(() => {});
  }, [staff, ready, team.loading, team.exists]);

  // Client rooms list admins in memberInfo (so clients see their photo and can @mention them).
  // Rooms created before that change are healed the first time an admin signs in.
  const healed = useRef(false);
  useEffect(() => {
    if (role !== "admin" || healed.current || clientRooms.loading) return;
    if (clientRooms.data.some((c) => c.members.length > 0 && !c.memberInfo?.[uid])) {
      healed.current = true;
      void syncMyProfile();
    }
  }, [role, uid, clientRooms.loading, clientRooms.data]);

  const receiptsHealed = useRef(false);
  useEffect(() => {
    if (role !== "admin" || receiptsHealed.current || clientRooms.loading) return;
    if (clientRooms.data.some((c) => c.members.length > 0 && (
      c.members.some((id) => !c.memberInfo?.[id]?.status)
      || Object.values(c.memberInfo ?? {}).some((p) => !p.status)
    ))) {
      receiptsHealed.current = true;
      void repairReceiptDirectories();
    }
  }, [role, clientRooms.loading, clientRooms.data]);

  const conversations = useMemo(() => {
    const map = new Map<string, Conversation>();
    [...mine.data, ...clientRooms.data, ...(team.data ? [team.data] : [])].forEach((c) => map.set(c.id, c));
    return [...map.values()].sort((a, b) => tsMillis(b.lastMessageAt) - tsMillis(a.lastMessageAt));
  }, [mine.data, clientRooms.data, team.data]);

  // Trailing timers ensure bursts inside the throttle window are eventually acknowledged.
  const deliveredAt = useRef(new Map<string, number>());
  useEffect(() => {
    if (!uid || !ready) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    conversations.forEach((c) => {
      if (c.lastSenderId === uid || tsMillis(c.lastMessageAt) <= Math.max(tsMillis(c.lastDelivered?.[uid]), tsMillis(c.lastRead?.[uid]))) return;
      const key = `${uid}:${c.id}`;
      const deliver = () => {
        deliveredAt.current.set(key, Date.now());
        void markDelivered(c.id, uid);
      };
      const delay = Math.max(0, 5000 - (Date.now() - (deliveredAt.current.get(key) ?? 0)));
      if (delay) timers.push(setTimeout(deliver, delay));
      else deliver();
    });
    return () => timers.forEach(clearTimeout);
  }, [conversations, uid, ready]);

  // "Delete chat": once a newer message arrives (sent or received), take me off hiddenFor.
  const unhidden = useRef(new Set<string>());
  useEffect(() => {
    conversations.forEach((c) => {
      const key = `${c.id}:${tsMillis(c.lastMessageAt)}`;
      if (c.hiddenFor?.includes(uid) && !isClearedForMe(c, uid) && !unhidden.current.has(key)) {
        unhidden.current.add(key);
        void unhideConversation(c.id, uid);
      }
    });
  }, [conversations, uid]);

  const byId = useMemo(() => new Map(conversations.map((c) => [c.id, c])), [conversations]);
  const unreadCount = conversations.filter((c) => isUnread(c, uid)).length;
  const mentionCount = conversations.filter((c) => hasUnreadMention(c, uid)).length;

  // "(3) Chat · Office" in the tab title + a badge on the favicon.
  useEffect(() => setUnreadCount(unreadCount), [unreadCount]);

  // A loud double tone when a new message lands in a conversation you're not looking at
  // (unless it's muted). When someone @mentions you (even in muted rooms): the mention pop-up,
  // a stronger triple tone and, while the tab is hidden, a notification. A mention in the chat
  // you're already reading just gets a soft ping. Notifications for plain messages only while hidden.
  const lastSeen = useRef<Map<string, number> | null>(null);
  const allLoaded = !mine.loading && !clientRooms.loading && (!staff || !team.loading);
  useEffect(() => {
    if (!allLoaded) return;
    const now = new Map(conversations.map((c) => [c.id, tsMillis(c.lastMessageAt)]));
    const prev = lastSeen.current;
    lastSeen.current = now;
    const shownIds = (shown.current ??= readShown(uid));
    if (!prev) {
      // First load: don't chime or pop up for history.
      historic.current = new Set(
        conversations.flatMap((c) => Object.values(c.lastMention ?? {}).map((lm) => lm?.messageId).filter(Boolean) as string[]),
      );
      return;
    }
    // A room that shows up later (e.g. the Team doc loading after the rest): its mentions are history too.
    conversations.forEach((c) => {
      if (prev.has(c.id)) return;
      Object.values(c.lastMention ?? {}).forEach((lm) => lm?.messageId && historic.current?.add(lm.messageId));
    });
    const visible = document.visibilityState === "visible";
    const away = (c: Conversation) => c.id !== activeId || !visible;

    const fresh = conversations.flatMap((c) => {
      if (!prefs.mentions) return [];
      const lm = unreadLastMention(c, uid);
      if (!lm || historic.current?.has(lm.messageId) || shownIds.has(lm.messageId)) return [];
      if (tsMillis(lm.at) < loadedAt.current - 60_000) return []; // older than this tab
      return [{ c, lm }];
    });
    if (fresh.length) {
      fresh.forEach(({ lm }) => shownIds.add(lm.messageId));
      writeShown(uid, shownIds);
    }
    const popups = fresh.filter(({ c }) => away(c));
    const mentionedIds = new Set(fresh.map(({ c }) => c.id));

    const messages = conversations.filter(
      (c) =>
        c.lastSenderId !== uid &&
        tsMillis(c.lastMessageAt) > (prev.get(c.id) ?? 0) &&
        away(c) &&
        prefs.messages &&
        (c.id.startsWith("dm_") ? prefs.directMessages : prefs.groupMessages) &&
        !isMuted(c.id) &&
        !mentionedIds.has(c.id),
    );
    const senderOf = (c: Conversation) => people.get(c.lastSenderId ?? "")?.name ?? c.memberInfo?.[c.lastSenderId ?? ""]?.name;

    if (popups.length) {
      const alerts = popups.map(({ c, lm }) => toAlert(c, lm, role, people.get(lm.by)));
      setMentionAlerts((xs) => [...alerts, ...xs.filter((x) => !alerts.some((a) => a.id === x.id))].slice(0, MAX_ALERTS));
      playSound("mention");
      vibrate([80, 60, 80, 60, 80]);
      if (!visible) {
        alerts.forEach((a) =>
          showNotification("mention", `${firstName(a.byName)} mentioned you`, {
            body: a.text,
            tag: a.messageId,
            requireInteraction: false,
            onClick: () => {
              setMentionAlerts((xs) => xs.filter((x) => x.id !== a.id));
              router.push(a.href);
            },
          }),
        );
      }
    } else if (fresh.length) {
      playSound("soft"); // mentioned in the chat I'm reading
    } else if (messages.length) {
      playSound("message");
      vibrate(60);
      if (visible) {
        const conversation = messages[0];
        const base = role === "client" ? "/client/chat" : role === "admin" ? "/admin/chat" : "/dashboard/chat";
        toast(`${senderOf(conversation) ?? "New message"}: ${(conversation.lastMessage || "New attachment").slice(0, 100)}`, "default", {
          action: { label: "Open", onClick: () => router.push(role === "client" ? base : `${base}?c=${encodeURIComponent(conversation.id)}`) },
        });
      }
    }
    if (!visible) {
      messages.forEach((c) =>
        showNotification("message", `${senderOf(c)?.split(" ")[0] ?? "New message"}${c.id === TEAM_ID ? " in Team" : ""}`, {
          body: c.lastMessage ?? "",
          tag: `msg-${c.id}`,
          requireInteraction: false,
        }),
      );
    }
  }, [conversations, uid, role, activeId, allLoaded, people, isMuted, prefs.messages, prefs.directMessages, prefs.groupMessages, prefs.mentions, router, toast]);

  // Advancing the read watermark (including on another device) clears its pop-ups.
  useEffect(() => {
    setMentionAlerts((xs) => {
      const keep = xs.filter((a) => {
        const c = byId.get(a.conversationId);
        return !c || tsMillis(c.lastRead?.[uid]) < a.at;
      });
      return keep.length === xs.length ? xs : keep;
    });
  }, [activeId, byId, uid]);

  // Most screens only need messages/receipts. Typing changes belong to the open
  // chat and must not invalidate home, search, activity, or navigation badges.
  const stableData = useRef<{ key: string; conversations: Conversation[] }>({ key: "", conversations: [] });
  const withoutTyping = conversations.map(({ typing: _typing, ...conversation }) => conversation as Conversation);
  const dataKey = JSON.stringify(withoutTyping);
  if (stableData.current.key !== dataKey) stableData.current = { key: dataKey, conversations: withoutTyping };
  const dataConversations = stableData.current.conversations;
  const dataValue = useMemo(() => ({ conversations: dataConversations, byId: new Map(dataConversations.map(c => [c.id, c])), receiptPeople }), [dataConversations, receiptPeople]);
  const summaryValue = useMemo(() => ({ unreadCount, mentionCount }), [unreadCount, mentionCount]);
  const threadValue = useMemo(() => ({ setActiveId, receiptPeople }), [setActiveId, receiptPeople]);

  return (
    <InboxSummaryContext.Provider value={summaryValue}>
    <InboxDataContext.Provider value={dataValue}>
    <InboxThreadContext.Provider value={threadValue}>
    <InboxContext.Provider
      value={{
        receiptPeople,
        conversations,
        byId,
        unreadCount,
        mentionCount,
        loading: mine.loading,
        activeId,
        setActiveId,
        mentionAlerts,
        dismissMention,
        dismissAllMentions,
      }}
    >
      {children}
    </InboxContext.Provider>
    </InboxThreadContext.Provider>
    </InboxDataContext.Provider>
    </InboxSummaryContext.Provider>
  );
}

interface StaffLite {
  name: string;
  role: Role;
  photo?: string | null;
  avatarTint?: number | null;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Someone";

/** "Team", "Mukul — Evergreen site" (staff), or the project name (the client themself). */
function roomLabel(c: Conversation, role: Role) {
  if (c.id === TEAM_ID) return "Team";
  if (c.id.startsWith("group_")) return c.name || c.title || "a group";
  if (c.type === "client") {
    if (role === "client") return c.title || "your project chat";
    const client = c.memberInfo?.[c.clientId ?? ""]?.name;
    return [client, c.title].filter(Boolean).join(" — ") || "a client chat";
  }
  return "a chat";
}

function toAlert(c: Conversation, lm: LastMention, role: Role, staff?: StaffLite): MentionAlert {
  const info = c.memberInfo?.[lm.by];
  return {
    id: lm.messageId,
    conversationId: c.id,
    messageId: lm.messageId,
    by: lm.by,
    byName: staff?.name ?? info?.name ?? lm.byName ?? "Someone",
    text: lm.text ?? "",
    at: tsMillis(lm.at) || Date.now(),
    room: roomLabel(c, role),
    photo: staff?.photo ?? info?.photo ?? null,
    tint: staff?.avatarTint ?? info?.avatarTint ?? null,
    senderRole: staff?.role ?? info?.role,
    href: mentionHref(role, c.id, lm.messageId),
  }
}
