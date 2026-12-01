"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "@/components/auth/SessionProvider";
import { useInboxData } from "@/components/chat/InboxProvider";
import { EVERYONE, isClearedForMe, mentionHref, TEAM_ID } from "@/lib/chat";
import {
  useRecentTasks,
  useCallsRange,
  useMyWaitingUpdateRequests,
  useStaff,

  useUpdateRequestsSince,
} from "@/lib/firebase/hooks";
import { addDaysTo, calendarHref, isClosed, type CalendarNotification } from "@/lib/calendar";
import { useMyCalendarItems, useMyNotifications } from "@/lib/firebase/calendar-hooks";
import { showNotification } from "@/lib/notify";
import { playSound } from "@/lib/sounds";
import { localDate, tsMillis } from "@/lib/utils";
import type { AppUser, Conversation, Role } from "@/types";

/*
 * The Activity feed is derived from data that already exists (no extra collection):
 *  - @mentions            conversations/{id}.lastMention.{me | everyone}
 *  - client-room messages conversations/{client_*}.lastMessage
 *  - cabin calls          calls (to me, or — for admins — acknowledged calls I made)
 *  - update requests      updateRequests (waiting for me, or — admins — replies)
 *  - tasks                tasks (assigned to me, or — admins — completed by the team)
 *  - calendar             notifications (server-written: assignments, approvals, mentions,
 *                         daily reminders) + due-soon / publishing-today computed here
 * Read state is per device (localStorage); reading a chat also marks its items read.
 */

export type ActivityTab = "all" | "mentions" | "calls" | "tasks" | "calendar";
export type ActivityKind = "mention" | "call" | "request" | "task" | "message" | "calendar";

export interface ActivityActor {
  id?: string;
  name: string;
  role?: Role;
  photo?: string | null;
  photoThumb?: string | null;
  avatarTint?: number | null;
}

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  at: number;
  actor: ActivityActor;
  /** "mentioned you in" */
  action: string;
  /** "#Team" / task title */
  target?: string;
  preview?: string;
  href: string;
  /** Read because the source says so (e.g. the chat was opened since). */
  sourceRead?: boolean;
}

export const TAB_KINDS: Record<ActivityTab, ActivityKind[] | null> = {
  all: null,
  mentions: ["mention"],
  calls: ["call", "request"],
  tasks: ["task"],
  calendar: ["calendar"],
};

const CAL_ACTION: Record<CalendarNotification["event"], string> = {
  assigned: "assigned you to",
  approval_requested: "asked for your approval on",
  approved: "approved",
  changes_requested: "requested changes on",
  mention: "mentioned you on",
  comment: "commented on",
  due_soon: "· due tomorrow:",
  publish_today: "· scheduled today:",
  overdue: "· overdue:",
};

interface ReadState {
  allAt: number;
  ids: string[];
}

interface ActivityValue {
  items: ActivityItem[];
  unreadCount: number;
  isRead: (item: ActivityItem) => boolean;
  markRead: (id: string) => void;
  markAllRead: () => void;
}

const ActivityContext = createContext<ActivityValue | null>(null);

export function useActivity() {
  const v = useContext(ActivityContext);
  if (!v) throw new Error("useActivity must be used inside <ActivityProvider>");
  return v;
}

const WINDOW_DAYS = 7;
const KEY = (uid: string) => `activityRead:${uid}`;

function readState(uid: string): ReadState {
  try {
    const raw = localStorage.getItem(KEY(uid));
    if (raw) return JSON.parse(raw) as ReadState;
  } catch {}
  // First visit: only the last day counts as new.
  return { allAt: Date.now() - 86_400_000, ids: [] };
}

export function ActivityProvider({ children }: { children: React.ReactNode }) {
  const { uid, role } = useSession();
  const { prefs } = usePrefs();
  const toast = useToast();
  const { conversations } = useInboxData();
  const [since] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - WINDOW_DAYS);
    return d;
  });
  const [until] = useState(() => new Date(Date.now() + 86_400_000));
  const staffEnabled = role !== "client";
  const { data: staff } = useStaff(staffEnabled);
  const people = useMemo(() => new Map(staff.map((p) => [p.id, p])), [staff]);

  // Each role only subscribes to what it can read.
  const myCalls = useCallsRange("employeeId", role === "employee" ? uid : null, since, until);
  const madeCalls = useCallsRange("calledBy", role === "admin" ? uid : null, since, until);
  const myRequests = useMyWaitingUpdateRequests(role === "employee" ? uid : null);
  const allRequests = useUpdateRequestsSince(role === "admin", since);
  const myTasks = useRecentTasks(role === "employee", "createdAt", since, uid);
  const allTasks = useRecentTasks(role === "admin", "completedAt", since);
  const calNotes = useMyNotifications(uid);
  const myCal = useMyCalendarItems(role !== "client" ? uid : null);

  // A sound (and a browser notification when the tab is hidden) for new calendar notifications.
  const seenNotes = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (calNotes.loading) return;
    const ids = new Set(calNotes.data.map((n) => n.id));
    if (seenNotes.current) {
      const fresh = calNotes.data.filter((n) => !seenNotes.current!.has(n.id) && Date.now() - tsMillis(n.at) < 5 * 60_000);
      if (fresh.length && prefs.calendar) {
        playSound("calendar");
        if (!document.hidden) toast(fresh[0].title);
        if (document.hidden) showNotification("mention", fresh[0].title, { body: fresh[0].body, tag: `calendar:${fresh[0].id}`, onClick: () => window.location.assign(fresh[0].href) });
      }
    }
    seenNotes.current = ids;
  }, [calNotes.data, calNotes.loading, prefs.calendar, toast]);

  const [read, setRead] = useState<ReadState>({ allAt: Date.now() - 86_400_000, ids: [] });
  useEffect(() => {
    setRead(readState(uid));
    const onStorage = (e: StorageEvent) => e.key === KEY(uid) && setRead(readState(uid));
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [uid]);
  const persist = useCallback(
    (next: ReadState) => {
      setRead(next);
      try {
        localStorage.setItem(KEY(uid), JSON.stringify({ allAt: next.allAt, ids: next.ids.slice(-300) }));
      } catch {}
    },
    [uid],
  );

  const items = useMemo(() => {
    const out: ActivityItem[] = [];
    const min = since.getTime();
    const actorOf = (id: string, fallback?: string, c?: Conversation): ActivityActor => {
      const p = people.get(id);
      if (p) return actorFromUser(p);
      const m = c?.memberInfo?.[id];
      return { id, name: m?.name ?? fallback ?? (id === "auto" ? "Hourly check-in" : "Someone"), role: m?.role, photo: m?.photo, avatarTint: m?.avatarTint };
    };

    // Mentions.
    for (const c of conversations) {
      const entries = [c.lastMention?.[uid], c.id === TEAM_ID ? c.lastMention?.[EVERYONE] : undefined];
      for (const lm of entries) {
        if (!lm?.messageId || lm.by === uid) continue;
        const at = tsMillis(lm.at);
        if (!at || at < min || isClearedForMe(c, uid)) continue;
        out.push({
          id: `mention:${lm.messageId}`,
          kind: "mention",
          at,
          actor: actorOf(lm.by, lm.byName, c),
          action: "mentioned you in",
          target: roomName(c, role),
          preview: lm.text,
          href: mentionHref(role, c.id, lm.messageId),
          sourceRead: tsMillis(c.lastRead?.[uid]) >= at,
        });
      }
    }

    // Client-room messages (latest per room).
    for (const c of conversations) {
      if (c.type !== "client" || !c.lastMessageAt || !c.lastSenderId || c.lastSenderId === uid) continue;
      const at = tsMillis(c.lastMessageAt);
      if (at < min || isClearedForMe(c, uid)) continue;
      const fromClient = c.lastSenderId === c.clientId;
      if (role !== "client" && !fromClient) continue;
      out.push({
        id: `message:${c.id}:${at}`,
        kind: "message",
        at,
        actor: actorOf(c.lastSenderId, undefined, c),
        action: role === "client" ? "replied in" : "sent a message in",
        target: role === "client" ? "your project chat" : roomName(c, role),
        preview: c.lastMessage,
        href: role === "client" ? "/client/chat" : `${role === "admin" ? "/admin" : "/dashboard"}/chat?c=${encodeURIComponent(c.id)}`,
        sourceRead: tsMillis(c.lastRead?.[uid]) >= at,
      });
    }

    if (role === "employee") {
      for (const call of myCalls.data) {
        const at = tsMillis(call.calledAt);
        if (!at || call.status === "cancelled") continue;
        out.push({
          id: `call:${call.id}`,
          kind: "call",
          at,
          actor: actorOf(call.calledBy),
          action: "called you to the cabin",
          preview: call.status === "acknowledged" ? "You said you’re on your way." : "Waiting for you",
          href: "/dashboard",
          sourceRead: call.status === "acknowledged",
        });
      }
      for (const r of myRequests.data) {
        const at = tsMillis(r.requestedAt);
        if (!at) continue;
        out.push({
          id: `request:${r.id}`,
          kind: "request",
          at,
          actor: r.source === "auto" ? { name: "Hourly check-in" } : actorOf(r.requestedBy),
          action: "asked you for an update",
          preview: "What are you working on right now?",
          href: "/dashboard",
        });
      }
      for (const t of myTasks.data) {
        const at = tsMillis(t.createdAt);
        if (!at || at < min) continue;
        out.push({
          id: `task:${t.id}`,
          kind: "task",
          at,
          actor: actorOf(t.assignedBy),
          action: "assigned you",
          target: t.title,
          preview: t.dueDate ? `Due ${t.dueDate}` : undefined,
          href: `/dashboard?task=${encodeURIComponent(t.id)}`,
        });
      }
    }

    if (role === "admin") {
      for (const call of madeCalls.data) {
        const at = tsMillis(call.acknowledgedAt);
        if (call.status !== "acknowledged" || !at) continue;
        out.push({
          id: `call:${call.id}`,
          kind: "call",
          at,
          actor: actorOf(call.employeeId),
          action: "is on the way to the cabin",
          href: "/admin",
        });
      }
      for (const r of allRequests.data) {
        const at = tsMillis(r.answeredAt);
        if (r.status !== "answered" || !at) continue;
        out.push({
          id: `request:${r.id}`,
          kind: "request",
          at,
          actor: actorOf(r.employeeId),
          action: "replied to an update request",
          preview: r.response,
          href: "/admin/updates?tab=hourly",
        });
      }
      for (const t of allTasks.data) {
        const at = tsMillis(t.completedAt);
        if (t.status !== "done" || !at || at < min) continue;
        out.push({
          id: `task:${t.id}:done`,
          kind: "task",
          at,
          actor: actorOf(t.assignedTo),
          action: "completed",
          target: t.title,
          href: `/admin?task=${encodeURIComponent(t.id)}`,
        });
      }
    }

    // Calendar: server notifications, plus reminders computed here for my assigned items
    // (same ids as the daily job's, so they never show twice).
    const calIds = new Set<string>();
    for (const n of calNotes.data) {
      const at = tsMillis(n.at);
      if (!at || at < min) continue;
      const key = n.id.startsWith(`${uid}_`) ? n.id.slice(uid.length + 1) : n.id;
      calIds.add(`cal:${key}`);
      const reminder = ["due_soon", "publish_today", "overdue"].includes(n.event);
      out.push({
        id: `cal:${key}`,
        kind: "calendar",
        at,
        actor: n.byId ? actorOf(n.byId, n.byName) : { name: "Calendar" },
        action: reminder ? `${CAL_ACTION[n.event]}` : CAL_ACTION[n.event] ?? n.title,
        target: reminder ? undefined : n.body.split(" · ")[0].split(": ")[0],
        preview: n.body,
        href: n.href,
      });
    }
    if (role !== "client") {
      const today = localDate(), tomorrow = addDaysTo(today, 1);
      const dayStart = new Date(); dayStart.setHours(9, 30, 0, 0);
      for (const i of myCal.data) {
        if (isClosed(i.status)) continue;
        const add = (key: string, action: string, preview: string) => {
          if (calIds.has(`cal:${key}`)) return;
          out.push({ id: `cal:${key}`, kind: "calendar", at: Math.min(Date.now(), dayStart.getTime()), actor: { name: "Calendar" }, action, preview, href: calendarHref(role, i.id) });
        };
        if (i.dueDate === tomorrow) add(`due_${i.id}_${i.dueDate}`, "· due tomorrow:", i.title);
        if (i.date === today && !i.recurrence) add(`today_${i.id}_${today}`, "· scheduled today:", i.title);
      }
    }

    return out.sort((a, b) => b.at - a.at);
  }, [conversations, uid, role, people, since, myCalls.data, myRequests.data, myTasks.data, madeCalls.data, allRequests.data, allTasks.data, calNotes.data, myCal.data]);

  const readIds = useMemo(() => new Set(read.ids), [read.ids]);
  const isRead = useCallback(
    (i: ActivityItem) => !!i.sourceRead || i.at <= read.allAt || readIds.has(i.id),
    [read.allAt, readIds],
  );
  const unreadCount = items.filter((i) => !isRead(i)).length;

  const markRead = useCallback(
    (id: string) => {
      if (readIds.has(id)) return;
      persist({ allAt: read.allAt, ids: [...read.ids, id] });
    },
    [persist, read, readIds],
  );
  const markAllRead = useCallback(() => persist({ allAt: Date.now(), ids: [] }), [persist]);

  return (
    <ActivityContext.Provider value={{ items, unreadCount, isRead, markRead, markAllRead }}>{children}</ActivityContext.Provider>
  );
}

export function actorFromUser(p: AppUser): ActivityActor {
  return { id: p.id, name: p.name, role: p.role, photo: p.photoThumb ?? p.photo, avatarTint: p.avatarTint };
}

function roomName(c: Conversation, role: Role) {
  if (c.id === TEAM_ID) return "#Team";
  if (c.type === "client") {
    if (role === "client") return c.title || "your project";
    const client = c.memberInfo?.[c.clientId ?? ""]?.name;
    return [client, c.title].filter(Boolean).join(" · ") || "a client chat";
  }
  return "a direct message";
}
