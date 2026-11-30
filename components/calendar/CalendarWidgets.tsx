"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { IconArrowLeft, IconArrowRight, IconCalendar } from "@/components/ui/icons";
import {
  addDaysTo,
  addMonths,
  calendarHref,
  daysInMonth,
  diffDays,
  expand,
  expandAll,
  isClosed,
  isOverdue,
  monthStart,
  REVIEW_STATUSES,
  typeDef,
  weekStart,
  type CalendarItem,
} from "@/lib/calendar";
import { useCalendarActor, useCalendarItems, useMyCalendarItems, useProjectCalendar } from "@/lib/firebase/calendar-hooks";
import { localDate } from "@/lib/utils";
import { ItemDrawer, type DrawerTarget } from "./ItemDrawer";
import { MonthView, type Occ } from "./MonthWeek";
import { AgendaView } from "./OtherViews";
import { dayLabel, holidayMap, monthTitle, StatusPill, timeLabel, TypeBadge, useCalendarEnv, useMedia } from "./shared";

function Row({ item, date, note }: { item: CalendarItem; date?: string; note?: React.ReactNode }) {
  const { role } = useSession();
  return (
    <li>
      <Link href={calendarHref(role, item.id)} className="flex items-center gap-3 rounded-lg px-1.5 py-2 transition-colors duration-150 hover:bg-hover">
        <TypeBadge type={item.type} size={14} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{item.title}</span>
          <span className="meta block truncate">
            {note ?? (<>{item.allDay || !item.time ? (date ? dayLabel(date) : "All day") : timeLabel(item.time)} · {typeDef(item.type).label}{item.clientName ? ` · ${item.clientName}` : ""}</>)}
          </span>
        </span>
        <StatusPill team={item.team} status={item.status} />
      </Link>
    </li>
  );
}

/**
 * Home agenda additions: "Today in the calendar" (my team's items today), "Waiting for my
 * review/approval", and due-soon / overdue items assigned to me.
 */
export function CalendarHomeCard() {
  const { uid, role } = useSession();
  const { actor } = useCalendarActor();
  const today = localDate();
  const tomorrow = addDaysTo(today, 1);
  const { data: around } = useCalendarItems(addDaysTo(today, -14), addDaysTo(today, 45), "all");
  const { data: mine } = useMyCalendarItems(uid);

  const todays = useMemo(
    () => expandAll(around.filter((i) => role === "admin" || actor.teams.includes(i.team) || i.assigneeIds?.includes(uid)), today, today)
      .sort((a, b) => Number(!a.item.allDay) - Number(!b.item.allDay) || (a.item.time || "").localeCompare(b.item.time || "")),
    [around, role, actor.teams, uid, today],
  );
  const reviews = useMemo(() => {
    const map = new Map<string, CalendarItem>();
    for (const i of mine) if (REVIEW_STATUSES.includes(i.status) && i.assignees.some((a) => a.uid === uid && a.role === "reviewer")) map.set(i.id, i);
    if (role === "admin") for (const i of around) if (["internal_review", "code_review"].includes(i.status)) map.set(i.id, i);
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  }, [mine, around, role, uid]);
  const due = useMemo(
    () => mine.filter((i) => !isClosed(i.status) && i.dueDate && i.dueDate <= tomorrow).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6),
    [mine, tomorrow],
  );
  const base = calendarHref(role);

  return (
    <section className="card mt-6 p-4 sm:p-5" aria-labelledby="cal-today-h">
      <div className="mb-2 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-strong"><IconCalendar size={18} /></span>
        <h2 id="cal-today-h" className="card-title flex-1">Today in the calendar</h2>
        <Link href={base} className="btn btn-sm">Open calendar</Link>
      </div>
      {todays.length ? (
        <ul>{todays.slice(0, 8).map((o) => <Row key={o.key} item={o.item} />)}</ul>
      ) : (
        <p className="meta px-1.5 py-2">Nothing scheduled for your team today.</p>
      )}
      {due.length > 0 && (
        <>
          <h3 className="mb-1 mt-4 text-[13px] font-semibold text-muted">Due soon</h3>
          <ul>
            {due.map((i) => (
              <Row key={i.id} item={i} note={<span className={isOverdue(i, today) ? "text-danger" : ""}>{isOverdue(i, today) ? `Overdue · was due ${dayLabel(i.dueDate)}` : i.dueDate === today ? "Due today" : "Due tomorrow"} · {typeDef(i.type).label}</span>} />
            ))}
          </ul>
        </>
      )}
      <h3 className="mb-1 mt-4 text-[13px] font-semibold text-muted">Waiting for my review / approval</h3>
      {reviews.length ? (
        <ul>{reviews.map((i) => <Row key={i.id} item={i} note={<>{dayLabel(i.date)} · {typeDef(i.type).label}</>} />)}</ul>
      ) : (
        <p className="meta px-1.5 py-2">Nothing waiting for you.</p>
      )}
    </section>
  );
}

/** Project detail → Calendar tab: that project's items (Month / Agenda). */
export function ProjectCalendarTab({ projectId }: { projectId: string }) {
  const env = useCalendarEnv();
  const mobile = useMedia("(max-width: 767px)");
  const today = localDate();
  const { data } = useProjectCalendar(projectId);
  const [view, setView] = useState<"month" | "agenda">("month");
  const [cursor, setCursor] = useState(today);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const first = monthStart(cursor);
  const [y, m] = first.split("-").map(Number);
  const from = view === "month" ? weekStart(first) : first;
  const to = view === "month" ? addDaysTo(from, Math.ceil((diffDays(from, first) + daysInMonth(y, m)) / 7) * 7 - 1) : addDaysTo(addMonths(first, 1), -1);
  const occs = useMemo(() => data.flatMap((i) => expand(i, from, to)), [data, from, to]);
  const holidays = useMemo(() => holidayMap(env.settings, from, to), [env.settings, from, to]);
  const props = {
    occs, env, colorBy: "type" as const, today, holidays,
    onOpen: (o: Occ) => setDrawer({ mode: "edit", id: o.item.id, date: o.date }),
    canEdit: () => false,
  };
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="card-title mr-1">{monthTitle(cursor)}</h2>
        <button className="icon-btn" onClick={() => setCursor(addMonths(first, -1))} aria-label="Previous month"><IconArrowLeft size={18} /></button>
        <button className="icon-btn" onClick={() => setCursor(addMonths(first, 1))} aria-label="Next month"><IconArrowRight size={18} /></button>
        <button className="btn btn-sm" onClick={() => setCursor(today)}>Today</button>
        <div className="ml-auto inline-flex rounded-lg bg-field p-0.5" role="group" aria-label="View">
          {(["month", "agenda"] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className={`h-7 cursor-pointer rounded-md px-2.5 text-[13px] font-medium capitalize transition-colors duration-150 ${view === v ? "bg-surface text-fg shadow-soft-sm" : "text-muted hover:text-fg"}`}>{v}</button>
          ))}
        </div>
        <Link className="btn btn-sm" href={calendarHref(env.role)}>Full calendar</Link>
      </div>
      {view === "month" ? <MonthView {...props} cursor={cursor} mobile={mobile} onDay={() => setView("agenda")} /> : <AgendaView {...props} from={from} to={to} emptyText="No calendar items for this project this month." />}
      <ItemDrawer target={drawer} env={env} onClose={() => setDrawer(null)} onOpen={setDrawer} />
    </section>
  );
}
