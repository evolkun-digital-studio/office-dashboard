"use client";

import { VirtualList } from "@/components/ui/VirtualList";
import { saveTask, deleteTask } from "@/lib/admin/tasks";
import { useProjectSummaries } from "@/lib/firebase/project-hooks";
import { AnimatePresence, m as motion } from "framer-motion";
import { useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useCreateIntent } from "@/components/layout/nav";
import { PersonAvatar } from "@/components/chat/People";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Empty, Field, PageHeader } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { db } from "@/lib/firebase/client";
import { useAllTasks, useUsers } from "@/lib/firebase/hooks";
import { formatDay, localDate } from "@/lib/utils";
import { PriorityTag, StatusTag } from "@/components/ui/tags";
import type { AppUser, Task, TaskPriority, TaskStatus } from "@/types";

type DateFilter = "all" | "overdue" | "today" | "week" | "pick";

export function TasksView() {
  const { data: users } = useUsers();
  const { data: projects } = useProjectSummaries();
  const [projectFilter, setProjectFilter] = useState("");
  const [employee, setEmployee] = useState("all");
  const [status, setStatus] = useState<"all" | TaskStatus>("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [pickedDate, setPickedDate] = useState(localDate());
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  useCreateIntent("task", () => setEditing("new"));

  const [pageSize, setPageSize] = useState(100);
  const today = localDate();
  const { data: tasks, loading } = useAllTasks(true, {
    assignedTo: employee === "all" ? undefined : employee,
    status: status === "all" ? undefined : status,
    projectId: projectFilter || undefined,
    from: dateFilter === "today" ? today : dateFilter === "pick" ? pickedDate : dateFilter === "week" ? today : undefined,
    to: dateFilter === "today" ? today : dateFilter === "pick" ? pickedDate : dateFilter === "week" ? localDate(new Date(Date.now() + 6 * 86400000)) : dateFilter === "overdue" ? today : undefined,
  }, pageSize);

  const people = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const assignable = users.filter((u) => u.role === "employee" && u.status === "active");

  const filtered = useMemo(() => {
    const today = localDate();
    const weekEnd = localDate(new Date(Date.now() + 6 * 86_400_000));
    return tasks.filter((t) => {
      if (projectFilter && t.projectId !== projectFilter) return false;
      if (employee !== "all" && t.assignedTo !== employee) return false;
      if (status !== "all" && t.status !== status) return false;
      switch (dateFilter) {
        case "overdue":
          return t.status !== "done" && !!t.dueDate && t.dueDate < today;
        case "today":
          return t.dueDate === today;
        case "week":
          return !!t.dueDate && t.dueDate >= today && t.dueDate <= weekEnd;
        case "pick":
          return t.dueDate === pickedDate;
        default:
          return true;
      }
    });
  }, [tasks, employee, status, dateFilter, pickedDate, projectFilter]);

  const counts = useMemo(
    () => ({
      pending: tasks.filter((t) => t.status === "pending").length,
      in_progress: tasks.filter((t) => t.status === "in_progress").length,
      done: tasks.filter((t) => t.status === "done").length,
    }),
    [tasks],
  );

  return (
    <>
      <PageHeader
        label="Work"
        title="Tasks"
        description={`Showing ${counts.pending} pending · ${counts.in_progress} in progress · ${counts.done} done`}
        actions={
          <button className="btn btn-primary" onClick={() => setEditing("new")}>
            Assign task
          </button>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <select className="input h-9 sm:w-48" aria-label="Project filter" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select className="input h-9 sm:w-48" value={employee} onChange={(e) => setEmployee(e.target.value)}>
          <option value="all">All team members</option>
          {users
            .filter((u) => u.role === "employee")
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.status !== "active" ? ` (${u.status})` : ""}
              </option>
            ))}
        </select>
        <select
          className="input h-9 sm:w-40"
          value={status}
          onChange={(e) => setStatus(e.target.value as "all" | TaskStatus)}
        >
          <option value="all">Any status</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In progress</option>
          <option value="done">Done</option>
        </select>
        <select
          className="input h-9 sm:w-40"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value as DateFilter)}
        >
          <option value="all">Any due date</option>
          <option value="overdue">Overdue</option>
          <option value="today">Due today</option>
          <option value="week">Due in 7 days</option>
          <option value="pick">Due on…</option>
        </select>
        {dateFilter === "pick" && (
          <input
            type="date"
            className="input h-9 sm:w-44"
            value={pickedDate}
            onChange={(e) => setPickedDate(e.target.value)}
          />
        )}
      </div>

      <div className="list" role="list">
        {loading && <Empty>Loading…</Empty>}
        {!loading && filtered.length === 0 && (
          <Empty>{tasks.length ? "No tasks match these filters." : "No tasks yet."}</Empty>
        )}
        <VirtualList items={filtered} itemKey={t => t.id}>{(t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="list-row px-0"
            >
              <button
                onClick={() => setEditing(t)}
                className="grid w-full cursor-pointer grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-3.5 text-left transition-colors duration-200 hover:bg-hover px-4 sm:grid-cols-[1.6fr_1fr_auto_auto] sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <PersonAvatar person={people.get(t.assignedTo)} name="?" size={28} />
                  <div className="min-w-0">
                  <p className={`truncate text-[14.5px] ${t.status === "done" ? "text-muted line-through decoration-line" : ""}`}>
                    {t.title}
                  </p>
                  <p className="meta truncate">
                    {people.get(t.assignedTo)?.name ?? "Unknown"}
                    {t.dueDate && ` · Due ${formatDay(t.dueDate)}`}
                  </p>
                  </div>
                </div>
                <span className="hidden sm:block">
                  <PriorityTag p={t.priority} />
                </span>
                <span className="meta hidden sm:block">
                  {t.dueDate && t.dueDate < localDate() && t.status !== "done" ? (
                    <span className="text-danger">Overdue</span>
                  ) : null}
                </span>
                <span className="justify-self-end">
                  <StatusTag s={t.status} />
                </span>
              </button>
            </motion.div>
          )}</VirtualList>
      </div>

      {tasks.length >= pageSize && <button className="btn mt-4" disabled={loading} onClick={() => setPageSize(n => n + 100)}>{loading ? "Loading…" : "Load more tasks"}</button>}

      {editing && (
        <TaskModal
          task={editing === "new" ? null : editing}
          employees={assignable}
          people={people}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

export function TaskModal({
  task,
  employees,
  people,
  onClose,
  initial,
}: {
  task: Task | null;
  employees: AppUser[];
  people: Map<string, AppUser>;
  onClose: () => void;
  /** Prefill for a new task (e.g. from the home quick box). */
  initial?: { title?: string; assignedTo?: string; projectId?: string };
}) {
  const { data: projects } = useProjectSummaries();
  const [projectId, setProjectId] = useState(task?.projectId ?? initial?.projectId ?? "");
  const toast = useToast();
  const [title, setTitle] = useState(task?.title ?? initial?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "medium");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? localDate());
  const [assignedTo, setAssignedTo] = useState(task?.assignedTo ?? initial?.assignedTo ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "pending");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Keep the current assignee selectable even if they've since been banned/removed.
  const options = task && !employees.some((e) => e.id === task.assignedTo) && people.get(task.assignedTo)
    ? [people.get(task.assignedTo)!, ...employees]
    : employees;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await saveTask(task?.id ?? null, { title: title.trim(), description: description.trim(), priority, dueDate, assignedTo, status, projectId });
      if (!result.ok) throw new Error(result.error);
      toast(task ? "Task updated" : "Task assigned");
      onClose();
    } catch (err) {
      console.error(err);
      toast("Could not save the task", "error");
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!task) return;
    setBusy(true);
    try {
      const result = await deleteTask(task.id);
      if (!result.ok) throw new Error(result.error);
      toast("Task deleted");
      onClose();
    } catch {
      toast("Could not delete the task", "error");
      setBusy(false);
    }
  };

  return (
    <>
      <Modal open onClose={onClose} title={task ? "Edit task" : "Assign a task"} width="max-w-lg">
        <form onSubmit={save} className="space-y-5">
          <Field label="Title">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} required autoFocus />
          </Field>
          <Field label="Description">
            <textarea
              className="input"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={4000}
            />
          </Field>
          <Field label="Project"><select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Assign to">
            <select className="input" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} required>
              <option value="" disabled>
                Choose a team member
              </option>
              {options.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} — {u.jobRole}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Priority">
              <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label="Due date">
              <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
            </Field>
          </div>
          {task && (
            <Field label="Status">
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
                <option value="pending">Pending</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
              </select>
            </Field>
          )}
          <div className="flex items-center justify-between gap-2 pt-2">
            {task ? (
              <button type="button" className="btn btn-ghost btn-danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? "Saving…" : task ? "Save" : "Assign"}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this task?"
        message="It will be removed for the team member as well."
        confirmLabel="Delete"
        danger
        busy={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
      />
    </>
  );
}
