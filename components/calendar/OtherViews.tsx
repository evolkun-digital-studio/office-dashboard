"use client";

import { useMemo, useState } from "react";
import {
  addDaysTo,
  diffDays,
  isClosed,
  isOverdue,
  platformLabel,
  statusesFor,
  TEAM_LABEL,
  typeDef,
  weekStart,
  type CalendarTeam,
} from "@/lib/calendar";
import { byTime, type Occ, type ViewProps } from "./MonthWeek";
import { AvatarStack, colorOf, dayLabel, PriorityMark, StatusPill, timeLabel, TypeBadge, wash } from "./shared";
import { TypeIcon } from "./TypeIcon";

/* ---------------- agenda ---------------- */

export function AgendaView(p: ViewProps & { from: string; to: string; emptyText?: string }) {
  const days = useMemo(() => {
    const map = new Map<string, Occ[]>();
    for (const o of p.occs) {
      // Multi-day items show on their first visible day.
      const d = o.date < p.from ? p.from : o.date;
      if (d > p.to) continue;
      map.set(d, [...(map.get(d) ?? []), o]);
    }
    for (const [d] of p.holidays) if (d >= p.from && d <= p.to && !map.has(d)) map.set(d, []);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, list]) => [d, list.sort(byTime)] as const);
  }, [p.occs, p.holidays, p.from, p.to]);

  if (!days.length) return <p className="rounded-[12px] border border-line bg-surface px-4 py-12 text-center text-[14px] text-muted">{p.emptyText ?? "Nothing scheduled in this range."}</p>;
  return (
    <div className="space-y-5">
      {days.map(([d, list]) => (
        <section key={d} aria-label={dayLabel(d, { weekday: "long", day: "numeric", month: "long" })}>
          <h3 className={`sticky top-0 z-[2] mb-1.5 flex items-baseline gap-2 bg-surface/95 py-1 text-[13px] font-semibold backdrop-blur ${d === p.today ? "text-brand-strong" : ""}`}>
            {d === p.today ? "Today" : d === addDaysTo(p.today, 1) ? "Tomorrow" : dayLabel(d, { weekday: "long" })}
            <span className="meta font-normal">{dayLabel(d, { day: "numeric", month: "short" })}</span>
            {p.holidays.get(d) && <span className="tag">{p.holidays.get(d)!.join(", ")}</span>}
          </h3>
          {list.length > 0 && (
            <ul className="list">
              {list.map((o) => <AgendaRow key={o.key} o={o} {...p} />)}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function AgendaRow({ o, env, colorBy, onOpen, today }: { o: Occ } & ViewProps) {
  const i = o.item;
  const color = colorOf(i, colorBy);
  const overdue = isOverdue(i, today);
  return (
    <li className="list-row">
      <button type="button" onClick={() => onOpen(o)} className="flex w-full cursor-pointer items-center gap-3 py-2.5 text-left">
        <span className="h-9 w-[3px] shrink-0 rounded-full" style={{ background: color }} />
        <TypeBadge type={i.type} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <PriorityMark priority={i.priority} />
            <span className={`truncate text-[14px] font-medium ${i.status === "cancelled" ? "line-through text-muted" : ""}`}>{i.title}</span>
          </span>
          <span className="meta block truncate">
            {i.allDay || !i.time ? (o.endDate !== o.date ? `Until ${dayLabel(o.endDate)}` : "All day") : `${timeLabel(i.time)}${i.endTime ? ` – ${timeLabel(i.endTime)}` : ""}`}
            {" · "}{typeDef(i.type).label}
            {i.clientName ? ` · ${i.clientName}` : ""}
            {i.platforms?.length ? ` · ${i.platforms.map(platformLabel).join(", ")}` : ""}
          </span>
        </span>
        {overdue && <span className="pill pill-overdue max-sm:hidden">Overdue</span>}
        <span className="max-sm:hidden"><AvatarStack ids={i.assigneeIds ?? []} env={env} /></span>
        <StatusPill team={i.team} status={i.status} />
      </button>
    </li>
  );
}

/* ---------------- board ---------------- */

export function BoardView(p: ViewProps & { team: CalendarTeam; onStatus: (o: Occ, status: string) => void }) {
  const statuses = statusesFor(p.team);
  // One card per item (recurring series show their next occurrence).
  const cards = useMemo(() => {
    const map = new Map<string, Occ>();
    for (const o of [...p.occs].sort(byTime)) {
      if (o.item.team !== p.team) continue;
      const prev = map.get(o.item.id);
      if (!prev || (prev.date < p.today && o.date >= p.today)) map.set(o.item.id, o);
    }
    return [...map.values()];
  }, [p.occs, p.team, p.today]);
  const [over, setOver] = useState<string | null>(null);

  return (
    <div className="thin-scroll -mx-4 overflow-x-auto px-4 pb-2 sm:-mx-8 sm:px-8">
      <div className="flex min-w-max gap-3">
        {statuses.map((s) => {
          const list = cards.filter((o) => o.item.status === s.id);
          return (
            <section
              key={s.id}
              aria-label={s.label}
              onDragOver={(e) => { if (e.dataTransfer.types.includes("text/x-calendar-board")) { e.preventDefault(); setOver(s.id); } }}
              onDragLeave={() => setOver((v) => (v === s.id ? null : v))}
              onDrop={(e) => {
                setOver(null);
                const o = cards.find((x) => x.key === e.dataTransfer.getData("text/x-calendar-board"));
                if (o && o.item.status !== s.id) p.onStatus(o, s.id);
              }}
              className={`flex w-[264px] shrink-0 flex-col rounded-[12px] border p-2 transition-colors duration-150 ${over === s.id ? "border-brand bg-brand-50" : "border-line bg-surface-2"}`}
            >
              <h3 className="mb-2 flex items-center justify-between px-1.5 pt-0.5">
                <StatusPill team={p.team} status={s.id} />
                <span className="text-[12px] tabular-nums text-faint">{list.length}</span>
              </h3>
              <div className="flex min-h-[80px] flex-col gap-2">
                {list.map((o) => {
                  const i = o.item;
                  const color = colorOf(i, p.colorBy);
                  const draggable = p.canEdit(o) || p.env.actor.teams.includes(i.team);
                  return (
                    <article
                      key={o.key}
                      draggable={draggable}
                      onDragStart={(e) => { e.dataTransfer.setData("text/x-calendar-board", o.key); e.dataTransfer.effectAllowed = "move"; }}
                      onClick={() => p.onOpen(o)}
                      className={`group cursor-pointer rounded-[10px] border border-line bg-surface p-2.5 shadow-soft-sm transition-shadow duration-150 hover:shadow-soft ${draggable ? "active:cursor-grabbing" : ""}`}
                    >
                      <div className="mb-1.5 flex items-center gap-1.5">
                        <span className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium" style={{ background: wash(color, 16), color }}>
                          <TypeIcon icon={typeDef(i.type).icon} size={12} /> {typeDef(i.type).label}
                        </span>
                        <PriorityMark priority={i.priority} />
                      </div>
                      <p className="text-[13.5px] font-medium leading-snug">{i.title}</p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className={`text-[12px] ${isOverdue(i, p.today) ? "text-danger" : "text-muted"}`}>
                          {dayLabel(o.date, { day: "numeric", month: "short" })}{i.clientName ? ` · ${i.clientName}` : ""}
                        </span>
                        <AvatarStack ids={i.assigneeIds ?? []} env={p.env} size={20} max={3} />
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- timeline ---------------- */

const DAY_W = 16;

export function TimelineView(p: ViewProps & { from: string; to: string }) {
  const [group, setGroup] = useState<"project" | "client">("project");
  const from = weekStart(p.from);
  const days = diffDays(from, p.to) + 1;
  const weeks = Math.ceil(days / 7);
  const rows = useMemo(() => {
    const map = new Map<string, { label: string; occs: Occ[] }>();
    for (const o of p.occs) {
      const i = o.item;
      const id = group === "project" ? i.projectId || "" : i.clientId || "";
      const label = group === "project" ? i.projectName || (i.projectId ? "Project" : "No project") : i.clientName || (i.clientId ? "Client" : "No client");
      const row = map.get(id) ?? { label, occs: [] };
      row.occs.push(o);
      map.set(id, row);
    }
    return [...map.entries()].sort(([a, x], [b, y]) => (a ? 0 : 1) - (b ? 0 : 1) || x.label.localeCompare(y.label)).map(([id, r]) => {
      // Lanes so bars in one row never overlap.
      const lanes: string[] = [];
      const bars = r.occs.sort(byTime).map((o) => {
        const s = o.date < from ? from : o.date;
        let lane = lanes.findIndex((end) => end < s);
        if (lane < 0) lane = lanes.length;
        lanes[lane] = o.endDate;
        return { o, lane };
      });
      return { id, label: r.label, bars, lanes: Math.max(1, lanes.length) };
    });
  }, [p.occs, group, from]);
  const todayX = diffDays(from, p.today) * DAY_W;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-[13px] text-muted">
        Group by
        <div className="inline-flex rounded-lg border border-line p-0.5">
          {(["project", "client"] as const).map((g) => (
            <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g} className={`h-7 cursor-pointer rounded-md px-2.5 text-[12.5px] font-medium transition-colors duration-150 ${group === g ? "bg-brand-50 text-brand-strong" : "text-muted hover:bg-hover"}`}>
              {g === "project" ? "Project" : "Client"}
            </button>
          ))}
        </div>
      </div>
      <div className="thin-scroll overflow-x-auto rounded-[12px] border border-line bg-surface">
        <div className="relative" style={{ width: 180 + days * DAY_W }}>
          <div className="sticky top-0 z-[3] flex border-b border-line bg-surface-2">
            <div className="sticky left-0 z-[4] w-[180px] shrink-0 border-r border-line bg-surface-2 px-3 py-1.5 text-[11.5px] font-medium uppercase tracking-[0.06em] text-muted">{group === "project" ? "Project" : "Client"}</div>
            {Array.from({ length: weeks }, (_, w) => (
              <div key={w} className="shrink-0 border-r border-line px-1.5 py-1.5 text-[11.5px] text-muted" style={{ width: 7 * DAY_W }}>
                {dayLabel(addDaysTo(from, w * 7), { day: "numeric", month: "short" })}
              </div>
            ))}
          </div>
          {rows.length === 0 && <p className="px-4 py-10 text-center text-[14px] text-muted">Nothing scheduled in this range.</p>}
          {rows.map((r) => (
            <div key={r.id || "none"} className="flex border-b border-line last:border-b-0">
              <div className="sticky left-0 z-[2] w-[180px] shrink-0 truncate border-r border-line bg-surface px-3 py-2 text-[13px] font-medium" title={r.label}>{r.label}</div>
              <div className="relative shrink-0" style={{ width: days * DAY_W, height: r.lanes * 28 + 12, backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${7 * DAY_W - 1}px, var(--line) ${7 * DAY_W - 1}px, var(--line) ${7 * DAY_W}px)` }}>
                {r.bars.map(({ o, lane }) => {
                  const s = o.date < from ? from : o.date;
                  const e = o.endDate > p.to ? p.to : o.endDate;
                  const color = colorOf(o.item, p.colorBy);
                  return (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => p.onOpen(o)}
                      title={`${o.item.title} · ${TEAM_LABEL[o.item.team]} · ${dayLabel(o.date)}${o.endDate !== o.date ? ` – ${dayLabel(o.endDate)}` : ""}`}
                      className={`absolute flex h-6 cursor-pointer items-center gap-1 overflow-hidden rounded-md border-l-[3px] px-1.5 text-[11.5px] font-medium text-fg transition-[filter] duration-150 hover:brightness-95 dark:hover:brightness-110 ${isClosed(o.item.status) ? "opacity-65" : ""}`}
                      style={{ left: diffDays(from, s) * DAY_W + 1, width: Math.max(DAY_W, (diffDays(s, e) + 1) * DAY_W - 2), top: 6 + lane * 28, background: wash(color, 18), borderLeftColor: color }}
                    >
                      <span className="truncate">{o.item.title}</span>
                    </button>
                  );
                })}
                {todayX >= 0 && todayX <= days * DAY_W && <div className="pointer-events-none absolute inset-y-0 z-[1] w-0 border-l-2 border-danger/70" style={{ left: todayX + DAY_W / 2 }} />}
              </div>
            </div>
          ))}
          {todayX >= 0 && todayX <= days * DAY_W && (
            <span className="pointer-events-none absolute top-0 z-[5] -translate-x-1/2 rounded-b-md bg-danger px-1.5 text-[10px] font-semibold text-white" style={{ left: 180 + todayX + DAY_W / 2 }}>Today</span>
          )}
        </div>
      </div>
    </div>
  );
}
