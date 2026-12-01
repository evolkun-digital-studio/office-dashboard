"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DetailSheet } from "@/components/home/Detail";
import { useCreateIntent } from "@/components/layout/nav";
import { MenuItem, Popover } from "@/components/layout/Popover";
import { useToast } from "@/components/ui/Toast";
import { IconArrowLeft, IconArrowRight, IconPlus, IconSearch } from "@/components/ui/icons";
import { setCalendarStatus, updateCalendarItem } from "@/lib/admin/calendar";
import {
  addDaysTo,
  addMonths,
  CALENDAR_TYPES,
  canCreateFor,
  canEditItem,
  CREATIVE_STATUSES,
  daysInMonth,
  DEV_STATUSES,
  diffDays,
  expandAll,
  monthStart,
  PLATFORMS,
  statusDef,
  TEAM_LABEL,
  toCsv,
  toIcs,
  weekStart,
  type CalendarDraft,
  type CalendarItem,
  type CalendarTeam,
} from "@/lib/calendar";
import { useCalendarItems, type TeamView } from "@/lib/firebase/calendar-hooks";
import { localDate } from "@/lib/utils";
import type { DrawerTarget } from "./ItemDrawer";
const ItemDrawer = dynamic(() => import("./ItemDrawer").then(m => m.ItemDrawer), { ssr: false });
import { Chip, MonthView, occsOn, WeekView, type MovePatch, type Occ } from "./MonthWeek";
const AgendaView = dynamic(() => import("./OtherViews").then(m => m.AgendaView));
const BoardView = dynamic(() => import("./OtherViews").then(m => m.BoardView));
const TimelineView = dynamic(() => import("./OtherViews").then(m => m.TimelineView));
import { QuickCreate, type QuickTarget } from "./QuickCreate";
import { dayLabel, downloadText, holidayMap, monthTitle, useCalendarEnv, useMedia, useScopeAsk, type ColorBy } from "./shared";

export type ViewId = "month" | "week" | "agenda" | "board" | "timeline";
const VIEWS: { id: ViewId; label: string; key: string }[] = [
  { id: "month", label: "Month", key: "M" },
  { id: "week", label: "Week", key: "W" },
  { id: "agenda", label: "Agenda", key: "A" },
  { id: "board", label: "Board", key: "B" },
  { id: "timeline", label: "Timeline", key: "" },
];

interface Filters { clientId: string; projectId: string; type: string; platform: string; status: string; assignee: string; mine: boolean }
const NO_FILTERS: Filters = { clientId: "", projectId: "", type: "", platform: "", status: "", assignee: "", mine: false };

function rangeOf(view: ViewId, cursor: string) {
  if (view === "week") { const from = weekStart(cursor); return { from, to: addDaysTo(from, 6) }; }
  if (view === "month") {
    const first = monthStart(cursor), from = weekStart(first);
    const [y, m] = first.split("-").map(Number);
    const weeks = Math.ceil((diffDays(from, first) + daysInMonth(y, m)) / 7);
    return { from, to: addDaysTo(from, weeks * 7 - 1) };
  }
  if (view === "timeline") { const from = monthStart(cursor); return { from, to: addDaysTo(addMonths(from, 3), -1) }; }
  const from = monthStart(cursor);
  return { from, to: addDaysTo(addMonths(from, 1), -1) };
}

function titleOf(view: ViewId, cursor: string) {
  if (view === "week") {
    const from = weekStart(cursor), to = addDaysTo(from, 6);
    const sameMonth = from.slice(0, 7) === to.slice(0, 7);
    return `${dayLabel(from, sameMonth ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${dayLabel(to, { day: "numeric", month: "short", year: "numeric" })}`;
  }
  if (view === "timeline") {
    const from = monthStart(cursor), to = addMonths(from, 2);
    return `${dayLabel(from, { month: "short", year: from.slice(0, 4) === to.slice(0, 4) ? undefined : "numeric" })} – ${dayLabel(to, { month: "short", year: "numeric" })}`;
  }
  return monthTitle(cursor);
}

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

export function CalendarPage() {
  const env = useCalendarEnv();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const mobile = useMedia("(max-width: 767px)");
  const today = localDate();
  const [team, setTeam] = useState<TeamView>("all");
  const [view, setView] = useState<ViewId>("month");
  const [cursor, setCursor] = useState(today);
  const [colorBy, setColorBy] = useState<ColorBy>("type");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const [quick, setQuick] = useState<QuickTarget | null>(null);
  const [daySheet, setDaySheet] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Map<string, Partial<CalendarItem>>>(new Map());
  const { ask, dialog } = useScopeAsk();
  const newBtn = useRef<HTMLButtonElement>(null);

  // Open on my own team; phones start on Agenda.
  const teamSet = useRef(false);
  useEffect(() => {
    if (!env.ready || teamSet.current) return;
    teamSet.current = true;
    if (env.role === "employee" && env.actor.teams.length === 1) setTeam(env.actor.teams[0]);
  }, [env.ready, env.role, env.actor.teams]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarView") as ViewId | null;
      const color = localStorage.getItem("calendarColorBy") as ColorBy | null;
      if (window.matchMedia("(max-width: 767px)").matches) setView("agenda");
      else if (saved && VIEWS.some((v) => v.id === saved)) setView(saved);
      if (color) setColorBy(color);
    } catch {}
  }, []);
  const pickView = useCallback((v: ViewId) => {
    setView(v);
    try { localStorage.setItem("calendarView", v); } catch {}
  }, []);

  // ?item=<id> deep link (notifications, "Copy link").
  const paramItem = params.get("item");
  useEffect(() => {
    if (paramItem) setDrawer({ mode: "edit", id: paramItem });
  }, [paramItem]);
  const closeDrawer = useCallback(() => {
    setDrawer(null);
    if (new URLSearchParams(window.location.search).get("item")) router.replace(window.location.pathname, { scroll: false });
  }, [router]);

  const { from, to } = rangeOf(view, cursor);
  const { data: items, loading } = useCalendarItems(from, to, team, env.role !== "client");
  const holidays = useMemo(() => holidayMap(env.settings, from, to), [env.settings, from, to]);

  const occs = useMemo(() => {
    const patched = items.map((i) => (overrides.has(i.id) ? { ...i, ...overrides.get(i.id) } : i));
    const q = search.trim().toLowerCase();
    return expandAll(patched, from, to).filter(({ item: i }) =>
      (!filters.clientId || i.clientId === filters.clientId) &&
      (!filters.projectId || i.projectId === filters.projectId) &&
      (!filters.type || i.type === filters.type) &&
      (!filters.platform || i.platforms?.includes(filters.platform as never)) &&
      (!filters.status || i.status === filters.status) &&
      (!filters.assignee || i.assigneeIds?.includes(filters.assignee)) &&
      (!filters.mine || i.ownerId === env.uid || i.assigneeIds?.includes(env.uid)) &&
      (!q || [i.title, i.caption, i.clientName, i.projectName, i.description, ...(i.hashtags ?? [])].some((s) => s?.toLowerCase().includes(q))),
    );
  }, [items, overrides, from, to, filters, search, env.uid]);
  const activeFilters = Object.entries(filters).filter(([, v]) => v).length;

  const canEdit = useCallback((o: Occ) => canEditItem(env.actor, o.item, env.leads), [env.actor, env.leads]);
  const defaultTeam: CalendarTeam = team !== "all" && canCreateFor(env.actor, team) ? team : env.actor.teams[0] ?? "creative";
  const canAdd = env.actor.role === "admin" || env.actor.teams.length > 0;

  const step = (n: number) => setCursor((c) => (view === "week" ? addDaysTo(c, 7 * n) : addMonths(monthStart(c), n)));
  const openQuick = useCallback((date: string, at?: { x: number; y: number }, time?: string) => {
    if (!canAdd) return;
    const r = newBtn.current?.getBoundingClientRect();
    setQuick({ date, time, team: defaultTeam, x: at?.x ?? (r ? r.left + r.width / 2 - 120 : window.innerWidth / 2), y: at?.y ?? (r ? r.bottom : 120) });
  }, [canAdd, defaultTeam]);
  // "+ New calendar item" from the create menu / ?new=calendar: wait until my teams are known.
  const [wantNew, setWantNew] = useState(false);
  useCreateIntent("calendar", () => setWantNew(true));
  useEffect(() => {
    if (!wantNew || !env.ready) return;
    setWantNew(false);
    const t = setTimeout(() => openQuick(localDate()), 50);
    return () => clearTimeout(t);
  }, [wantNew, env.ready, openQuick]);

  // Keyboard: N new · T today · ← → navigate · M/W/A/B views.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || drawer || quick || document.querySelector("[role=dialog][aria-modal=true], [role=menu]")) return;
      const k = e.key.toLowerCase();
      if (k === "n") { e.preventDefault(); openQuick(view === "month" || view === "week" ? (today >= from && today <= to ? today : from) : today); }
      else if (k === "t") setCursor(today);
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (k === "m") pickView("month");
      else if (k === "w") pickView("week");
      else if (k === "a") pickView("agenda");
      else if (k === "b") pickView("board");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const open = (o: Occ) => setDrawer({ mode: "edit", id: o.item.id, date: o.date });

  const move = async (o: Occ, patch: MovePatch) => {
    const i = o.item;
    let scope: "one" | "following" | "all" | undefined;
    if (i.recurrence) {
      const s = await ask("Move");
      if (!s) return;
      scope = s;
    }
    const span = diffDays(o.date, o.endDate);
    const p: Partial<CalendarDraft> = {
      date: patch.date, endDate: span ? addDaysTo(patch.date, span) : "",
      ...(patch.allDay === true ? { allDay: true, time: "", endTime: "" } : {}),
      ...(patch.allDay === false ? { allDay: false } : {}),
      ...(patch.time !== undefined ? { time: patch.time } : {}),
      ...(patch.endTime !== undefined ? { endTime: patch.endTime } : {}),
    };
    if (!i.recurrence) setOverrides((m) => new Map(m).set(i.id, p as Partial<CalendarItem>));
    const r = await updateCalendarItem(i.id, p, i.recurrence ? { scope, occurrence: o.date } : {});
    setOverrides((m) => { const n = new Map(m); n.delete(i.id); return n; });
    if (!r.ok) return toast(r.error ?? "Couldn’t move the item", "error");
    const changedDay = patch.date !== o.date;
    toast(changedDay ? `Moved to ${dayLabel(patch.date)}` : "Time updated", "default", {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: async () => {
          const back: Partial<CalendarDraft> = { date: o.date, endDate: o.endDate !== o.date ? o.endDate : "", allDay: i.allDay, time: i.time ?? "", endTime: i.endTime ?? "" };
          const u = await updateCalendarItem(r.data!.id, back, scope === "all" || scope === "following" ? { scope: "all", occurrence: patch.date } : {});
          if (!u.ok) toast(u.error ?? "Couldn’t undo", "error");
        },
      },
    });
  };

  const changeStatus = async (o: Occ, status: string) => {
    const prev = o.item.status;
    setOverrides((m) => new Map(m).set(o.item.id, { status }));
    const r = await setCalendarStatus(o.item.id, status);
    setOverrides((m) => { const n = new Map(m); n.delete(o.item.id); return n; });
    if (!r.ok) return toast(r.error ?? "Couldn’t change the status", "error");
    toast(`Moved to ${statusDef(o.item.team, status).label}`, "default", {
      duration: 6000,
      action: { label: "Undo", onClick: () => void setCalendarStatus(o.item.id, prev) },
    });
  };

  const exportAs = (kind: "ics" | "csv") => {
    setExportOpen(false);
    const list = [...occs].sort((a, b) => a.date.localeCompare(b.date));
    const name = `content-calendar-${from}-to-${to}`;
    if (kind === "ics") downloadText(`${name}.ics`, toIcs(list, { name: `Content calendar · ${team === "all" ? "All teams" : TEAM_LABEL[team]}` }), "text/calendar;charset=utf-8");
    else downloadText(`${name}.csv`, "﻿" + toCsv(list, env.nameOf), "text/csv;charset=utf-8");
  };

  const viewProps = { occs, env, colorBy, today, holidays, onOpen: open, onMove: (o: Occ, p: MovePatch) => void move(o, p), onAdd: canAdd ? openQuick : undefined, canEdit };
  const boardTeam: CalendarTeam | null = team !== "all" ? team : null;
  const statuses = team === "creative" ? CREATIVE_STATUSES : team === "development" ? DEV_STATUSES : [...CREATIVE_STATUSES, ...DEV_STATUSES.filter((d) => !CREATIVE_STATUSES.some((c) => c.id === d.id))];

  const seg = (on: boolean) => `h-7 cursor-pointer rounded-md px-2.5 text-[13px] font-medium transition-colors duration-150 ${on ? "bg-surface text-fg shadow-soft-sm" : "text-muted hover:text-fg"}`;

  return (
    <div className="reveal">
      {/* top bar */}
      <header className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="page-title mr-1 min-w-0 flex-1 truncate sm:flex-none">{titleOf(view, cursor)}</h1>
          <div className="flex items-center gap-1">
            <button className="icon-btn" onClick={() => step(-1)} aria-label="Previous" aria-keyshortcuts="ArrowLeft"><IconArrowLeft size={18} /></button>
            <button className="icon-btn" onClick={() => step(1)} aria-label="Next" aria-keyshortcuts="ArrowRight"><IconArrowRight size={18} /></button>
            <button className="btn btn-sm" onClick={() => setCursor(today)} aria-keyshortcuts="T">Today</button>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-field p-0.5" role="group" aria-label="Team">
              {(["creative", "development", "all"] as TeamView[]).map((t) => (
                <button key={t} className={seg(team === t)} aria-pressed={team === t} onClick={() => setTeam(t)}>{t === "all" ? "All" : TEAM_LABEL[t]}</button>
              ))}
            </div>
            {canAdd && (
              <button ref={newBtn} className="btn btn-primary btn-sm max-sm:hidden" onClick={() => openQuick(today >= from && today <= to ? today : from)} aria-keyshortcuts="N">
                <IconPlus size={16} /> New
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="no-scrollbar -mx-1 inline-flex max-w-full overflow-x-auto rounded-lg bg-field p-0.5" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} className={`${seg(view === v.id)} shrink-0`} aria-pressed={view === v.id} onClick={() => pickView(v.id)} aria-keyshortcuts={v.key || undefined}>{v.label}</button>
            ))}
          </div>
          <label className="relative ml-auto flex min-w-[160px] flex-1 items-center sm:max-w-[260px]">
            <IconSearch size={15} className="pointer-events-none absolute left-2.5 text-faint" />
            <input className="input h-8 pl-8 text-[13px]" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search the calendar" />
          </label>
          <div className="relative">
            <button className={`btn btn-sm ${activeFilters ? "border-brand text-brand-strong" : ""}`} data-popover-trigger onClick={() => setFiltersOpen((v) => !v)} aria-haspopup="menu" aria-expanded={filtersOpen}>
              Filters{activeFilters ? ` · ${activeFilters}` : ""}
            </button>
            <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} label="Filters" className="right-0 top-10 w-[300px] max-sm:-right-12">
              <div className="space-y-2 p-1.5">
                <FilterSelect label="Client" value={filters.clientId} onChange={(v) => setFilters((f) => ({ ...f, clientId: v }))} options={env.clients.map((c) => [c.id, c.name])} />
                <FilterSelect label="Project" value={filters.projectId} onChange={(v) => setFilters((f) => ({ ...f, projectId: v }))} options={env.projects.map((p) => [p.id, p.name])} />
                <FilterSelect label="Type" value={filters.type} onChange={(v) => setFilters((f) => ({ ...f, type: v }))} options={CALENDAR_TYPES.filter((t) => team === "all" || t.team === team).map((t) => [t.id, t.label])} />
                <FilterSelect label="Platform" value={filters.platform} onChange={(v) => setFilters((f) => ({ ...f, platform: v }))} options={PLATFORMS.map((p) => [p.id, p.label])} />
                <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilters((f) => ({ ...f, status: v }))} options={statuses.map((s) => [s.id, s.label])} />
                <FilterSelect label="Assignee" value={filters.assignee} onChange={(v) => setFilters((f) => ({ ...f, assignee: v }))} options={env.staff.filter((s) => s.status === "active").map((s) => [s.id, s.name])} />
                <label className="flex items-center gap-2 px-0.5 py-1 text-[13.5px]">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--brand-strong)]" checked={filters.mine} onChange={(e) => setFilters((f) => ({ ...f, mine: e.target.checked }))} />
                  Only mine
                </label>
                <div className="border-t border-line pt-2">
                  <FilterSelect label="Colour by" value={colorBy} onChange={(v) => { const c = (v || "type") as ColorBy; setColorBy(c); try { localStorage.setItem("calendarColorBy", c); } catch {} }} options={[["type", "Type"], ["client", "Client"], ["status", "Status"]]} noEmpty />
                </div>
                {activeFilters > 0 && <button className="btn btn-ghost btn-sm w-full" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}
              </div>
            </Popover>
          </div>
          <div className="relative">
            <button className="btn btn-sm" data-popover-trigger onClick={() => setExportOpen((v) => !v)} aria-haspopup="menu" aria-expanded={exportOpen}>Export</button>
            <Popover open={exportOpen} onClose={() => setExportOpen(false)} label="Export" className="right-0 top-10 w-[240px]">
              <p className="px-2.5 pb-1 pt-1.5 text-[12px] text-muted">{occs.length} item{occs.length === 1 ? "" : "s"} in this view</p>
              <MenuItem onClick={() => exportAs("ics")}>Download .ics</MenuItem>
              <MenuItem onClick={() => exportAs("csv")}>Export CSV</MenuItem>
            </Popover>
          </div>
        </div>
      </header>

      {loading && !items.length && <p className="meta mb-3">Loading…</p>}

      {view === "month" && <MonthView {...viewProps} cursor={cursor} mobile={mobile} onDay={setDaySheet} />}
      {view === "week" && (mobile ? <p className="meta mb-3">Week view works best on a larger screen — try Agenda on your phone.</p> : null)}
      {view === "week" && <div className="thin-scroll -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"><div className="min-w-[720px]"><WeekView {...viewProps} cursor={cursor} /></div></div>}
      {view === "agenda" && <AgendaView {...viewProps} from={from} to={to} />}
      {view === "board" && (boardTeam ? (
        <BoardView {...viewProps} team={boardTeam} onStatus={(o, s) => void changeStatus(o, s)} />
      ) : (
        <div className="card flex flex-col items-center gap-3 px-4 py-10 text-center">
          <p className="text-[14px] text-muted">The board shows one team’s workflow. Pick a team:</p>
          <div className="flex gap-2">
            <button className="btn" onClick={() => setTeam("creative")}>Creative</button>
            <button className="btn" onClick={() => setTeam("development")}>Development</button>
          </div>
        </div>
      ))}
      {view === "timeline" && <TimelineView {...viewProps} from={from} to={to} />}

      {canAdd && (
        <button className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand-strong text-white shadow-soft-lg sm:hidden dark:text-[#06121f]" onClick={() => openQuick(today, { x: window.innerWidth / 2 + 60, y: window.innerHeight / 3 })} aria-label="New calendar item">
          <IconPlus size={24} />
        </button>
      )}

      <DetailSheet open={!!daySheet} onClose={() => setDaySheet(null)}>
        {daySheet && (
          <article className="card max-h-[80dvh] overflow-y-auto p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="card-title">{dayLabel(daySheet, { weekday: "long", day: "numeric", month: "long" })}</h2>
              {canAdd && <button className="btn btn-sm" onClick={() => { const d = daySheet; setDaySheet(null); openQuick(d, { x: window.innerWidth / 2 + 60, y: window.innerHeight / 3 }); }}><IconPlus size={14} /> Add</button>}
            </div>
            {holidays.get(daySheet) && <p className="tag mb-2">{holidays.get(daySheet)!.join(", ")}</p>}
            <div className="flex flex-col gap-1.5">
              {occsOn(occs, daySheet).map((o) => <Chip key={o.key} o={o} colorBy={colorBy} onOpen={(x) => { setDaySheet(null); open(x); }} draggable={false} />)}
              {!occsOn(occs, daySheet).length && <p className="meta">Nothing scheduled.</p>}
            </div>
          </article>
        )}
      </DetailSheet>

      <QuickCreate
        target={quick}
        env={env}
        onClose={() => setQuick(null)}
        onMore={(d) => setDrawer({ mode: "create", draft: d })}
        onCreated={(id, date) => toast("Item added", "default", { action: { label: "Open", onClick: () => setDrawer({ mode: "edit", id, date }) } })}
      />
      <ItemDrawer target={drawer} env={env} onClose={closeDrawer} onOpen={setDrawer} />
      {dialog}
    </div>
  );
}

function FilterSelect({ label, value, onChange, options, noEmpty }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; noEmpty?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <span className="w-[76px] shrink-0 text-muted">{label}</span>
      <select className="input h-8 py-0 text-[13px]" value={value} onChange={(e) => onChange(e.target.value)}>
        {!noEmpty && <option value="">Any</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
