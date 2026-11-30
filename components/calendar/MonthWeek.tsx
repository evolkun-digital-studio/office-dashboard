"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Popover } from "@/components/layout/Popover";
import { IconPlus } from "@/components/ui/icons";
import {
  addDaysTo,
  addMinutes,
  daysInMonth,
  diffDays,
  isClosed,
  minutesOf,
  monthStart,
  typeDef,
  weekStart,
  type CalendarItem,
  type Occurrence,
} from "@/lib/calendar";
import { colorOf, dayLabel, timeLabel, wash, type CalendarEnv, type ColorBy } from "./shared";
import { TypeIcon } from "./TypeIcon";

export type Occ = Occurrence<CalendarItem>;
export interface MovePatch { date: string; time?: string; endTime?: string; allDay?: boolean }

export interface ViewProps {
  occs: Occ[];
  env: CalendarEnv;
  colorBy: ColorBy;
  today: string;
  holidays: Map<string, string[]>;
  onOpen: (o: Occ) => void;
  onMove?: (o: Occ, patch: MovePatch) => void;
  onAdd?: (date: string, at: { x: number; y: number }, time?: string) => void;
  canEdit: (o: Occ) => boolean;
}

const DRAG_TYPE = "text/x-calendar";
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const byTime = (a: Occ, b: Occ) =>
  a.date.localeCompare(b.date) || Number(!a.item.allDay) - Number(!b.item.allDay) || (a.item.time || "").localeCompare(b.item.time || "") || a.item.title.localeCompare(b.item.title);

export function occsOn(occs: Occ[], date: string) {
  return occs.filter((o) => o.date <= date && o.endDate >= date).sort(byTime);
}

/** Compact chip: coloured left bar, type icon, time, title. */
export function Chip({ o, colorBy, onOpen, draggable, compact, onDay }: { o: Occ; colorBy: ColorBy; onOpen: (o: Occ) => void; draggable: boolean; compact?: boolean; onDay?: string }) {
  const i = o.item;
  const color = colorOf(i, colorBy);
  const continued = onDay && onDay !== o.date;
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, o.key);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={(e) => { e.stopPropagation(); onOpen(o); }}
      title={`${i.title}${i.time && !i.allDay ? ` · ${timeLabel(i.time)}` : ""}`}
      className={`group/chip flex w-full min-w-0 cursor-pointer items-center gap-1 rounded-[6px] border-l-[3px] px-1.5 text-left text-[12px] leading-[20px] text-fg transition-[filter,transform] duration-150 hover:brightness-[0.97] active:scale-[0.99] dark:hover:brightness-110 ${isClosed(i.status) ? "opacity-65" : ""} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={{ background: wash(color, 13), borderLeftColor: color }}
    >
      <span style={{ color }} className="flex"><TypeIcon icon={typeDef(i.type).icon} size={12} /></span>
      {!compact && i.time && !i.allDay && !continued && <span className="shrink-0 text-[11px] tabular-nums text-muted">{timeLabel(i.time)}</span>}
      <span className={`truncate ${i.status === "cancelled" ? "line-through" : ""}`}>{continued ? `↳ ${i.title}` : i.title}</span>
    </button>
  );
}

function useDropTarget(onDrop: (key: string, e: React.DragEvent) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        const key = e.dataTransfer.getData(DRAG_TYPE);
        if (key) { e.preventDefault(); onDrop(key, e); }
      },
    },
  };
}

/* ---------------- month ---------------- */

export function MonthView(p: ViewProps & { cursor: string; mobile: boolean; onDay?: (date: string) => void; maxChips?: number }) {
  const first = monthStart(p.cursor);
  const start = weekStart(first);
  const [y, m] = first.split("-").map(Number);
  const weeks = Math.ceil((diffDays(start, first) + daysInMonth(y, m)) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDaysTo(start, i));
  const max = p.maxChips ?? 3;
  return (
    <div className="overflow-hidden rounded-[12px] border border-line bg-surface">
      <div className="grid grid-cols-7 border-b border-line bg-surface-2">
        {WEEKDAYS.map((d, i) => (
          <div key={d} className={`px-2 py-1.5 text-[11.5px] font-medium uppercase tracking-[0.06em] ${i >= 5 ? "text-faint" : "text-muted"}`}>{p.mobile ? d[0] : d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7" style={{ gridAutoRows: p.mobile ? "minmax(58px, 1fr)" : "minmax(118px, 1fr)" }}>
        {days.map((d, i) => (
          <MonthCell key={d} {...p} date={d} inMonth={d.slice(0, 7) === first.slice(0, 7)} weekend={i % 7 >= 5} max={max} lastCol={i % 7 === 6} lastRow={i >= days.length - 7} />
        ))}
      </div>
    </div>
  );
}

function MonthCell(p: ViewProps & { date: string; inMonth: boolean; weekend: boolean; mobile: boolean; max: number; lastCol: boolean; lastRow: boolean; onDay?: (date: string) => void }) {
  const items = useMemo(() => occsOn(p.occs, p.date), [p.occs, p.date]);
  const [more, setMore] = useState(false);
  const isToday = p.date === p.today;
  const holiday = p.holidays.get(p.date);
  const drop = useDropTarget((key) => {
    const o = p.occs.find((x) => x.key === key);
    if (o && o.date !== p.date) p.onMove?.(o, { date: p.date });
  });
  const shown = items.slice(0, items.length > p.max ? p.max - 1 : p.max);
  const hidden = items.length - shown.length;
  const num = Number(p.date.slice(8));
  const bg = drop.over ? "bg-brand-50" : p.weekend ? "bg-surface-2/70 dark:bg-surface-2/50" : "";

  if (p.mobile) {
    return (
      <button
        type="button"
        onClick={() => p.onDay?.(p.date)}
        className={`flex cursor-pointer flex-col items-center gap-1 border-line pt-1.5 ${p.lastCol ? "" : "border-r"} ${p.lastRow ? "" : "border-b"} ${bg} ${p.inMonth ? "" : "opacity-45"}`}
        aria-label={`${dayLabel(p.date, { weekday: "long", day: "numeric", month: "long" })}, ${items.length} item${items.length === 1 ? "" : "s"}${holiday ? `, ${holiday.join(", ")}` : ""}`}
      >
        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[13px] ${isToday ? "bg-brand-strong font-semibold text-white dark:text-[#06121f]" : holiday ? "text-faint" : ""}`}>{num}</span>
        <span className="flex flex-wrap justify-center gap-[3px] px-1">
          {items.slice(0, 4).map((o) => <span key={o.key} className="h-[6px] w-[6px] rounded-full" style={{ background: colorOf(o.item, p.colorBy) }} />)}
          {holiday && !items.length && <span className="h-[6px] w-[6px] rounded-full bg-line" />}
        </span>
      </button>
    );
  }

  return (
    <div
      {...drop.props}
      className={`group/cell relative flex min-w-0 flex-col gap-[3px] border-line p-1.5 transition-colors duration-150 ${p.lastCol ? "" : "border-r"} ${p.lastRow ? "" : "border-b"} ${bg}`}
    >
      <div className="relative flex items-center justify-between gap-1">
        <span className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12.5px] tabular-nums ${isToday ? "bg-brand-strong font-semibold text-white dark:text-[#06121f]" : p.inMonth ? "text-fg" : "text-faint"}`}>
          {num === 1 ? dayLabel(p.date, { day: "numeric", month: "short" }) : num}
        </span>
        {p.onAdd && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); p.onAdd!(p.date, { x: e.clientX, y: e.clientY }); }}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted opacity-0 transition-opacity duration-150 hover:bg-hover hover:text-fg focus-visible:opacity-100 group-hover/cell:opacity-100"
            aria-label={`Add an item on ${dayLabel(p.date)}`}
          >
            <IconPlus size={14} />
          </button>
        )}
      </div>
      {holiday && <p className="relative truncate rounded-[5px] bg-hover px-1.5 text-[11px] leading-[18px] text-faint" title={holiday.join(", ")}>{holiday.join(", ")}</p>}
      <div className={`relative flex min-w-0 flex-col gap-[3px] ${p.inMonth ? "" : "opacity-55"}`}>
        {shown.map((o) => <Chip key={o.key} o={o} colorBy={p.colorBy} onOpen={p.onOpen} draggable={!!p.onMove && p.canEdit(o)} onDay={p.date} />)}
        {hidden > 0 && (
          <div className="relative">
            <button type="button" data-popover-trigger onClick={(e) => { e.stopPropagation(); setMore((v) => !v); }} className="cursor-pointer rounded-md px-1.5 text-left text-[12px] font-medium leading-[20px] text-brand-strong hover:bg-hover">
              +{hidden} more
            </button>
            <Popover open={more} onClose={() => setMore(false)} label={dayLabel(p.date)} className="left-0 top-6 w-[260px]">
              <p className="px-2 pb-1.5 pt-1 text-[13px] font-semibold">{dayLabel(p.date, { weekday: "long", day: "numeric", month: "long" })}</p>
              <div className="flex max-h-[300px] flex-col gap-1 overflow-y-auto p-1">
                {items.map((o) => <Chip key={o.key} o={o} colorBy={p.colorBy} onOpen={(x) => { setMore(false); p.onOpen(x); }} draggable={!!p.onMove && p.canEdit(o)} onDay={p.date} />)}
              </div>
            </Popover>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- week ---------------- */

const START_H = 8, END_H = 22, HOUR = 48;
const yOf = (t: string) => ((Math.max(START_H * 60, Math.min(END_H * 60, minutesOf(t))) - START_H * 60) / 60) * HOUR;
const snap = (mins: number) => Math.round(mins / 15) * 15;
const toTime = (mins: number) => addMinutes("00:00", Math.max(0, Math.min(23 * 60 + 45, mins)));

interface Placed { o: Occ; top: number; height: number; lane: number; lanes: number; end: string }

function layoutDay(occs: Occ[]): Placed[] {
  const timed = occs.filter((o) => !o.item.allDay && o.item.time && o.date === o.endDate).sort((a, b) => a.item.time.localeCompare(b.item.time));
  const placed: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const lanesEnd: number[] = [];
  const flush = () => { const n = Math.max(1, ...cluster.map((c) => c.lane + 1)); cluster.forEach((c) => (c.lanes = n)); cluster = []; lanesEnd.length = 0; };
  for (const o of timed) {
    const end = o.item.endTime && o.item.endTime > o.item.time ? o.item.endTime : addMinutes(o.item.time, 60);
    const s = minutesOf(o.item.time), e = Math.max(minutesOf(end), s + 15);
    if (s >= clusterEnd && cluster.length) flush();
    let lane = lanesEnd.findIndex((x) => x <= s);
    if (lane < 0) lane = lanesEnd.length;
    lanesEnd[lane] = e;
    clusterEnd = Math.max(clusterEnd, e);
    const p = { o, top: yOf(o.item.time), height: Math.max(22, yOf(end) - yOf(o.item.time)), lane, lanes: 1, end };
    cluster.push(p);
    placed.push(p);
  }
  if (cluster.length) flush();
  return placed;
}

export function WeekView(p: ViewProps & { cursor: string }) {
  const start = weekStart(p.cursor);
  const days = Array.from({ length: 7 }, (_, i) => addDaysTo(start, i));
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    scroller.current?.scrollTo({ top: HOUR * 1 });
    return () => clearInterval(t);
  }, []);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const allDay = (d: string) => occsOn(p.occs, d).filter((o) => o.item.allDay || !o.item.time || o.date !== o.endDate);

  return (
    <div className="overflow-hidden rounded-[12px] border border-line bg-surface">
      <div className="grid border-b border-line bg-surface-2" style={{ gridTemplateColumns: "52px repeat(7, minmax(0, 1fr))" }}>
        <div />
        {days.map((d, i) => (
          <div key={d} className={`border-l border-line px-2 py-1.5 ${i >= 5 ? "text-faint" : "text-muted"}`}>
            <span className="text-[11.5px] font-medium uppercase tracking-[0.06em]">{WEEKDAYS[i]}</span>{" "}
            <span className={`ml-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[13px] tabular-nums ${d === p.today ? "bg-brand-strong font-semibold text-white dark:text-[#06121f]" : "text-fg"}`}>{Number(d.slice(8))}</span>
          </div>
        ))}
      </div>
      {/* all-day row */}
      <div className="grid border-b border-line" style={{ gridTemplateColumns: "52px repeat(7, minmax(0, 1fr))" }}>
        <div className="px-1.5 py-1.5 text-right text-[10.5px] leading-tight text-faint">All day</div>
        {days.map((d, i) => <AllDayCell key={d} {...p} date={d} weekend={i >= 5} items={allDay(d)} />)}
      </div>
      <div ref={scroller} className="thin-scroll relative max-h-[min(66dvh,640px)] overflow-y-auto">
        <div className="grid" style={{ gridTemplateColumns: "52px repeat(7, minmax(0, 1fr))", height: (END_H - START_H) * HOUR }}>
          <div className="relative">
            {Array.from({ length: END_H - START_H }, (_, h) => (
              <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[10.5px] tabular-nums text-faint" style={{ top: h * HOUR }}>{h ? timeLabel(`${String(START_H + h).padStart(2, "0")}:00`) : ""}</span>
            ))}
          </div>
          {days.map((d, i) => (
            <TimeColumn key={d} {...p} date={d} weekend={i >= 5} nowTop={d === p.today && nowMins >= START_H * 60 && nowMins <= END_H * 60 ? ((nowMins - START_H * 60) / 60) * HOUR : null} />
          ))}
        </div>
      </div>
    </div>
  );
}

function AllDayCell(p: ViewProps & { date: string; weekend: boolean; items: Occ[] }) {
  const drop = useDropTarget((key) => {
    const o = p.occs.find((x) => x.key === key);
    if (o && (o.date !== p.date || !o.item.allDay)) p.onMove?.(o, { date: p.date, allDay: true });
  });
  const holiday = p.holidays.get(p.date);
  return (
    <div {...drop.props} className={`flex min-h-[34px] min-w-0 flex-col gap-[3px] border-l border-line p-1 ${drop.over ? "bg-brand-50" : p.weekend ? "bg-surface-2/70 dark:bg-surface-2/50" : ""}`}>
      {holiday && <p className="truncate rounded-[5px] bg-hover px-1.5 text-[11px] leading-[18px] text-faint">{holiday.join(", ")}</p>}
      {p.items.map((o) => <Chip key={o.key} o={o} colorBy={p.colorBy} onOpen={p.onOpen} draggable={!!p.onMove && p.canEdit(o)} onDay={p.date} />)}
    </div>
  );
}

function TimeColumn(p: ViewProps & { date: string; weekend: boolean; nowTop: number | null }) {
  const col = useRef<HTMLDivElement>(null);
  const placed = useMemo(() => layoutDay(occsOn(p.occs, p.date)), [p.occs, p.date]);
  const [resize, setResize] = useState<{ key: string; end: string } | null>(null);
  const minsAt = (clientY: number) => {
    const r = col.current!.getBoundingClientRect();
    return snap(START_H * 60 + ((clientY - r.top) / HOUR) * 60);
  };
  const drop = useDropTarget((key, e) => {
    const o = p.occs.find((x) => x.key === key);
    if (!o) return;
    const start = toTime(minsAt(e.clientY - 10));
    const dur = o.item.time && !o.item.allDay ? Math.max(15, minutesOf(o.item.endTime || addMinutes(o.item.time, 60)) - minutesOf(o.item.time)) : 60;
    p.onMove?.(o, { date: p.date, time: start, endTime: addMinutes(start, dur), allDay: false });
  });

  const startResize = (e: React.PointerEvent, pl: Placed) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const startMins = minutesOf(pl.o.item.time);
    let end = pl.end;
    const move = (ev: PointerEvent) => {
      end = toTime(Math.max(startMins + 15, minsAt(ev.clientY)));
      setResize({ key: pl.o.key, end });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setResize(null);
      if (end !== pl.end) p.onMove?.(pl.o, { date: pl.o.date, time: pl.o.item.time, endTime: end, allDay: false });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  return (
    <div
      ref={col}
      {...drop.props}
      onClick={(e) => {
        if (!p.onAdd || e.target !== col.current) return;
        p.onAdd(p.date, { x: e.clientX, y: e.clientY }, toTime(Math.floor(minsAt(e.clientY) / 30) * 30));
      }}
      className={`relative border-l border-line ${drop.over ? "bg-brand-50/60" : p.weekend ? "bg-surface-2/70 dark:bg-surface-2/50" : ""}`}
      style={{ backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR - 1}px, var(--line) ${HOUR - 1}px, var(--line) ${HOUR}px)` }}
    >
      {p.nowTop !== null && (
        <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: p.nowTop }}>
          <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-danger" />
        </div>
      )}
      {placed.map((pl) => {
        const i = pl.o.item;
        const color = colorOf(i, p.colorBy);
        const end = resize?.key === pl.o.key ? resize.end : pl.end;
        const height = Math.max(22, yOf(end) - yOf(i.time));
        const editable = !!p.onMove && p.canEdit(pl.o);
        return (
          <div
            key={pl.o.key}
            draggable={editable}
            onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, pl.o.key); e.dataTransfer.effectAllowed = "move"; }}
            onClick={(e) => { e.stopPropagation(); p.onOpen(pl.o); }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && p.onOpen(pl.o)}
            className={`absolute z-[1] cursor-pointer overflow-hidden rounded-[7px] border-l-[3px] px-1.5 py-0.5 text-[11.5px] leading-tight shadow-soft-sm transition-shadow duration-150 hover:shadow-soft ${isClosed(i.status) ? "opacity-70" : ""}`}
            style={{ top: pl.top, height, left: `calc(${(pl.lane / pl.lanes) * 100}% + 2px)`, width: `calc(${100 / pl.lanes}% - 4px)`, background: wash(color, 16), borderLeftColor: color }}
          >
            <p className="truncate font-medium text-fg">{i.title}</p>
            {height > 34 && <p className="truncate tabular-nums text-muted">{timeLabel(i.time)} – {timeLabel(end)}</p>}
            {editable && (
              <span
                onPointerDown={(e) => startResize(e, pl)}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
                aria-label="Drag to change duration"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
