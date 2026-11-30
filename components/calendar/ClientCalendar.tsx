"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { ImageGrid, Lightbox, type ViewAttachment } from "@/components/chat/Attachments";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { IconArrowLeft, IconArrowRight } from "@/components/ui/icons";
import { respondToApproval } from "@/lib/admin/calendar";
import {
  addDaysTo,
  addMonths,
  daysInMonth,
  diffDays,
  emptyDraft,
  expandAll,
  monthStart,
  platformLabel,
  typeDef,
  weekStart,
  type CalendarItem,
  type ClientCalendarItem,
} from "@/lib/calendar";
import { useClientCalendar } from "@/lib/firebase/calendar-hooks";
import { localDate } from "@/lib/utils";
import { CommentsThread } from "./Comments";
import { PostPreview } from "./ItemDrawer";
import { MonthView, type Occ } from "./MonthWeek";
import { AgendaView } from "./OtherViews";
import { dayLabel, holidayMap, monthTitle, StatusPill, timeLabel, TypeBadge, useMedia, type CalendarEnv } from "./shared";

/** Client projection → the shape the shared views draw (internal fields stay empty). */
function asItem(c: ClientCalendarItem): CalendarItem {
  return {
    ...emptyDraft(c.team, "", c.date), id: c.id, team: c.team, type: c.type, title: c.title, date: c.date, time: c.time, endDate: c.endDate, endTime: "",
    allDay: c.allDay, status: c.status, platforms: c.platforms, format: (c.format || "") as CalendarItem["format"], caption: c.caption, hashtags: c.hashtags,
    attachments: c.attachments, clientId: c.clientId, clientVisible: c.clientVisible, recurrence: c.recurrence, exdates: c.exdates,
    timezone: "Asia/Kolkata", assigneeIds: [], approval: c.approval, recurring: !!c.recurrence, createdBy: "", createdAt: null, updatedAt: c.updatedAt,
    projectName: c.projectName, clientName: "",
  };
}

const NOOP_ENV = {
  uid: "", role: "client", actor: { uid: "", role: "client", teams: [] }, leads: new Set<string>(), ready: true, staff: [], people: new Map(), clients: [], projects: [],
  settings: { holidays: [], showPublicHolidays: true }, nameOf: () => "",
} as unknown as CalendarEnv;

export function ClientCalendar() {
  const { uid } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const mobile = useMedia("(max-width: 767px)");
  const today = localDate();
  const { data, loading } = useClientCalendar(uid);
  const [view, setView] = useState<"month" | "agenda">("month");
  const [cursor, setCursor] = useState(today);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { if (window.matchMedia("(max-width: 767px)").matches) setView("agenda"); }, []);
  const paramItem = params.get("item");
  useEffect(() => { if (paramItem) setOpenId(paramItem); }, [paramItem]);
  const close = useCallback(() => {
    setOpenId(null);
    if (new URLSearchParams(window.location.search).get("item")) router.replace(window.location.pathname, { scroll: false });
  }, [router]);

  const first = monthStart(cursor);
  const [y, m] = first.split("-").map(Number);
  const from = view === "month" ? weekStart(first) : first;
  const to = view === "month" ? addDaysTo(from, Math.ceil((diffDays(from, first) + daysInMonth(y, m)) / 7) * 7 - 1) : addDaysTo(addMonths(first, 1), -1);
  const items = useMemo(() => data.map(asItem), [data]);
  const occs = useMemo(() => expandAll(items, from, to), [items, from, to]);
  const holidays = useMemo(() => holidayMap({ holidays: [], showPublicHolidays: true }, from, to), [from, to]);
  const open = data.find((d) => d.id === openId) ?? null;
  const viewProps = { occs, env: NOOP_ENV, colorBy: "type" as const, today, holidays, onOpen: (o: Occ) => setOpenId(o.item.id), canEdit: () => false };

  return (
    <div className="reveal">
      <ClientApprovalCard onOpen={setOpenId} />
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="page-title mr-1 flex-1 truncate sm:flex-none">{monthTitle(cursor)}</h1>
        <div className="flex items-center gap-1">
          <button className="icon-btn" onClick={() => setCursor(addMonths(first, -1))} aria-label="Previous month"><IconArrowLeft size={18} /></button>
          <button className="icon-btn" onClick={() => setCursor(addMonths(first, 1))} aria-label="Next month"><IconArrowRight size={18} /></button>
          <button className="btn btn-sm" onClick={() => setCursor(today)}>Today</button>
        </div>
        <div className="ml-auto inline-flex rounded-lg bg-field p-0.5" role="group" aria-label="View">
          {(["month", "agenda"] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className={`h-7 cursor-pointer rounded-md px-2.5 text-[13px] font-medium capitalize transition-colors duration-150 ${view === v ? "bg-surface text-fg shadow-soft-sm" : "text-muted hover:text-fg"}`}>{v}</button>
          ))}
        </div>
      </header>
      {loading && <p className="meta mb-3">Loading…</p>}
      {!loading && !data.length && <p className="meta mb-3">Your team hasn’t shared anything on the calendar yet.</p>}
      {view === "month" ? <MonthView {...viewProps} cursor={cursor} mobile={mobile} onDay={(d) => { const hit = occs.find((o) => o.date <= d && o.endDate >= d); if (hit) setOpenId(hit.item.id); }} /> : <AgendaView {...viewProps} from={from} to={to} />}
      <ClientItemSheet item={open} onClose={close} />
    </div>
  );
}

/** "Waiting for your approval" — top of the client calendar and client home. */
export function ClientApprovalCard({ onOpen }: { onOpen?: (id: string) => void }) {
  const { uid } = useSession();
  const { data } = useClientCalendar(uid);
  const pending = data.filter((d) => d.approval?.status === "pending");
  if (!pending.length) return null;
  return (
    <section className="card mb-5 border-warning/40 p-4 sm:p-5" aria-labelledby="approvals-h">
      <h2 id="approvals-h" className="card-title mb-3 flex items-center gap-2">
        <span className="pill pill-due">{pending.length}</span> Waiting for your approval
      </h2>
      <ul className="space-y-1">
        {pending.map((p) => {
          const body = (
            <>
              <TypeBadge type={p.type} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{p.title}</span>
                <span className="meta block truncate">{dayLabel(p.date)} · {typeDef(p.type).label}{p.approval.note ? ` · “${p.approval.note}”` : ""}</span>
              </span>
              <span className="text-[13px] font-medium text-brand-strong">Review</span>
            </>
          );
          return (
            <li key={p.id}>
              {onOpen ? (
                <button className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-2 text-left hover:bg-hover" onClick={() => onOpen(p.id)}>{body}</button>
              ) : (
                <Link className="flex items-center gap-3 rounded-lg px-1.5 py-2 hover:bg-hover" href={`/client/calendar?item=${p.id}`}>{body}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ClientItemSheet({ item, onClose }: { item: ClientCalendarItem | null; onClose: () => void }) {
  const toast = useToast();
  const [viewer, setViewer] = useState<number | null>(null);
  const [changes, setChanges] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!item) return null;
  const images: ViewAttachment[] = (item.attachments ?? []).map((a) => ({ ...a, key: a.path }));
  const decide = async (decision: "approved" | "changes_requested") => {
    setBusy(true);
    const r = await respondToApproval(item.id, decision, note);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? "Couldn’t send", "error");
    toast(decision === "approved" ? "Approved — thank you!" : "Sent to the team");
    setChanges(false);
    setNote("");
  };
  const a = item.approval;
  return (
    <Modal open onClose={onClose} title={item.title} width="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={item.type} />
          <span className="text-[13.5px] font-medium">{typeDef(item.type).label}</span>
          <StatusPill team={item.team} status={item.status} />
          <span className="meta">{dayLabel(item.date, { weekday: "long", day: "numeric", month: "long" })}{!item.allDay && item.time ? ` · ${timeLabel(item.time)} IST` : ""}</span>
        </div>
        {(item.platforms?.length > 0 || item.team_names?.length > 0) && (
          <p className="meta">
            {item.platforms?.length ? item.platforms.map(platformLabel).join(", ") : ""}
            {item.platforms?.length && item.team_names?.length ? " · " : ""}
            {item.team_names?.length ? `Team: ${item.team_names.join(", ")}` : ""}
          </p>
        )}
        {a?.status === "pending" && (
          <div className="rounded-xl border border-warning/50 bg-warning-50/60 p-3.5">
            <p className="text-[14px] font-medium">Your approval is needed</p>
            {a.note && <p className="mt-1 whitespace-pre-wrap text-[13.5px] text-muted">“{a.note}”</p>}
            {changes ? (
              <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); void decide("changes_requested"); }}>
                <textarea autoFocus className="input min-h-[80px]" maxLength={1000} placeholder="What should the team change?" value={note} onChange={(e) => setNote(e.target.value)} required />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-sm" onClick={() => setChanges(false)} disabled={busy}>Back</button>
                  <button className="btn btn-primary btn-sm" disabled={busy || !note.trim()}>{busy ? "Sending…" : "Send request"}</button>
                </div>
              </form>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn btn-primary btn-sm" onClick={() => void decide("approved")} disabled={busy}>Approve</button>
                <button className="btn btn-sm" onClick={() => setChanges(true)} disabled={busy}>Request changes</button>
              </div>
            )}
          </div>
        )}
        {a?.status === "approved" && <p className="text-[13.5px]"><span className="pill pill-now mr-2">Approved</span>{a.note}</p>}
        {a?.status === "changes_requested" && <p className="text-[13.5px]"><span className="pill pill-overdue mr-2">Changes requested</span>{a.note}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <PostPreview draft={{ caption: item.caption, hashtags: item.hashtags ?? [], format: (item.format || "") as never, type: item.type, title: item.title, cta: "" }} item={{ attachments: item.attachments ?? [] }} />
          <div className="space-y-3">
            {item.caption && (
              <div>
                <p className="label mb-1.5">Caption</p>
                <p className="whitespace-pre-wrap text-[13.5px]">{item.caption}</p>
                {item.hashtags?.length > 0 && <p className="mt-1.5 text-[13px] text-brand-strong">{item.hashtags.map((h) => `#${h}`).join(" ")}</p>}
              </div>
            )}
            {images.length > 0 && <div><p className="label mb-1.5">Preview images</p><ImageGrid items={images} onOpen={setViewer} /></div>}
          </div>
        </div>
        <div className="border-t border-line pt-4">
          <p className="label mb-2.5">Comments</p>
          <CommentsThread itemId={item.id} people={new Map()} canShareWithClient={false} clientMode />
        </div>
      </div>
      <Lightbox items={images} index={viewer} onClose={() => setViewer(null)} />
    </Modal>
  );
}
