"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { DocCard, ImageGrid, Lightbox, ProgressRing, useAttachmentUrl, type ViewAttachment } from "@/components/chat/Attachments";
import { PersonAvatar } from "@/components/chat/People";
import { MenuItem, Popover } from "@/components/layout/Popover";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { IconMore, IconX } from "@/components/ui/icons";
import {
  attachCalendarFiles,
  createCalendarItem,
  deleteCalendarItem,
  duplicateCalendarItem,
  requestClientApproval,
  setCalendarStatus,
  updateCalendarItem,
} from "@/lib/admin/calendar";
import { DOC_ACCEPT, DOC_TYPES, ext, IMAGE_ACCEPT, prepareImage, stageFiles, startUpload } from "@/lib/attachments";
import {
  addDaysTo,
  ASSIGNEE_ROLES,
  CALENDAR_TYPES,
  calendarHref,
  canChangeStatus,
  canCreateFor,
  canDeleteItem,
  canEditItem,
  captionWarnings,
  defaultStatus,
  diffDays,
  draftOf,
  dueAfterPublish,
  FORMATS,
  PLATFORMS,
  previewFrame,
  PRIORITIES,
  recurrenceLabel,
  statusesFor,
  TEAM_LABEL,
  type AssigneeRole,
  type CalendarDraft,
  type CalendarItem,
  type CalendarTeam,
  type Platform,
} from "@/lib/calendar";
import { useCalendarItem } from "@/lib/firebase/calendar-hooks";
import { useProjectTasks } from "@/lib/firebase/project-hooks";
import { statusLabel } from "@/lib/projects";
import { ActivityLog, CommentsThread } from "./Comments";
import { dayLabel, TeamBadge, timeLabel, TypeBadge, useMedia, useScopeAsk, type CalendarEnv } from "./shared";

export type DrawerTarget = { mode: "edit"; id: string; date?: string } | { mode: "create"; draft: CalendarDraft };

/** Right-side panel on desktop, full-screen sheet on phones. */
export function ItemDrawer({ target, env, onClose, onOpen }: { target: DrawerTarget | null; env: CalendarEnv; onClose: () => void; onOpen: (t: DrawerTarget) => void }) {
  const wide = useMedia("(min-width: 768px)");
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[role=dialog][aria-modal=true]:not([data-drawer]), [role=menu]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);
  return (
    <AnimatePresence>
      {target && (
        <motion.div key="cal-drawer" className="fixed inset-0 z-[55] flex justify-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          <div className="absolute inset-0 bg-[#0b1f38]/15 dark:bg-black/40" onMouseDown={onClose} aria-hidden />
          <motion.aside
            role="dialog"
            aria-modal="true"
            data-drawer
            aria-label="Calendar item"
            className="relative flex h-full w-full flex-col border-line bg-surface shadow-soft-lg md:w-[600px] md:max-w-[calc(100vw-80px)] md:border-l"
            style={{ paddingTop: "env(safe-area-inset-top)" }}
            initial={wide ? { x: 32, opacity: 0 } : { y: 40, opacity: 0 }}
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={wide ? { x: 24, opacity: 0 } : { y: 30, opacity: 0 }}
            transition={{ duration: 0.24, ease: "easeOut" }}
          >
            {target.mode === "create" ? (
              <DrawerBody key="create" env={env} item={null} occDate={target.draft.date} initial={target.draft} onClose={onClose} onOpen={onOpen} />
            ) : (
              <EditLoader key={`${target.id}@${target.date ?? ""}`} id={target.id} date={target.date} env={env} onClose={onClose} onOpen={onOpen} />
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function EditLoader({ id, date, env, onClose, onOpen }: { id: string; date?: string; env: CalendarEnv; onClose: () => void; onOpen: (t: DrawerTarget) => void }) {
  const { data, loading } = useCalendarItem(id);
  if (loading) return <p className="meta p-6">Loading…</p>;
  if (!data) return (
    <div className="p-6">
      <button className="icon-btn float-right" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
      <p className="meta">This item was deleted or you can no longer see it.</p>
    </div>
  );
  return <DrawerBody env={env} item={data} occDate={date ?? data.date} onClose={onClose} onOpen={onOpen} />;
}

/** The draft as seen at an occurrence: dates shifted to that occurrence. */
function draftAt(item: CalendarItem, occDate: string): CalendarDraft {
  const d = draftOf(item);
  const off = item.recurrence ? diffDays(item.date, occDate) : 0;
  if (!off) return d;
  return { ...d, date: occDate, endDate: d.endDate ? addDaysTo(d.endDate, off) : "", dueDate: d.dueDate ? addDaysTo(d.dueDate, off) : "" };
}

type Tab = "details" | "comments" | "activity";

function DrawerBody({ env, item, occDate, initial, onClose, onOpen }: { env: CalendarEnv; item: CalendarItem | null; occDate: string; initial?: CalendarDraft; onClose: () => void; onOpen: (t: DrawerTarget) => void }) {
  const toast = useToast();
  const { ask, dialog } = useScopeAsk();
  const base = useMemo(() => (item ? draftAt(item, occDate) : initial!), [item, occDate, initial]);
  const [draft, setDraft] = useState<CalendarDraft>(base);
  const baseKey = JSON.stringify(base);
  const dirty = !item || JSON.stringify({ ...draft, status: base.status }) !== baseKey;
  // Follow live changes while nothing is being edited here.
  const lastBase = useRef(baseKey);
  useEffect(() => {
    if (lastBase.current !== baseKey) {
      if (!dirty || JSON.stringify(draft) === lastBase.current) setDraft(base);
      lastBase.current = baseKey;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseKey]);

  const [tab, setTab] = useState<Tab>("details");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [approvalAsk, setApprovalAsk] = useState(false);
  const [showRepeat, setShowRepeat] = useState(!!base.recurrence);
  const repeatRef = useRef<HTMLDivElement>(null);

  const access = item ?? { team: draft.team, ownerId: env.uid, assigneeIds: [], projectId: "" };
  const editable = item ? canEditItem(env.actor, access, env.leads) : true;
  const statusEditable = item ? canChangeStatus(env.actor, access, env.leads) : true;
  const deletable = item ? canDeleteItem(env.actor, access) : false;
  const set = <K extends keyof CalendarDraft>(k: K, v: CalendarDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const creative = draft.team === "creative";
  const recurringOcc = !!item?.recurrence;
  const teamsICanUse = (["creative", "development"] as CalendarTeam[]).filter((t) => canCreateFor(env.actor, t));

  const save = async () => {
    if (!draft.title.trim()) return toast("Add a title", "error");
    setBusy(true);
    try {
      if (!item) {
        const r = await createCalendarItem(draft);
        if (!r.ok) return toast(r.error ?? "Couldn’t create the item", "error");
        toast("Item created");
        onOpen({ mode: "edit", id: r.data!.id, date: draft.date });
        return;
      }
      let scope: "one" | "following" | "all" | undefined;
      if (recurringOcc) {
        const s = await ask("Edit");
        if (!s) return;
        scope = s;
      }
      // Files are managed separately (upload / attachCalendarFiles), so never send a stale list.
      const { attachments: _files, ...changes } = draft;
      void _files;
      const r = await updateCalendarItem(item.id, { ...changes, status: item.status }, recurringOcc ? { scope, occurrence: occDate } : {});
      if (!r.ok) return toast(r.error ?? "Couldn’t save", "error");
      toast("Saved");
      if (r.data && r.data.id !== item.id) onOpen({ mode: "edit", id: r.data.id, date: draft.date });
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status: string) => {
    if (!item) return set("status", status);
    set("status", status);
    const r = await setCalendarStatus(item.id, status);
    if (!r.ok) { toast(r.error ?? "Couldn’t change the status", "error"); set("status", item.status); }
  };

  const remove = async () => {
    if (!item) return;
    let scope: "one" | "following" | "all" | undefined;
    if (recurringOcc) {
      const s = await ask("Delete");
      if (!s) return;
      scope = s;
    }
    setBusy(true);
    const r = await deleteCalendarItem(item.id, recurringOcc ? { scope, occurrence: occDate } : {});
    setBusy(false);
    setConfirmDelete(false);
    if (!r.ok) return toast(r.error ?? "Couldn’t delete", "error");
    toast(scope && scope !== "all" ? "Occurrence removed" : "Item deleted");
    onClose();
  };

  const projectHref = draft.projectId ? `${env.role === "admin" ? "/admin" : "/dashboard"}/projects/${draft.projectId}` : null;
  const clientName = env.clients.find((c) => c.id === draft.clientId)?.name ?? item?.clientName ?? "";
  const projectName = env.projects.find((p) => p.id === draft.projectId)?.name ?? item?.projectName ?? "";

  return (
    <>
      {/* header */}
      <header className="shrink-0 border-b border-line px-4 pb-3 pt-3 sm:px-5">
        <div className="flex items-start gap-2.5">
          <span className="mt-1"><TypeBadge type={draft.type} size={18} /></span>
          <textarea
            aria-label="Title"
            rows={1}
            value={draft.title}
            disabled={!editable}
            onChange={(e) => set("title", e.target.value.replace(/\n/g, " ").slice(0, 140))}
            placeholder="Untitled item"
            className="min-h-[36px] flex-1 resize-none rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[18px] font-semibold leading-snug text-fg outline-none transition-colors duration-150 placeholder:text-faint hover:border-line focus:border-brand disabled:hover:border-transparent [field-sizing:content]"
          />
          {item && (
            <div className="relative">
              <button type="button" data-popover-trigger className="icon-btn" onClick={() => setMenu((v) => !v)} aria-label="More actions" aria-haspopup="menu" aria-expanded={menu}>
                <IconMore size={18} />
              </button>
              <Popover open={menu} onClose={() => setMenu(false)} label="Item actions" className="right-0 top-10">
                {canCreateFor(env.actor, item.team) && (
                  <MenuItem onClick={async () => { setMenu(false); const r = await duplicateCalendarItem(item.id); if (r.ok) { toast("Duplicated"); onOpen({ mode: "edit", id: r.data!.id }); } else toast(r.error ?? "Couldn’t duplicate", "error"); }}>Duplicate</MenuItem>
                )}
                {editable && (
                  <MenuItem onClick={() => { setMenu(false); setTab("details"); setShowRepeat(true); if (!draft.recurrence) set("recurrence", { freq: "weekly", interval: 1 }); setTimeout(() => repeatRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 80); }}>
                    {draft.recurrence ? "Edit repeat" : "Make recurring"}
                  </MenuItem>
                )}
                <MenuItem onClick={async () => { setMenu(false); try { await navigator.clipboard.writeText(`${window.location.origin}${calendarHref(env.role, item.id)}`); toast("Link copied"); } catch { toast("Couldn’t copy the link", "error"); } }}>Copy link</MenuItem>
                {deletable && <><div className="my-1 border-t border-line" /><MenuItem danger onClick={() => { setMenu(false); setConfirmDelete(true); }}>Delete</MenuItem></>}
              </Popover>
            </div>
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-1">
          <select aria-label="Status" className="input h-8 w-auto py-0 text-[13px]" value={draft.status} disabled={!statusEditable} onChange={(e) => void changeStatus(e.target.value)}>
            {statusesFor(draft.team).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select aria-label="Priority" className="input h-8 w-auto py-0 text-[13px]" value={draft.priority} disabled={!editable} onChange={(e) => set("priority", e.target.value as CalendarDraft["priority"])}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)} priority</option>)}
          </select>
          <TeamBadge team={draft.team} />
          <span className="meta">
            {dayLabel(draft.date)}{draft.allDay || !draft.time ? "" : ` · ${timeLabel(draft.time)}${draft.endTime ? `–${timeLabel(draft.endTime)}` : ""}`}
            {draft.recurrence ? " · repeats" : ""}
          </span>
        </div>
        {(clientName || projectName) && (
          <p className="meta mt-1.5 flex flex-wrap gap-x-3 pl-1">
            {clientName && (env.role === "admin" ? <Link className="text-brand-strong hover:underline" href={`/admin/clients?client=${draft.clientId}`}>Client · {clientName}</Link> : <span>Client · {clientName}</span>)}
            {projectName && projectHref && <Link className="text-brand-strong hover:underline" href={projectHref}>Project · {projectName}</Link>}
          </p>
        )}
        {item && (
          <nav className="-mb-3 mt-3 flex gap-1" aria-label="Item sections">
            {(["details", "comments", "activity"] as Tab[]).map((t) => (
              <button key={t} type="button" onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined} className={`cursor-pointer border-b-2 px-2.5 pb-2 text-[13.5px] font-medium capitalize transition-colors duration-150 ${tab === t ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg"}`}>
                {t}
              </button>
            ))}
          </nav>
        )}
      </header>

      {/* body */}
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {tab === "details" && (
          <fieldset disabled={!editable} className="space-y-5">
            <Section title="When">
              <div className="grid gap-3 sm:grid-cols-2">
                <Labeled label={creative ? "Publish date" : "Release date"}><input type="date" className="input" value={draft.date} onChange={(e) => e.target.value && set("date", e.target.value)} required /></Labeled>
                <Labeled label="Due date (production deadline)"><input type="date" className="input" value={draft.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></Labeled>
                <label className="flex items-center gap-2 text-[13.5px] sm:col-span-2">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--brand-strong)]" checked={draft.allDay} onChange={(e) => setDraft((d) => ({ ...d, allDay: e.target.checked, time: e.target.checked ? "" : d.time || "10:00", endTime: e.target.checked ? "" : d.endTime }))} />
                  All day
                </label>
                {!draft.allDay && (
                  <>
                    <Labeled label="Start time (IST)"><input type="time" className="input" value={draft.time} step={900} onChange={(e) => set("time", e.target.value)} /></Labeled>
                    <Labeled label="End time"><input type="time" className="input" value={draft.endTime} step={900} onChange={(e) => set("endTime", e.target.value)} /></Labeled>
                  </>
                )}
                <Labeled label="Ends on (multi-day)"><input type="date" className="input" min={draft.date} value={draft.endDate} onChange={(e) => set("endDate", e.target.value)} /></Labeled>
              </div>
              {dueAfterPublish(draft) && <p className="mt-2 rounded-lg bg-warning-50 px-3 py-2 text-[13px] text-[#8a5d00] dark:text-warning">The due date is after the {creative ? "publish" : "release"} date — production would finish too late.</p>}
              <div ref={repeatRef} className="mt-3">
                {showRepeat ? (
                  <RepeatEditor draft={draft} set={set} onRemove={() => { set("recurrence", null); setShowRepeat(false); }} />
                ) : (
                  <button type="button" className="text-[13px] font-medium text-brand-strong hover:underline disabled:opacity-50" onClick={() => { setShowRepeat(true); set("recurrence", { freq: "weekly", interval: 1 }); }}>+ Repeat</button>
                )}
              </div>
            </Section>

            <Section title="What">
              <div className="grid gap-3 sm:grid-cols-2">
                {(!item || env.role === "admin") && teamsICanUse.length > 1 && (
                  <Labeled label="Team">
                    <select className="input" value={draft.team} onChange={(e) => { const t = e.target.value as CalendarTeam; setDraft((d) => ({ ...d, team: t, type: CALENDAR_TYPES.find((x) => x.team === t)!.id, status: defaultStatus(t) })); }}>
                      {teamsICanUse.map((t) => <option key={t} value={t}>{TEAM_LABEL[t]}</option>)}
                    </select>
                  </Labeled>
                )}
                <Labeled label="Type">
                  <select className="input" value={draft.type} onChange={(e) => set("type", e.target.value)}>
                    {CALENDAR_TYPES.filter((t) => t.team === draft.team).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </Labeled>
                <Labeled label="Client">
                  <select className="input" value={draft.clientId} onChange={(e) => setDraft((d) => ({ ...d, clientId: e.target.value, clientVisible: e.target.value ? d.clientVisible : false }))}>
                    <option value="">No client</option>
                    {draft.clientId && !env.clients.some((c) => c.id === draft.clientId) && <option value={draft.clientId}>{item?.clientName || "Linked client"}</option>}
                    {env.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Labeled>
                <Labeled label="Project">
                  <select className="input" value={draft.projectId} onChange={(e) => { const pid = e.target.value; const p = env.projects.find((x) => x.id === pid); setDraft((d) => ({ ...d, projectId: pid, clientId: d.clientId || p?.clientId || "" })); }}>
                    <option value="">No project</option>
                    {draft.projectId && !env.projects.some((p) => p.id === draft.projectId) && <option value={draft.projectId}>{item?.projectName || "Linked project"}</option>}
                    {env.projects.filter((p) => env.role === "admin" || p.accessIds.includes(env.uid) || p.id === draft.projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Labeled>
              </div>
              {draft.clientId && (
                <label className="mt-3 flex items-start gap-2 text-[13.5px]">
                  <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--brand-strong)]" checked={draft.clientVisible} onChange={(e) => set("clientVisible", e.target.checked)} />
                  <span>Visible to the client<span className="meta block">They see the title, type, platforms, date, status, caption and preview images — never internal notes, checklists or links.</span></span>
                </label>
              )}
              <Labeled label="Description" className="mt-3">
                <textarea className="input min-h-[80px]" rows={3} maxLength={5000} value={draft.description} onChange={(e) => set("description", e.target.value)} placeholder="Brief, notes, context…" />
              </Labeled>
            </Section>

            <Section title="People">
              <Assignees draft={draft} setDraft={setDraft} env={env} />
            </Section>

            {creative ? <CreativeFields draft={draft} set={set} item={item} /> : <DevFields draft={draft} set={set} setDraft={setDraft} env={env} />}

            {item && <Section title="Files"><Assets item={item} editable={editable} /></Section>}

            <Section title="Links">
              <LinksEditor draft={draft} set={set} />
            </Section>

            {item && item.clientId && (
              <Section title="Client approval">
                <ApprovalBox item={item} editable={editable} onRequest={() => setApprovalAsk(true)} />
              </Section>
            )}
          </fieldset>
        )}
        {tab === "comments" && item && <CommentsThread itemId={item.id} people={env.people} canShareWithClient={!!item.clientId && item.clientVisible} />}
        {tab === "activity" && item && <ActivityLog itemId={item.id} people={env.people} />}
      </div>

      {/* footer */}
      {tab === "details" && editable && dirty && (
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-4 py-3 sm:px-5" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
          {item && <span className="meta mr-auto">Unsaved changes</span>}
          <button type="button" className="btn" onClick={() => (item ? setDraft(base) : onClose())} disabled={busy}>{item ? "Discard" : "Cancel"}</button>
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : item ? "Save changes" : "Create item"}</button>
        </footer>
      )}

      {dialog}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this item?"
        message={recurringOcc ? "It repeats — you’ll choose which occurrences to delete." : "Its comments and files are removed too. This can’t be undone."}
        confirmLabel="Delete"
        danger
        busy={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
      {item && <ApprovalRequest open={approvalAsk} item={item} onClose={() => setApprovalAsk(false)} />}
    </>
  );
}

/* ---------------- building blocks ---------------- */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="label mb-2.5">{title}</h3>
      {children}
    </section>
  );
}

function Labeled({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[12.5px] font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

type SetField = <K extends keyof CalendarDraft>(k: K, v: CalendarDraft[K]) => void;

function RepeatEditor({ draft, set, onRemove }: { draft: CalendarDraft; set: SetField; onRemove: () => void }) {
  const r = draft.recurrence ?? { freq: "weekly" as const, interval: 1 };
  const names = ["S", "M", "T", "W", "T", "F", "S"];
  return (
    <div className="rounded-lg border border-line bg-surface-2 p-3">
      <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
        Repeat every
        <input type="number" min={1} max={12} className="input h-8 w-16" value={r.interval} onChange={(e) => set("recurrence", { ...r, interval: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} />
        <select className="input h-8 w-auto py-0" value={r.freq} onChange={(e) => set("recurrence", { freq: e.target.value as "weekly" | "monthly", interval: r.interval, ...(r.until ? { until: r.until } : {}) })}>
          <option value="weekly">week(s)</option>
          <option value="monthly">month(s)</option>
        </select>
        <button type="button" className="ml-auto text-[13px] text-muted hover:text-danger" onClick={onRemove}>Don’t repeat</button>
      </div>
      {r.freq === "weekly" && (
        <div className="mt-2.5 flex gap-1" role="group" aria-label="Repeat on">
          {names.map((n, i) => {
            const on = (r.byWeekday ?? []).includes(i);
            return (
              <button key={i} type="button" aria-pressed={on} aria-label={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]}
                onClick={() => set("recurrence", { ...r, byWeekday: on ? (r.byWeekday ?? []).filter((d) => d !== i) : [...(r.byWeekday ?? []), i].sort() })}
                className={`h-8 w-8 cursor-pointer rounded-full text-[12.5px] font-medium transition-colors duration-150 ${on ? "bg-brand-strong text-white dark:text-[#06121f]" : "border border-line bg-surface text-muted hover:bg-hover"}`}>
                {n}
              </button>
            );
          })}
        </div>
      )}
      <label className="mt-2.5 flex items-center gap-2 text-[13.5px]">
        Until
        <input type="date" className="input h-8 w-auto" min={draft.date} value={r.until ?? ""} onChange={(e) => set("recurrence", { ...r, ...(e.target.value ? { until: e.target.value } : { until: undefined }) })} />
      </label>
      <p className="meta mt-2">{recurrenceLabel(r)}</p>
    </div>
  );
}

function Assignees({ draft, setDraft, env }: { draft: CalendarDraft; setDraft: React.Dispatch<React.SetStateAction<CalendarDraft>>; env: CalendarEnv }) {
  const [pick, setPick] = useState("");
  const [role, setRole] = useState<AssigneeRole>(draft.team === "creative" ? "writer" : "developer");
  const active = env.staff.filter((p) => p.status === "active");
  const free = active.filter((p) => !draft.assignees.some((a) => a.uid === p.id));
  return (
    <div className="space-y-2.5">
      {env.role === "admin" && (
        <label className="flex items-center gap-2 text-[13.5px]">
          <span className="w-16 text-muted">Owner</span>
          <select className="input h-9" value={draft.ownerId} onChange={(e) => setDraft((d) => ({ ...d, ownerId: e.target.value }))}>
            {!active.some((p) => p.id === draft.ownerId) && <option value={draft.ownerId}>{env.nameOf(draft.ownerId)}</option>}
            {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      {env.role !== "admin" && <p className="meta">Owner · {env.nameOf(draft.ownerId)}</p>}
      <ul className="flex flex-wrap gap-2">
        {draft.assignees.map((a) => (
          <li key={a.uid} className="flex items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-1.5 text-[13px]">
            <PersonAvatar person={env.people.get(a.uid) ?? { name: "?" }} size={24} />
            <span className="font-medium">{env.nameOf(a.uid).split(" ")[0]}</span>
            <select aria-label={`Role for ${env.nameOf(a.uid)}`} className="cursor-pointer rounded bg-transparent text-[12px] text-muted outline-none" value={a.role} onChange={(e) => setDraft((d) => ({ ...d, assignees: d.assignees.map((x) => (x.uid === a.uid ? { ...x, role: e.target.value as AssigneeRole } : x)) }))}>
              {ASSIGNEE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="button" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-hover hover:text-danger" onClick={() => setDraft((d) => ({ ...d, assignees: d.assignees.filter((x) => x.uid !== a.uid) }))} aria-label={`Remove ${env.nameOf(a.uid)}`}>
              <IconX size={12} />
            </button>
          </li>
        ))}
        {!draft.assignees.length && <li className="meta">No one assigned yet.</li>}
      </ul>
      <div className="flex gap-2">
        <select className="input h-9 flex-1" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Person to assign">
          <option value="">Add a person…</option>
          {free.map((p) => <option key={p.id} value={p.id}>{p.name}{p.jobRole ? ` — ${p.jobRole}` : ""}</option>)}
        </select>
        <select className="input h-9 w-32" value={role} onChange={(e) => setRole(e.target.value as AssigneeRole)} aria-label="Their role">
          {ASSIGNEE_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button type="button" className="btn h-9" disabled={!pick} onClick={() => { setDraft((d) => ({ ...d, assignees: [...d.assignees, { uid: pick, role }] })); setPick(""); }}>Add</button>
      </div>
    </div>
  );
}

function ChipToggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`h-8 cursor-pointer rounded-full border px-3 text-[13px] font-medium transition-colors duration-150 ${on ? "border-brand bg-brand-50 text-brand-strong" : "border-line text-muted hover:bg-hover"}`}>
      {children}
    </button>
  );
}

function CreativeFields({ draft, set, item }: { draft: CalendarDraft; set: SetField; item: CalendarItem | null }) {
  const [tag, setTag] = useState("");
  const warnings = captionWarnings(draft.caption, draft.hashtags, draft.platforms);
  const addTags = (raw: string) => {
    const tags = raw.split(/[\s,]+/).map((t) => t.replace(/^#+/, "").trim()).filter(Boolean);
    if (tags.length) set("hashtags", [...new Set([...draft.hashtags, ...tags])].slice(0, 30));
    setTag("");
  };
  return (
    <>
      <Section title="Content">
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Platforms">
          {PLATFORMS.map((p) => {
            const on = draft.platforms.includes(p.id);
            return <ChipToggle key={p.id} on={on} onClick={() => set("platforms", on ? draft.platforms.filter((x) => x !== p.id) : [...draft.platforms, p.id as Platform])}>{p.label}</ChipToggle>;
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="Format">
            <select className="input" value={draft.format} onChange={(e) => set("format", e.target.value as CalendarDraft["format"])}>
              <option value="">Choose…</option>
              {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Labeled>
          <Labeled label="Target keyword"><input className="input" maxLength={120} value={draft.targetKeyword} onChange={(e) => set("targetKeyword", e.target.value)} /></Labeled>
        </div>
        <Labeled label="Caption" className="mt-3">
          <textarea className="input min-h-[120px]" rows={5} maxLength={10000} value={draft.caption} onChange={(e) => set("caption", e.target.value)} placeholder="Write the caption…" />
        </Labeled>
        {warnings.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            {warnings.map((w) => <li key={w.id} className={w.over ? "font-medium text-danger" : "text-muted"}>{w.label} {w.length.toLocaleString()}/{w.limit.toLocaleString()}{w.over ? " — too long" : ""}</li>)}
          </ul>
        )}
        <div className="mt-3">
          <span className="mb-1 block text-[12.5px] font-medium text-muted">Hashtags</span>
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line px-2 py-1.5 focus-within:border-brand">
            {draft.hashtags.map((h) => (
              <span key={h} className="tag tag-accent gap-1">#{h}<button type="button" className="cursor-pointer" aria-label={`Remove #${h}`} onClick={() => set("hashtags", draft.hashtags.filter((x) => x !== h))}><IconX size={11} /></button></span>
            ))}
            <input className="min-w-[120px] flex-1 bg-transparent py-0.5 text-[14px] outline-none" value={tag} placeholder="Add #tags" onChange={(e) => (/[\s,]$/.test(e.target.value) ? addTags(e.target.value) : setTag(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTags(tag); } }} onBlur={() => tag && addTags(tag)} />
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Labeled label="Call to action"><input className="input" maxLength={200} value={draft.cta} onChange={(e) => set("cta", e.target.value)} placeholder="Book a call, Shop now…" /></Labeled>
          {(["scheduled", "published"].includes(draft.status) || draft.publishedUrl) && (
            <Labeled label="Published URL"><input className="input" type="url" maxLength={1000} value={draft.publishedUrl} onChange={(e) => set("publishedUrl", e.target.value)} placeholder="https://" /></Labeled>
          )}
        </div>
      </Section>
      <Section title="Preview">
        <PostPreview draft={draft} item={item} />
      </Section>
    </>
  );
}

/** A neutral post frame (square post, vertical reel, wide video, article card) — no platform branding. */
export function PostPreview({ draft, item }: { draft: Pick<CalendarDraft, "caption" | "hashtags" | "format" | "type" | "title" | "cta">; item: Pick<CalendarItem, "attachments"> | null }) {
  const firstImage = item?.attachments?.find((a) => a.kind === "image");
  const { url } = useAttachmentUrl(firstImage?.path);
  const frame = previewFrame(draft.format, draft.type);
  const caption = [draft.caption.trim(), draft.hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n");
  const media = (aspect: string) => (
    <div className="relative w-full overflow-hidden bg-hover" style={{ aspectRatio: aspect }}>
      {url ? <img loading="lazy" decoding="async" src={url} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-[12.5px] text-faint">Add an image to preview it</span>}
    </div>
  );
  const head = (
    <div className="flex items-center gap-2 px-3 py-2">
      <span className="h-7 w-7 rounded-full bg-brand-100" />
      <span className="h-2.5 w-24 rounded-full bg-hover" />
    </div>
  );
  if (frame === "article") {
    return (
      <div className="mx-auto max-w-[420px] overflow-hidden rounded-xl border border-line bg-surface shadow-soft-sm">
        {media("1.91 / 1")}
        <div className="space-y-1.5 p-3.5">
          <p className="text-[15px] font-semibold leading-snug">{draft.title || "Article title"}</p>
          <p className="line-clamp-3 whitespace-pre-wrap text-[13px] text-muted">{draft.caption || "The excerpt shows here."}</p>
          {draft.cta && <span className="inline-block pt-1 text-[13px] font-medium text-brand-strong">{draft.cta} →</span>}
        </div>
      </div>
    );
  }
  if (frame === "vertical") {
    return (
      <div className="relative mx-auto w-[220px] overflow-hidden rounded-[18px] border border-line bg-[#111] shadow-soft-sm">
        {media("9 / 16")}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 pt-10">
          <p className="line-clamp-4 whitespace-pre-wrap text-[12px] leading-snug text-white">{caption || "Caption overlay"}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[380px] overflow-hidden rounded-xl border border-line bg-surface shadow-soft-sm">
      {head}
      {media(frame === "wide" ? "16 / 9" : "1 / 1")}
      <div className="flex gap-3 px-3 pt-2.5 text-faint" aria-hidden>
        <span className="h-4 w-4 rounded-full border-2 border-current" /><span className="h-4 w-4 rounded-full border-2 border-current" /><span className="h-4 w-4 rounded-full border-2 border-current" />
      </div>
      <p className="whitespace-pre-wrap px-3 pb-3 pt-2 text-[13px] leading-relaxed">{caption || <span className="text-faint">Caption preview</span>}</p>
      {draft.cta && <p className="border-t border-line px-3 py-2 text-[13px] font-medium text-brand-strong">{draft.cta}</p>}
    </div>
  );
}

function DevFields({ draft, set, setDraft, env }: { draft: CalendarDraft; set: SetField; setDraft: React.Dispatch<React.SetStateAction<CalendarDraft>>; env: CalendarEnv }) {
  const [newItem, setNewItem] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const project = env.projects.find((p) => p.id === draft.projectId);
  const canSeeTasks = !!draft.projectId && (env.role === "admin" || !!project?.accessIds.includes(env.uid));
  const { data: tasks } = useProjectTasks(canSeeTasks ? draft.projectId : null);
  const move = (from: number, to: number) => setDraft((d) => {
    if (to < 0 || to >= d.checklist.length) return d;
    const list = [...d.checklist];
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x);
    return { ...d, checklist: list };
  });
  const add = (t: string) => {
    const text = t.trim();
    if (!text) return;
    setDraft((d) => ({ ...d, checklist: [...d.checklist, { id: crypto.randomUUID().replaceAll("-", "").slice(0, 16), text: text.slice(0, 200), done: false }].slice(0, 50) }));
    setNewItem("");
  };
  return (
    <>
      <Section title="Release">
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="Environment">
            <select className="input" value={draft.environment} onChange={(e) => set("environment", e.target.value as CalendarDraft["environment"])}>
              <option value="">Choose…</option><option value="staging">Staging</option><option value="production">Production</option>
            </select>
          </Labeled>
          <Labeled label="Version"><input className="input" maxLength={40} value={draft.version} onChange={(e) => set("version", e.target.value)} placeholder="v1.4.0" /></Labeled>
          <Labeled label="Repository"><input className="input" type="url" value={draft.repoUrl} onChange={(e) => set("repoUrl", e.target.value)} placeholder="https://" /></Labeled>
          <Labeled label="Pull request"><input className="input" type="url" value={draft.prUrl} onChange={(e) => set("prUrl", e.target.value)} placeholder="https://" /></Labeled>
          <Labeled label="Deploy URL" className="sm:col-span-2"><input className="input" type="url" value={draft.deployUrl} onChange={(e) => set("deployUrl", e.target.value)} placeholder="https://" /></Labeled>
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-[13px]">
          {[["Repo", draft.repoUrl], ["PR", draft.prUrl], ["Deploy", draft.deployUrl]].filter(([, u]) => /^https?:\/\//.test(u)).map(([l, u]) => (
            <a key={l} className="font-medium text-brand-strong hover:underline" href={u} target="_blank" rel="noopener noreferrer">Open {l} ↗</a>
          ))}
        </div>
        <Labeled label="Release notes" className="mt-3">
          <textarea className="input min-h-[100px]" rows={4} maxLength={10000} value={draft.releaseNotes} onChange={(e) => set("releaseNotes", e.target.value)} placeholder="What’s in this release…" />
        </Labeled>
      </Section>
      <Section title={`Checklist${draft.checklist.length ? ` · ${draft.checklist.filter((c) => c.done).length}/${draft.checklist.length}` : ""}`}>
        <ul className="space-y-1">
          {draft.checklist.map((c, i) => (
            <li
              key={c.id}
              draggable
              onDragStart={() => setDragId(c.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => { const from = draft.checklist.findIndex((x) => x.id === dragId); if (from >= 0) move(from, i); setDragId(null); }}
              className="group flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-hover"
            >
              <span className="cursor-grab select-none text-faint" aria-hidden>⋮⋮</span>
              <input type="checkbox" className="h-4 w-4 accent-[var(--brand-strong)]" checked={c.done} onChange={(e) => setDraft((d) => ({ ...d, checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, done: e.target.checked } : x)) }))} aria-label={c.text} />
              <input className={`min-w-0 flex-1 bg-transparent text-[13.5px] outline-none ${c.done ? "text-muted line-through" : ""}`} value={c.text} maxLength={200} onChange={(e) => setDraft((d) => ({ ...d, checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)) }))} />
              <span className="flex opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
                <button type="button" className="h-6 w-6 cursor-pointer rounded text-muted hover:bg-surface" onClick={() => move(i, i - 1)} aria-label="Move up">↑</button>
                <button type="button" className="h-6 w-6 cursor-pointer rounded text-muted hover:bg-surface" onClick={() => move(i, i + 1)} aria-label="Move down">↓</button>
                <button type="button" className="h-6 w-6 cursor-pointer rounded text-muted hover:bg-surface hover:text-danger" onClick={() => setDraft((d) => ({ ...d, checklist: d.checklist.filter((x) => x.id !== c.id) }))} aria-label="Remove">×</button>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-2">
          <input className="input h-9" value={newItem} maxLength={200} placeholder="Add a step, e.g. Backup DB" onChange={(e) => setNewItem(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(newItem); } }} />
          <button type="button" className="btn h-9" onClick={() => add(newItem)} disabled={!newItem.trim()}>Add</button>
        </div>
        {!draft.checklist.length && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["Backup DB", "Run migrations", "Smoke test"].map((s) => <button key={s} type="button" className="tag cursor-pointer hover:bg-brand-50 hover:text-brand-strong" onClick={() => add(s)}>+ {s}</button>)}
          </div>
        )}
      </Section>
      {canSeeTasks && (
        <Section title="Linked tasks">
          {tasks.length ? (
            <ul className="space-y-1.5">
              {tasks.slice(0, 20).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-[13.5px]">
                  <span className={`truncate ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
                  <span className={`tag shrink-0 ${t.status === "done" ? "tag-ok" : t.status === "in_progress" ? "tag-accent" : ""}`}>{statusLabel(t.status)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="meta">No tasks in this project yet.</p>}
        </Section>
      )}
    </>
  );
}

function LinksEditor({ draft, set }: { draft: CalendarDraft; set: SetField }) {
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  return (
    <div className="space-y-2">
      {draft.links.map((l, i) => (
        <div key={i} className="flex items-center justify-between gap-2 text-[13.5px]">
          <a className="truncate font-medium text-brand-strong hover:underline" href={l.url} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>
          <button type="button" className="text-[12.5px] text-muted hover:text-danger" onClick={() => set("links", draft.links.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {draft.links.length < 10 && (
        <div className="flex gap-2">
          <input className="input h-9 w-1/3" placeholder="Label" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="input h-9 flex-1" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button type="button" className="btn h-9" disabled={!label.trim() || !/^https?:\/\/\S+/.test(url)} onClick={() => { set("links", [...draft.links, { label: label.trim(), url: url.trim() }]); setLabel(""); setUrl(""); }}>Add</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- files ---------------- */

function Assets({ item, editable }: { item: CalendarItem; editable: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);
  const atts = item.attachments ?? [];
  const images: ViewAttachment[] = atts.filter((a) => a.kind === "image").map((a) => ({ ...a, key: a.path }));
  const docs = atts.filter((a) => a.kind === "file");

  const upload = async (files: File[]) => {
    const { staged, errors } = stageFiles(files, 0);
    errors.forEach((e) => toast(e, "error"));
    if (!staged.length) return;
    setBusy(true);
    setProgress(0);
    try {
      const batch = crypto.randomUUID().replaceAll("-", "").slice(0, 20);
      const out = [];
      for (const [n, f] of staged.entries()) {
        const prepared = f.kind === "image" ? await prepareImage(f.file) : null;
        const mime = prepared?.mime ?? DOC_TYPES[ext(f.file.name)];
        const blob = prepared?.blob ?? f.file;
        const name = prepared && prepared.mime !== f.file.type ? f.file.name.replace(/\.[^.]+$/, "") + (prepared.mime === "image/webp" ? ".webp" : ".jpg") : f.file.name;
        const task = startUpload({ calendarItemId: item.id, messageId: batch, fileName: name }, blob, mime, (p) => setProgress((n + p) / staged.length));
        const { path } = await task.result;
        out.push({ kind: f.kind, path, name, size: blob.size, mime, ...(prepared ? { width: prepared.width, height: prepared.height, blur: prepared.blur } : {}) });
      }
      const r = await attachCalendarFiles(item.id, out);
      if (!r.ok) throw new Error(r.error);
      toast(out.length === 1 ? "File added" : `${out.length} files added`);
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : "Upload failed", "error");
    } finally {
      staged.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
      setBusy(false);
    }
  };

  return (
    <div
      className="space-y-3"
      onDragOver={(e) => { if (editable && e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => { if (editable && e.dataTransfer.files.length) { e.preventDefault(); void upload([...e.dataTransfer.files]); } }}
    >
      {images.length > 0 && <div className="max-w-[420px]"><ImageGrid items={images} onOpen={setViewer} /></div>}
      {docs.length > 0 && <div className="grid gap-2 sm:grid-cols-2">{docs.map((a) => <DocCard key={a.path} a={{ ...a, key: a.path }} />)}</div>}
      {!atts.length && <p className="meta">No files yet.{editable ? " Drop images, videos’ thumbnails or documents here." : ""}</p>}
      {editable && (
        <div className="flex items-center gap-3">
          <label className={`btn btn-sm cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
            + Upload
            <input type="file" multiple className="sr-only" accept={`${IMAGE_ACCEPT},${DOC_ACCEPT}`} disabled={busy} onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ""; }} />
          </label>
          {busy && <ProgressRing value={progress} size={28} />}
        </div>
      )}
      <Lightbox items={images} index={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}

/* ---------------- approval ---------------- */

function ApprovalBox({ item, editable, onRequest }: { item: CalendarItem; editable: boolean; onRequest: () => void }) {
  const a = item.approval ?? { required: false, status: "none" };
  const at = a.at ? new Date(a.at.toMillis()).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  return (
    <div className="rounded-lg border border-line p-3">
      {a.status === "none" && <p className="text-[13.5px] text-muted">Not sent for approval yet.</p>}
      {a.status === "pending" && <p className="text-[13.5px]"><span className="pill pill-due mr-2">Waiting</span>Sent to the client{a.byName ? ` by ${a.byName}` : ""}{at ? ` · ${at}` : ""}</p>}
      {a.status === "approved" && <p className="text-[13.5px]"><span className="pill pill-now mr-2">Approved</span>{a.byName}{at ? ` · ${at}` : ""}</p>}
      {a.status === "changes_requested" && <p className="text-[13.5px]"><span className="pill pill-overdue mr-2">Changes requested</span>{a.byName}{at ? ` · ${at}` : ""}</p>}
      {a.note && <p className="mt-2 whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2 text-[13.5px]">“{a.note}”</p>}
      {editable && a.status !== "pending" && (
        <button type="button" className="btn btn-sm mt-3" onClick={onRequest}>{a.status === "none" ? "Request client approval" : "Request approval again"}</button>
      )}
    </div>
  );
}

function ApprovalRequest({ open, item, onClose }: { open: boolean; item: CalendarItem; onClose: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Request client approval" description={`${item.clientName || "The client"} will be notified and can approve or ask for changes.`}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await requestClientApproval(item.id, note);
        setBusy(false);
        if (!r.ok) return toast(r.error ?? "Couldn’t send", "error");
        toast("Sent for approval");
        setNote("");
        onClose();
      }}>
        <label className="block">
          <span className="label mb-2 block">Note for the client (optional)</span>
          <textarea className="input min-h-[90px]" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should check…" />
        </label>
        <p className="meta mt-2">The item becomes visible to the client{item.team === "creative" ? " and moves to “Client approval”" : ""}.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
        </div>
      </form>
    </Modal>
  );
}

