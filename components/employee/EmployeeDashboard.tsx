"use client";

import { doc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import { VirtualList } from "@/components/ui/VirtualList";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { updateTaskStatus } from "@/lib/admin/tasks";
import { useProjectSummaries } from "@/lib/firebase/project-hooks";
import { useSession } from "@/components/auth/SessionProvider";
import { useCreateIntent } from "@/components/layout/nav";
import { Empty, PageHeader } from "@/components/ui/bits";
import { IconBriefcase, IconUpdate } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";
import { PriorityTag } from "@/components/ui/tags";
import { db } from "@/lib/firebase/client";
import { useMyClients, useMyDailyUpdates, useMyTasks } from "@/lib/firebase/hooks";
import { STATUS_LABEL, formatDay, localDate } from "@/lib/utils";
import type { Task, TaskStatus } from "@/types";

const OUTLINE = "What I did today:\n\n\nBlockers:\n\n\nPlan for tomorrow:\n";

/** Moves a task along pending → in progress → done (sets/clears completedAt). */
export async function setTaskStatus(t: Task, status: TaskStatus) {
  if (t.status === status) return;
  const result = await updateTaskStatus(t.id, status);
  if (!result.ok) throw new Error(result.error);

}

/* ---------------- Client projects ---------------- */

export function ClientProjects() {
  const { uid } = useSession();
  const { data: clients, loading } = useMyClients(uid);
  if (loading || clients.length === 0) return null;
  return (
    <section aria-labelledby="clients-h" className="card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-strong">
          <IconBriefcase size={18} />
        </span>
        <h2 id="clients-h" className="card-title flex-1">
          Client projects
        </h2>
        <span className="meta">{clients.length}</span>
      </div>
      <ul className="space-y-2">
        {clients.map((c) => {
          const working = c.assignees.includes(uid);
          const canChat = c.chatMembers.includes(uid);
          return (
            <li key={c.id} className="rounded-[10px] border border-line p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold">{c.projectName}</p>
                  <p className="meta truncate">
                    {c.name}
                    {c.company ? ` · ${c.company}` : ""}
                  </p>
                </div>
                {canChat && (
                  <Link href={`/dashboard/chat?c=client_${c.id}`} className="btn btn-sm shrink-0">
                    Open chat
                  </Link>
                )}
              </div>
              <div className="mt-2 flex gap-1.5">
                {working && <span className="tag tag-accent">Working on it</span>}
                {canChat && !working && <span className="tag">Chat access</span>}
              </div>
              {c.brief && <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-[13.5px] text-muted">{c.brief}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------------- Notifications ---------------- */

/** Enrollment and daily reminder are shared by every role in AppShell. */
export function NotificationPrompt() { return null; }

/* ---------------- Tasks (full page) ---------------- */

const FLOW: TaskStatus[] = ["pending", "in_progress", "done"];

export function MyTasksPage() {
  const { uid } = useSession();
  const toast = useToast();
  const { data: serverTasks, loading } = useMyTasks(uid);
  const [optimistic, setOptimistic] = useState<Record<string, TaskStatus>>({});
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const pendingRef = useRef(new Set<string>());
  const tasks = useMemo(() => serverTasks.map(task => optimistic[task.id] ? { ...task, status: optimistic[task.id] } : task), [serverTasks, optimistic]);
  useEffect(() => {
    setOptimistic(current => {
      const settled = Object.keys(current).filter(id => serverTasks.some(task => task.id === id && task.status === current[id]));
      if (!settled.length) return current;
      const next = { ...current };
      settled.forEach(id => delete next[id]);
      return next;
    });
  }, [serverTasks]);
  const [showDone, setShowDone] = useState(false);
  const today = localDate();

  const { open, done } = useMemo(() => {
    const byDue = (a: Task, b: Task) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
    return {
      open: tasks.filter((t) => t.status !== "done").sort(byDue),
      done: tasks.filter((t) => t.status === "done").sort((a, b) => b.dueDate.localeCompare(a.dueDate)),
    };
  }, [tasks]);

  const setStatus = async (t: Task, status: TaskStatus) => {
    if (pendingRef.current.has(t.id) || t.status === status) return;
    pendingRef.current.add(t.id);
    setPending(new Set(pendingRef.current));
    setOptimistic(current => ({ ...current, [t.id]: status }));
    try {
      await setTaskStatus(t, status);
      if (status === "done" && t.status !== "done") toast("Nice — marked as done");
    } catch {
      setOptimistic(current => { const next = { ...current }; delete next[t.id]; return next; });
      toast("Couldn’t update the task. Your previous status was restored.", "error");
    } finally {
      pendingRef.current.delete(t.id);
      setPending(new Set(pendingRef.current));
    }
  };

  const visible = showDone ? [...open, ...done] : open;

  return (
    <>
      <PageHeader title="My tasks" description={`${open.length} open · ${done.length} done`} />
      <div className="list" role="list">
        {loading && <Empty>Loading…</Empty>}
        {!loading && visible.length === 0 && <Empty>Nothing assigned right now.</Empty>}
        <VirtualList items={visible} itemKey={t => t.id}>{(t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="list-row py-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <Link
                    href={`/dashboard?task=${t.id}`}
                    className={`text-[15px] font-medium hover:text-brand-strong ${t.status === "done" ? "text-muted line-through decoration-line" : ""}`}
                  >
                    {t.title}
                  </Link>
                  <p className="meta mt-0.5">
                    {t.dueDate && (
                      <span className={t.dueDate < today && t.status !== "done" ? "text-danger" : ""}>Due {formatDay(t.dueDate)}</span>
                    )}
                  </p>
                </div>
                <PriorityTag p={t.priority} />
              </div>
              {t.description && <p className="mt-2 whitespace-pre-wrap text-[14px] text-muted">{t.description}</p>}
              <StatusSwitch value={t.status} disabled={pending.has(t.id)} onChange={(s) => void setStatus(t, s)} />
            </motion.div>
          )}</VirtualList>
      </div>
      {done.length > 0 && (
        <button className="btn btn-ghost btn-sm mt-3 -ml-2.5 text-muted" onClick={() => setShowDone((v) => !v)}>
          {showDone ? "Hide completed" : `Show completed (${done.length})`}
        </button>
      )}
    </>
  );
}

export function StatusSwitch({ value, onChange, disabled }: { value: TaskStatus; onChange: (s: TaskStatus) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Status" className="mt-3 inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {FLOW.map((s) => (
        <button
          key={s}
          role="radio"
          aria-checked={value === s}
          disabled={disabled}
          onClick={() => onChange(s)}
          className={`h-8 cursor-pointer rounded-md px-3 text-[12.5px] font-medium transition-colors duration-200 max-md:h-10 ${
            value === s ? "bg-surface text-brand-strong shadow-soft-sm" : "text-muted hover:text-fg"
          }`}
        >
          {STATUS_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Daily update ---------------- */

export function TodayUpdate({ today }: { today: string }) {
  const { uid } = useSession();
  const toast = useToast();
  const { data: updates, loading } = useMyDailyUpdates(uid);
  const existing = updates.find((u) => u.date === today) ?? null;
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);
  const { data: projects } = useProjectSummaries();
  const [projectId, setProjectId] = useState("");
  const [saving, setSaving] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useCreateIntent("update", () => {
    document.getElementById("update")?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => area.current?.focus({ preventScroll: true }), 250);
  });

  // Load the saved text (and reset when the day rolls over at midnight).
  useEffect(() => {
    if (!dirty) { setText(existing?.content ?? ""); setProjectId(existing?.projectId ?? ""); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.content, today]);
  useEffect(() => setDirty(false), [today]);

  const past = useMemo(
    () => updates.filter((u) => u.date < today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7),
    [updates, today],
  );

  const save = async () => {
    const content = text.trim();
    if (!content) return;
    setSaving(true);
    try {
      const ref = doc(db(), "dailyUpdates", `${uid}_${today}`);
      if (existing) {
        await updateDoc(ref, { content, projectId, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ref, { employeeId: uid, date: today, content, projectId, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      setDirty(false);
      toast(existing ? "Update saved" : "Update submitted");
    } catch {
      toast("Couldn’t save your update", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="update" aria-labelledby="update-h" className="card scroll-mt-6 p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning-50 text-[#8a5d00] dark:text-warning">
          <IconUpdate size={18} />
        </span>
        <h2 id="update-h" className="card-title flex-1">
          Today’s update
        </h2>
        <span className={existing && !dirty ? "pill pill-now" : dirty ? "pill pill-due" : "pill pill-soon"}>
          {existing ? (dirty ? "Unsaved" : "Submitted") : "Not submitted"}
        </span>
      </div>
      <select aria-label="Update project" className="input mb-3" value={projectId} onChange={(e) => { setProjectId(e.target.value); setDirty(true); }}><option value="">No project</option>{projects.filter((p) => p.accessIds.includes(uid) && !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <textarea
        ref={area}
        className="input min-h-[180px] resize-y"
        placeholder={"What I did today\nBlockers\nPlan for tomorrow"}
        value={text}
        disabled={loading}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
        }}
        maxLength={5000}
        aria-labelledby="update-h"
      />
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="meta">You can edit this until midnight.</p>
        <div className="flex gap-2">
          {!text && (
            <button
              className="btn btn-sm"
              onClick={() => {
                setText(OUTLINE);
                setDirty(true);
              }}
            >
              Use outline
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={save} disabled={saving || !text.trim() || !dirty}>
            {saving ? "Saving…" : existing ? "Save" : "Submit"}
          </button>
        </div>
      </div>

      {past.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <button className="btn btn-ghost btn-sm -ml-2.5 text-muted" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast}>
            {showPast ? "Hide earlier updates" : `Earlier updates (${past.length})`}
          </button>
          {showPast && (
            <ul className="mt-2 space-y-3">
              {past.map((u) => (
                <li key={u.id} className="rounded-lg bg-surface-2 px-3 py-2.5">
                  <p className="meta mb-1">{formatDay(u.date)}</p>
                  <p className="line-clamp-4 whitespace-pre-wrap text-[14px]">{u.content}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
