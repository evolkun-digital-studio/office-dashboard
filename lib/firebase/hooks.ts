"use client";

import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
  type DocumentData,
  type Query,
  type QuerySnapshot,
  type FirestoreError,
  type QueryConstraint,
} from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import { clientAuth, db } from "./client";
import type { Activity, AppUser, Call, Client, Conversation, DailyUpdate, JobRole, Message, Task, UpdateRequest } from "@/types";

interface SnapshotState<T> {
  data: T[];
  loading: boolean;
  error: Error | null;
}

// Queries with the same contract share one listener and mapping source across pages.
// Include auth identity, and discard the entire entry on the final unmount so no
// account's cached view can survive into another session on a shared device.
type SnapshotConsumer = { next: (snap: QuerySnapshot<DocumentData>) => void; error: (error: FirestoreError) => void };
const sharedQueries = new Map<string, { consumers: Set<SnapshotConsumer>; latest?: QuerySnapshot<DocumentData>; unsubscribe: () => void }>();
function subscribeQuery(q: Query<DocumentData>, key: string, consumer: SnapshotConsumer) {
  const identity = `${clientAuth().currentUser?.uid ?? "anonymous"}:${key}`;
  let entry = sharedQueries.get(identity);
  if (!entry) {
    entry = { consumers: new Set(), unsubscribe: () => {} };
    sharedQueries.set(identity, entry);
    const current = entry;
    current.unsubscribe = onSnapshot(q, snap => {
      current.latest = snap;
      current.consumers.forEach(c => c.next(snap));
    }, error => {
      // Firestore terminates a listener after an error. Evict it immediately so
      // independently scheduled retries cannot attach to a dead subscription.
      if (sharedQueries.get(identity) === current) sharedQueries.delete(identity);
      current.latest = undefined;
      current.consumers.forEach(c => c.error(error));
    });
  }
  entry.consumers.add(consumer);
  if (entry.latest) consumer.next(entry.latest);
  const current = entry;
  return () => {
    current.consumers.delete(consumer);
    if (!current.consumers.size) {
      current.unsubscribe();
      if (sharedQueries.get(identity) === current) sharedQueries.delete(identity);
    }
  };
}

/**
 * Subscribes to a Firestore query in real time. `key` must change whenever
 * the query changes (queries are not referentially stable).
 */
export function useSnapshot<T>(makeQuery: () => Query<DocumentData> | null, key: string): SnapshotState<T> {
  const [state, setState] = useState<SnapshotState<T>>({ data: [], loading: true, error: null });
  // Bumped to re-subscribe while a just-deployed composite index is still building.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [key]);

  useEffect(() => {
    const q = makeQuery();
    if (!q) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    let retry: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeQuery(q, key, {
      next: (snap) =>
        setState({
          data: snap.docs.map((d) => ({
            id: d.id, ...d.data({ serverTimestamps: "estimate" }),
            ...(d.ref.parent.id === "conversations" ? { lastMessagePending: d.metadata.hasPendingWrites && d.data().lastMessageAt === null } : {}),
          }) as T),
          loading: false,
          error: null,
        }),
      error: (error) => {
        // "failed-precondition" = the query's index is missing or still building. While it
        // builds, wait quietly and try again (up to ~30 min) instead of failing for good.
        const building = error.code === "failed-precondition" && /currently building/i.test(error.message);
        if (building && attempt < 60) {
          if (attempt === 0) console.warn(`[firestore] index for "${key}" is still building; retrying every 30 s.`);
          retry = setTimeout(() => setAttempt((n) => n + 1), 30_000);
          setState((s) => ({ ...s, loading: false }));
          return;
        }
        console.error(`[firestore] query "${key}" failed:`, error);
        setState({ data: [], loading: false, error });
      },
    });
    return () => {
      clearTimeout(retry);
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  return state;
}

export function useUsers() {
  return useSnapshot<AppUser>(() => query(collection(db(), "users"), orderBy("name")), "users");
}

export function useJobRoles() {
  return useSnapshot<JobRole>(() => query(collection(db(), "jobRoles"), orderBy("name")), "jobRoles");
}

/** Admin: every call that is still open (waiting or acknowledged). */
export function useOpenCalls() {
  return useSnapshot<Call>(
    () => query(collection(db(), "calls"), where("status", "in", ["waiting", "acknowledged"])),
    "openCalls",
  );
}

/** Employee: their own calls that still need a response. */
export function useMyWaitingCalls(uid: string | null) {
  return useSnapshot<Call>(
    () =>
      uid ? query(collection(db(), "calls"), where("employeeId", "==", uid), where("status", "==", "waiting")) : null,
    `myCalls:${uid}`,
  );
}

export interface TaskFilters { assignedTo?: string; status?: string; projectId?: string; from?: string; to?: string }
export function useAllTasks(enabled = true, filters: TaskFilters = {}, max?: number) {
  const { assignedTo, status, projectId, from, to } = filters;
  return useSnapshot<Task>(
    () => {
      if (!enabled) return null;
      const constraints: QueryConstraint[] = [];
      if (assignedTo) constraints.push(where("assignedTo", "==", assignedTo));
      if (status) constraints.push(where("status", "==", status));
      if (projectId) constraints.push(where("projectId", "==", projectId));
      if (from) constraints.push(where("dueDate", ">=", from));
      if (to) constraints.push(where("dueDate", "<=", to));
      if (from || to) constraints.push(orderBy("dueDate"));
      constraints.push(orderBy("createdAt", "desc"));
      if (max) constraints.push(limit(max));
      return query(collection(db(), "tasks"), ...constraints);
    },
    `tasks:${enabled}:${assignedTo ?? ""}:${status ?? ""}:${projectId ?? ""}:${from ?? ""}:${to ?? ""}:${max ?? "all"}`,
  );
}

export function useMyTasks(uid: string) {
  return useSnapshot<Task>(
    () => query(collection(db(), "tasks"), where("assignedTo", "==", uid)),
    `myTasks:${uid}`,
  );
}

/** Activity needs recent assignments/completions, not the complete task archive. */
export function useRecentTasks(enabled: boolean, field: "createdAt" | "completedAt", since: Date, assignedTo?: string) {
  return useSnapshot<Task>(() => enabled ? query(collection(db(), "tasks"),
    ...(assignedTo ? [where("assignedTo", "==", assignedTo)] : []),
    where(field, ">=", Timestamp.fromDate(since)), orderBy(field, "desc")) : null,
    `recentTasks:${enabled}:${field}:${since.getTime()}:${assignedTo ?? "all"}`);
}

/** Admin: daily updates on or after `since` (YYYY-MM-DD), newest first. */
export function useDailyUpdatesSince(since: string) {
  return useSnapshot<DailyUpdate>(
    () => query(collection(db(), "dailyUpdates"), where("date", ">=", since), orderBy("date", "desc")),
    `updates:${since}`,
  );
}

export function useMyDailyUpdates(uid: string) {
  return useSnapshot<DailyUpdate>(
    () => query(collection(db(), "dailyUpdates"), where("employeeId", "==", uid)),
    `myUpdates:${uid}`,
  );
}

/** Real-time single document. */
export function useDoc<T>(path: string | null) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; exists: boolean }>({
    data: null,
    loading: true,
    exists: false,
  });
  useEffect(() => {
    if (!path) {
      setState({ data: null, loading: false, exists: false });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    return onSnapshot(
      doc(db(), path),
      (snap) =>
        setState({
          data: snap.exists() ? ({ id: snap.id, ...snap.data({ serverTimestamps: "estimate" }),
            ...(snap.ref.parent.id === "conversations" ? { lastMessagePending: snap.metadata.hasPendingWrites && snap.data()?.lastMessageAt === null } : {}),
          } as T) : null,
          loading: false,
          exists: snap.exists(),
        }),
      (err) => {
        console.error(`[firestore] doc "${path}" failed:`, err);
        setState({ data: null, loading: false, exists: false });
      },
    );
  }, [path]);
  return state;
}

/** Admins + employees (readable by every team member, never by clients). */
export function useStaff(enabled = true) {
  const s = useSnapshot<AppUser>(
    () => (enabled ? query(collection(db(), "users"), where("role", "in", ["admin", "employee"])) : null),
    `staff:${enabled}`,
  );
  const data = useMemo(() => [...s.data].sort((a, b) => a.name.localeCompare(b.name)), [s.data]);
  return { ...s, data };
}

export function useClients(enabled = true) {
  return useSnapshot<Client>(
    () => (enabled ? query(collection(db(), "clients"), orderBy("name")) : null),
    `clients:${enabled}`,
  );
}

/** Employee: client projects they work on or may chat with. */
export function useMyClients(uid: string | null) {
  const a = useSnapshot<Client>(
    () => (uid ? query(collection(db(), "clients"), where("assignees", "array-contains", uid)) : null),
    `clientsAssigned:${uid}`,
  );
  const b = useSnapshot<Client>(
    () => (uid ? query(collection(db(), "clients"), where("chatMembers", "array-contains", uid)) : null),
    `clientsChat:${uid}`,
  );
  const map = new Map<string, Client>();
  [...a.data, ...b.data].forEach((c) => map.set(c.id, c));
  return {
    data: [...map.values()].filter((c) => c.status !== "removed").sort((x, y) => x.name.localeCompare(y.name)),
    loading: a.loading || b.loading,
  };
}

export function useMyConversations(uid: string) {
  return useSnapshot<Conversation>(
    () => query(collection(db(), "conversations"), where("members", "array-contains", uid)),
    `convos:${uid}`,
  );
}

export function useClientConversations(enabled: boolean) {
  return useSnapshot<Conversation>(
    () => (enabled ? query(collection(db(), "conversations"), where("type", "==", "client")) : null),
    `clientConvos:${enabled}`,
  );
}

/* ---------------- analytics (monthly range queries) ---------------- */

/** One person's activity docs for a date range (YYYY-MM-DD, inclusive). */
export function useActivityRange(uid: string | null, first: string, last: string) {
  return useSnapshot<Activity>(
    () =>
      uid
        ? query(collection(db(), "activity"), where("uid", "==", uid), where("date", ">=", first), where("date", "<=", last))
        : null,
    `activity:${uid}:${first}:${last}`,
  );
}

/** Calls to (employeeId) or by (calledBy) someone, within [startAt, endAt). */
export function useCallsRange(field: "employeeId" | "calledBy", uid: string | null, startAt: Date, endAt: Date) {
  return useSnapshot<Call>(
    () =>
      uid
        ? query(
            collection(db(), "calls"),
            where(field, "==", uid),
            where("calledAt", ">=", Timestamp.fromDate(startAt)),
            where("calledAt", "<", Timestamp.fromDate(endAt)),
          )
        : null,
    `calls:${field}:${uid}:${startAt.getTime()}`,
  );
}

/** Admin: every daily update in a date range. */
export function useDailyUpdatesRange(enabled: boolean, first: string, last: string) {
  return useSnapshot<DailyUpdate>(
    () =>
      enabled ? query(collection(db(), "dailyUpdates"), where("date", ">=", first), where("date", "<=", last)) : null,
    `updatesRange:${enabled}:${first}:${last}`,
  );
}

/** Someone's daily updates (an admin may read anyone's). */
export function useDailyUpdatesOf(uid: string | null) {
  return useSnapshot<DailyUpdate>(
    () => (uid ? query(collection(db(), "dailyUpdates"), where("employeeId", "==", uid)) : null),
    `myUpdates:${uid}`,
  );
}

export function useTasksOf(uid: string | null) {
  return useSnapshot<Task>(
    () => (uid ? query(collection(db(), "tasks"), where("assignedTo", "==", uid)) : null),
    `myTasks:${uid}`,
  );
}

/** Messages in one room within [startAt, endAt). */
export function useRoomMessagesRange(conversationId: string | null, startAt: Date, endAt: Date) {
  return useSnapshot<Message>(
    () =>
      conversationId
        ? query(
            collection(db(), "conversations", conversationId, "messages"),
            where("createdAt", ">=", Timestamp.fromDate(startAt)),
            where("createdAt", "<", Timestamp.fromDate(endAt)),
          )
        : null,
    `roomRange:${conversationId}:${startAt.getTime()}`,
  );
}

/* ---------------- chat thread ---------------- */

export type LiveMessage = Message & { pending: boolean };

interface MessagesState {
  key: string;
  data: LiveMessage[];
  loading: boolean;
  hasMore: boolean;
  hidden: number;
}

/**
 * The newest `max` VISIBLE messages of a conversation, oldest first, with `pending` = the
 * write hasn't reached the server yet.
 * - "Clear chat": only messages after `clearedAfter` are queried (a Firestore where clause),
 *   so cleared history is never downloaded.
 * - "Delete for me": messages with my uid in `hiddenFor` are filtered out here, and the query
 *   limit grows by the number hidden so a page still holds `max` visible messages.
 * Keeps the current list while a bigger page loads.
 */
export function useMessages(conversationId: string, max: number, me: string, clearedAfter: Timestamp | null) {
  const clearedMs = clearedAfter ? clearedAfter.toMillis() : 0;
  const base = `${conversationId}:${clearedMs}`;
  const [extra, setExtra] = useState(0);
  const [state, setState] = useState<MessagesState>({ key: base, data: [], loading: true, hasMore: false, hidden: 0 });

  useEffect(() => setExtra(0), [base]);

  useEffect(() => {
    const lim = max + extra;
    setState((s) => (s.key === base ? { ...s, loading: true } : { key: base, data: [], loading: true, hasMore: false, hidden: 0 }));
    const col = collection(db(), "conversations", conversationId, "messages");
    const q = clearedMs
      ? query(col, where("createdAt", ">", Timestamp.fromMillis(clearedMs)), orderBy("createdAt", "desc"), limit(lim))
      : query(col, orderBy("createdAt", "desc"), limit(lim));
    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        const all = snap.docs.map(
          (d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }), pending: d.metadata.hasPendingWrites }) as LiveMessage,
        );
        const visible = all.filter((m) => !m.hiddenFor?.includes(me));
        const hidden = all.length - visible.length;
        setState({ key: base, data: visible.reverse(), loading: false, hasMore: snap.size >= lim, hidden });
        // Keep `max` visible messages per page: widen the window by what's hidden in it.
        // (Hidden counts only grow with the window, so this settles without oscillating.)
        if (hidden !== extra && (snap.size >= lim || hidden < extra)) setExtra(hidden);
      },
      (error) => {
        console.error(error);
        setState({ key: base, data: [], loading: false, hasMore: false, hidden: 0 });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, max, extra, me]);

  // Never show the previous conversation's (or the pre-clear) messages for a frame.
  return state.key === base ? state : { key: base, data: [], loading: true, hasMore: false, hidden: 0 };
}


/** Newest messages with photos/documents in a room (for "Shared media"), after my clear time. */
export function useSharedMedia(conversationId: string, me: string, clearedAfter: Timestamp | null, enabled = true) {
  const cleared = clearedAfter ? clearedAfter.toMillis() : 0;
  const s = useSnapshot<Message>(
    () => {
      if (!enabled) return null;
      const col = collection(db(), "conversations", conversationId, "messages");
      return cleared
        ? query(col, where("hasAttachments", "==", true), where("createdAt", ">", Timestamp.fromMillis(cleared)), orderBy("createdAt", "desc"), limit(60))
        : query(col, where("hasAttachments", "==", true), orderBy("createdAt", "desc"), limit(60));
    },
    `media:${conversationId}:${cleared}:${enabled}`,
  );
  return { ...s, data: s.data.filter((m) => !m.hiddenFor?.includes(me) && !m.deleted) };
}

/* ---------------- update requests ("Ask for update") ---------------- */

/** Admin: every request made since `since` (the cabin board uses today's). */
export function useUpdateRequestsSince(enabled: boolean, since: Date) {
  return useSnapshot<UpdateRequest>(
    () =>
      enabled
        ? query(collection(db(), "updateRequests"), where("requestedAt", ">=", Timestamp.fromDate(since)), orderBy("requestedAt", "desc"))
        : null,
    `updateReqs:${enabled}:${since.getTime()}`,
  );
}

/** Employee: requests still waiting for their reply. */
export function useMyWaitingUpdateRequests(uid: string | null) {
  return useSnapshot<UpdateRequest>(
    () => (uid ? query(collection(db(), "updateRequests"), where("employeeId", "==", uid), where("status", "==", "waiting")) : null),
    `myUpdateReqs:${uid}`,
  );
}
