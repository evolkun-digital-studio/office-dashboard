"use client";

import { addDoc, collection, doc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { AnimatePresence, LayoutGroup, m as motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar } from "@/components/chat/People";
import { ConfirmDialog } from "@/components/ui/Modal";
import { Empty, useNow } from "@/components/ui/bits";
import { IconDoor } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";
import { pushToEmployees } from "@/lib/admin/push";
import { db } from "@/lib/firebase/client";
import { useAllTasks, useDailyUpdatesSince, useOpenCalls, useUpdateRequestsSince, useUsers } from "@/lib/firebase/hooks";
import { isOnline, localDate, timeAgo, tsMillis } from "@/lib/utils";
import type { AppUser, Call, UpdateRequest } from "@/types";

const EASE = [0.25, 0.1, 0.25, 1] as const;
type Mode = "cabin" | "update";
const MODE_KEY = "cabinMode";

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

/** "Call to cabin" / "Ask for update" team list. The admin home shows it as a card. */
export function CabinBoard() {
  const { uid } = useSession();
  const toast = useToast();
  const now = useNow(20_000);
  const today = localDate();
  const [since] = useState(startOfToday);
  const { data: users, loading } = useUsers();
  const { data: calls } = useOpenCalls();
  const { data: todaysUpdates } = useDailyUpdatesSince(today);
  const { data: tasks } = useAllTasks();
  const { data: requests } = useUpdateRequestsSince(true, since);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>("cabin");
  const [askAll, setAskAll] = useState(false);
  const [replyFor, setReplyFor] = useState<string | null>(null);

  useEffect(() => {
    const m = localStorage.getItem(MODE_KEY);
    if (m === "cabin" || m === "update") setMode(m);
  }, []);
  const switchMode = (m: Mode) => {
    setMode(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
  };

  const employees = useMemo(() => users.filter((u) => u.role === "employee" && u.status === "active"), [users]);

  // Latest open call per employee. Pending server timestamps count as "now".
  const callByEmployee = useMemo(() => {
    const m = new Map<string, Call>();
    for (const c of calls) {
      const prev = m.get(c.employeeId);
      if (!prev || callTime(c) > callTime(prev)) m.set(c.employeeId, c);
    }
    return m;
  }, [calls]);

  // Today's live request per employee: waiting, or answered and not yet cleared.
  const reqByEmployee = useMemo(() => {
    const m = new Map<string, UpdateRequest>();
    for (const r of requests) {
      if (r.status === "cancelled" || r.dismissedAt) continue;
      const prev = m.get(r.employeeId);
      if (!prev || reqTime(r) > reqTime(prev)) m.set(r.employeeId, r);
    }
    return m;
  }, [requests]);

  const rows = useMemo(() => {
    const t = (u: AppUser) =>
      mode === "cabin"
        ? callByEmployee.get(u.id) && callTime(callByEmployee.get(u.id)!)
        : reqByEmployee.get(u.id) && reqTime(reqByEmployee.get(u.id)!);
    return [...employees].sort((a, b) => {
      const ta = t(a) || 0;
      const tb = t(b) || 0;
      if (ta && tb) return tb - ta; // most recent on top
      if (ta) return -1;
      if (tb) return 1;
      const oa = isOnline(a, now) ? 0 : 1;
      const ob = isOnline(b, now) ? 0 : 1;
      return oa - ob || a.name.localeCompare(b.name);
    });
  }, [employees, callByEmployee, reqByEmployee, now, mode]);

  const withBusy = async (id: string, fn: () => Promise<unknown>) => {
    if (busy.has(id)) return;
    setBusy((s) => new Set(s).add(id));
    try {
      await fn();
    } catch (err) {
      console.error(err);
      toast("That didn’t go through. Try again.", "error");
    } finally {
      setBusy((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };

  /* ----- cabin calls ----- */

  const call = (u: AppUser) =>
    withBusy(u.id, async () => {
      const call = await addDoc(collection(db(), "calls"), {
        employeeId: u.id,
        calledBy: uid,
        calledAt: serverTimestamp(),
        status: "waiting",
        acknowledgedAt: null,
      });
      void pushToEmployees([u.id], "cabin", { [u.id]: call.id });
    });

  const cancelCall = (u: AppUser, c: Call) => withBusy(u.id, () => updateDoc(doc(db(), "calls", c.id), { status: "cancelled" }));

  /* ----- update requests ----- */

  const newRequest = (employeeId: string) => ({
    employeeId,
    requestedBy: uid,
    requestedAt: serverTimestamp(),
    status: "waiting",
    response: "",
    answeredAt: null,
    source: "manual",
  });

  const ask = (u: AppUser) =>
    withBusy(u.id, async () => {
      const request = await addDoc(collection(db(), "updateRequests"), newRequest(u.id));
      void pushToEmployees([u.id], "update", { [u.id]: request.id });
    });

  const cancelRequest = (u: AppUser, r: UpdateRequest) =>
    withBusy(u.id, () => updateDoc(doc(db(), "updateRequests", r.id), { status: "cancelled" }));

  const dismiss = (u: AppUser, r: UpdateRequest) =>
    withBusy(u.id, () => updateDoc(doc(db(), "updateRequests", r.id), { dismissedAt: serverTimestamp() }));

  const askable = employees.filter((u) => isOnline(u, now) && reqByEmployee.get(u.id)?.status !== "waiting");
  const askEveryone = async () => {
    setAskAll(false);
    if (!askable.length) return;
    try {
      const batch = writeBatch(db());
      const eventIds: Record<string, string> = {};
      askable.forEach((u) => {
        const ref = doc(collection(db(), "updateRequests"));
        eventIds[u.id] = ref.id;
        batch.set(ref, newRequest(u.id));
      });
      await batch.commit();
      void pushToEmployees(askable.map((u) => u.id), "update", eventIds);
      toast(`Asked ${askable.length} ${askable.length === 1 ? "person" : "people"} for an update`);
    } catch (err) {
      console.error(err);
      toast("Couldn’t send the requests", "error");
    }
  };

  const onlineCount = employees.filter((u) => isOnline(u, now)).length;
  const submitted = new Set(todaysUpdates.filter((d) => d.date === today).map((d) => d.employeeId));
  const updatesToday = employees.filter((u) => submitted.has(u.id)).length;
  const openTasks = tasks.filter((t) => t.status !== "done").length;
  const waiting = calls.filter((c) => c.status === "waiting").length;
  const waitingReqs = [...reqByEmployee.values()].filter((r) => r.status === "waiting").length;
  const replyReq = replyFor ? reqByEmployee.get(replyFor) ?? requests.find((r) => r.id === replyFor) : undefined;
  const replyPerson = replyReq ? users.find((u) => u.id === replyReq.employeeId) : undefined;

  return (
    <>
      <section aria-labelledby="cabin-h" className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 border-b border-line px-4 py-3.5 sm:px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-strong">
            <IconDoor size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={mode} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
                <h2 id="cabin-h" className="card-title">{mode === "cabin" ? "Call to cabin" : "Ask for update"}</h2>
                <p className="meta truncate">
                  {mode === "cabin"
                    ? "Tap a name to call someone in. Tap again to cancel."
                    : "Tap a name to ask what they’re working on. Tap a reply to read it."}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>
          <div role="tablist" aria-label="What tapping a name does" className="relative inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
            {(["cabin", "update"] as const).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={`relative h-8 cursor-pointer rounded-md px-3 text-[13px] font-medium transition-colors duration-200 max-md:h-10 ${
                  mode === m ? "text-brand-strong" : "text-muted hover:text-fg"
                }`}
              >
                {mode === m && (
                  <motion.span layoutId="mode-pill" className="absolute inset-0 rounded-md bg-surface shadow-soft-sm" transition={{ duration: 0.25, ease: EASE }} />
                )}
                <span className="relative">{m === "cabin" ? "Call to cabin" : "Ask for update"}</span>
              </button>
            ))}
          </div>
          {mode === "update" && (
            <button className="btn btn-sm" onClick={() => setAskAll(true)} disabled={!askable.length}>
              Ask everyone
            </button>
          )}
        </div>

        <div aria-label="Today’s summary" className="grid grid-cols-2 border-b border-line sm:grid-cols-4">
          <Stat label="Online now" value={`${onlineCount}`} sub={`of ${employees.length}`} />
          <Stat label="Updates today" value={`${updatesToday}`} sub={`of ${employees.length}`} href="/admin/updates" />
          <Stat label="Open tasks" value={`${openTasks}`} href="/admin/tasks" />
          {mode === "cabin" ? (
            <Stat label="Waiting calls" value={`${waiting}`} accent={waiting > 0} />
          ) : (
            <Stat label="Awaiting replies" value={`${waitingReqs}`} accent={waitingReqs > 0} href="/admin/updates?tab=hourly" />
          )}
        </div>

      <LayoutGroup>
        <ul>
          {loading && <Empty>Loading…</Empty>}
          {!loading && employees.length === 0 && (
            <Empty>
              No team members yet.{" "}
              <Link href="/admin/team" className="text-fg underline decoration-line underline-offset-4">
                Add someone
              </Link>
              .
            </Empty>
          )}
          <AnimatePresence initial={false}>
            {rows.map((u) => {
              const on = isOnline(u, now);
              const c = callByEmployee.get(u.id);
              const r = reqByEmployee.get(u.id);
              const active = mode === "cabin" ? !!c : !!r;
              const onTap = () => {
                if (mode === "cabin") return c ? cancelCall(u, c) : call(u);
                if (!r) return ask(u);
                if (r.status === "waiting") return cancelRequest(u, r);
                setReplyFor(r.id);
              };
              const onX = () => {
                if (mode === "cabin" && c) cancelCall(u, c);
                else if (r?.status === "waiting") cancelRequest(u, r);
                else if (r) dismiss(u, r);
              };
              const label =
                mode === "cabin"
                  ? c
                    ? `Cancel call for ${u.name}`
                    : `Call ${u.name} to the cabin`
                  : !r
                    ? `Ask ${u.name} for an update`
                    : r.status === "waiting"
                      ? `Cancel update request for ${u.name}`
                      : `Read ${u.name}’s update`;
              return (
                <motion.li
                  key={u.id}
                  layout="position"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ layout: { duration: 0.3, ease: EASE }, opacity: { duration: 0.2 } }}
                  className={`relative border-b border-line transition-colors duration-300 ease-out last:border-b-0 ${active ? "bg-brand-50" : ""}`}
                >
                  <button
                    onClick={onTap}
                    disabled={busy.has(u.id)}
                    aria-pressed={active}
                    aria-label={label}
                    className={`flex min-h-[64px] w-full cursor-pointer items-center gap-3.5 py-3 pl-4 pr-12 text-left transition-colors duration-200 sm:pl-5 ${
                      active ? "" : "hover:bg-hover"
                    }`}
                  >
                    <PersonAvatar person={u} size={34} online={on} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[15px] font-semibold ${active ? "text-brand-strong" : ""}`}>{u.name}</span>
                      <span className={`block truncate text-[13px] ${active ? "text-brand-strong/80" : "text-muted"}`}>
                        {mode === "update" && r?.status === "answered" ? (
                          <span className="text-fg/80">“{firstLine(r.response)}”</span>
                        ) : (
                          <>
                            {u.jobRole}
                            <span className="sm:hidden">{!active && !on ? " · offline" : ""}</span>
                          </>
                        )}
                      </span>
                    </span>

                    {mode === "cabin" && c ? (
                      <span className="flex shrink-0 flex-col items-end gap-1 text-right sm:flex-row sm:items-center sm:gap-3">
                        <span className="text-[13px] text-brand-strong/85">Called · {timeAgo(c.calledAt, now)}</span>
                        <CallStatus call={c} />
                      </span>
                    ) : mode === "update" && r ? (
                      <span className="flex shrink-0 flex-col items-end gap-1 text-right sm:flex-row sm:items-center sm:gap-3">
                        <span className="text-[13px] text-brand-strong/85">
                          {r.status === "answered" ? `Replied · ${timeAgo(r.answeredAt, now)}` : `Update requested · ${timeAgo(r.requestedAt, now)}`}
                        </span>
                        <RequestStatus req={r} />
                      </span>
                    ) : (
                      <span className="meta hidden shrink-0 sm:block">
                        {on ? "Online" : u.lastSeen ? `Seen ${timeAgo(u.lastSeen, now)}` : "Offline"}
                      </span>
                    )}
                  </button>

                  <AnimatePresence>
                    {active && (
                      <motion.button
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        onClick={onX}
                        aria-label={mode === "update" && r?.status === "answered" ? `Clear ${u.name}’s reply` : label}
                        className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[18px] leading-none text-brand-strong transition-colors hover:bg-brand-100 max-md:h-11 max-md:w-11"
                      >
                        ×
                      </motion.button>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      </LayoutGroup>
      </section>

      <ConfirmDialog
        open={askAll}
        title="Ask everyone for an update?"
        message={`This sends an update request to ${askable.length} online ${askable.length === 1 ? "person" : "people"} who don’t already have one waiting.`}
        confirmLabel={`Ask ${askable.length}`}
        onConfirm={() => void askEveryone()}
        onClose={() => setAskAll(false)}
      />

      <ReplyPanel
        req={replyReq ?? null}
        person={replyPerson}
        now={now}
        onClose={() => setReplyFor(null)}
        onAskAgain={() => {
          if (!replyPerson) return;
          setReplyFor(null);
          void ask(replyPerson);
        }}
        onDone={() => {
          if (replyPerson && replyReq) void dismiss(replyPerson, replyReq);
          setReplyFor(null);
        }}
      />
    </>
  );
}

function firstLine(s: string) {
  return (s.split("\n").find((l) => l.trim()) ?? "").trim();
}

function callTime(c: Call) {
  return c.calledAt ? tsMillis(c.calledAt) : Number.MAX_SAFE_INTEGER;
}

function reqTime(r: UpdateRequest) {
  return r.requestedAt ? tsMillis(r.requestedAt) : Number.MAX_SAFE_INTEGER;
}

function CallStatus({ call }: { call: Call }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={call.status}
        initial={{ opacity: 0, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3 }}
        transition={{ duration: 0.2 }}
        className={`pill gap-1.5 ${call.status === "acknowledged" ? "pill-now" : "pill-due"}`}
      >
        {call.status === "acknowledged" ? (
          "Acknowledged"
        ) : (
          <>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-warning" />
            Waiting
          </>
        )}
      </motion.span>
    </AnimatePresence>
  );
}

function RequestStatus({ req }: { req: UpdateRequest }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={req.status}
        initial={{ opacity: 0, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3 }}
        transition={{ duration: 0.2 }}
        className={`pill gap-1.5 ${req.status === "answered" ? "pill-now" : "pill-due"}`}
      >
        {req.status === "answered" ? (
          "Replied"
        ) : (
          <>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-warning" />
            Waiting
          </>
        )}
      </motion.span>
    </AnimatePresence>
  );
}

/** The full reply, in a side panel (bottom sheet on phones). */
function ReplyPanel({
  req,
  person,
  now,
  onClose,
  onAskAgain,
  onDone,
}: {
  req: UpdateRequest | null;
  person?: AppUser;
  now: number;
  onClose: () => void;
  onAskAgain: () => void;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [req, onClose]);

  const asked = tsMillis(req?.requestedAt);
  const answered = tsMillis(req?.answeredAt);
  const took = asked && answered ? Math.max(0, Math.round((answered - asked) / 60000)) : null;

  return (
    <AnimatePresence>
      {req && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-end bg-black/20 sm:items-stretch dark:bg-black/50"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.aside
            role="dialog"
            aria-label="Update reply"
            initial={{ x: 32, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="flex max-h-[85dvh] w-full flex-col rounded-t-xl border border-line bg-surface shadow-soft-lg sm:m-2 sm:max-h-none sm:max-w-md sm:rounded-xl"
          >
            <div className="flex min-h-[64px] items-center gap-3 border-b border-line px-5">
              {person && <PersonAvatar person={person} size={36} />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">{person?.name ?? "Update"}</p>
                <p className="meta truncate text-[12.5px]">
                  Asked {timeAgo(req.requestedAt, now)}
                  {req.source === "auto" ? " · hourly" : ""}
                  {took !== null ? ` · replied in ${took < 1 ? "under a minute" : `${took} min`}` : ""}
                </p>
              </div>
              <button className="btn btn-ghost btn-sm -mr-2" onClick={onClose} aria-label="Close">
                ×
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              {req.status === "answered" ? (
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{req.response}</p>
              ) : (
                <p className="meta">No reply yet.</p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-line px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button className="btn" onClick={onAskAgain}>
                Ask again
              </button>
              <button className="btn btn-primary" onClick={onDone}>
                Done
              </button>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Stat({
  label,
  value,
  sub,
  href,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  href?: string;
  accent?: boolean;
}) {
  const body = (
    <>
      <span className="block text-[12.5px] font-medium text-muted">{label}</span>
      <span className={`mt-1.5 block text-[22px] font-semibold leading-none ${accent ? "text-brand-strong" : ""}`}>
        {value}
        {sub && <span className="ml-1.5 text-[13px] text-muted">{sub}</span>}
      </span>
    </>
  );
  const cls = "block border-line px-4 py-3.5 sm:px-5 [&:not(:last-child)]:border-r max-sm:[&:nth-child(2)]:border-r-0 max-sm:[&:nth-child(-n+2)]:border-b";
  return href ? (
    <Link href={href} className={`${cls} transition-colors duration-200 hover:bg-hover`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
