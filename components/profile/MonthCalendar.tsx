"use client";

import { AnimatePresence, domMax, LazyMotion, m as motion } from "framer-motion";
import { useEffect, useMemo } from "react";
import { monthGrid, monthLabel, monthOf, shiftMonth, type Month } from "@/lib/analytics";
import { formatDay, localDate } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const EASE = [0.25, 0.1, 0.25, 1] as const;

export interface DayCell {
  level: 0 | 1 | 2 | 3 | 4;
  markers?: React.ReactNode;
  /** Screen-reader summary of the day. */
  label?: string;
}

export function MonthCalendar({
  month,
  onMonth,
  cells,
  loading,
  selected,
  onSelect,
  legend,
  detail,
  empty,
}: {
  month: Month;
  onMonth: (m: Month) => void;
  cells: Map<string, DayCell>;
  loading: boolean;
  selected: string | null;
  onSelect: (d: string | null) => void;
  legend?: React.ReactNode;
  /** Content for the selected day. */
  detail: React.ReactNode;
  empty: boolean;
}) {
  const weeks = useMemo(() => monthGrid(month), [month]);
  const today = localDate();
  const current = monthOf();
  const isCurrent = month.year === current.year && month.month === current.month;
  const future = month.year > current.year || (month.year === current.year && month.month > current.month);

  // Close the bottom sheet with Escape.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onSelect(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, onSelect]);

  const move = (from: string, days: number) => {
    const [y, m, d] = from.split("-").map(Number);
    const next = localDate(new Date(y, m - 1, d + days));
    const nm = monthOf(new Date(y, m - 1, d + days));
    if (nm.month !== month.month || nm.year !== month.year) onMonth(nm);
    onSelect(next);
    requestAnimationFrame(() => document.getElementById(`day-${next}`)?.focus());
  };

  return (
    <LazyMotion features={domMax}><div className="grid gap-8 lg:grid-cols-[1fr_300px] lg:gap-10">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <AnimatePresence mode="wait" initial={false}>
            <motion.h3
              key={`${month.year}-${month.month}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="text-[15px] font-medium"
              aria-live="polite"
            >
              {monthLabel(month)}
            </motion.h3>
          </AnimatePresence>
          <div className="flex items-center gap-1">
            <button className="btn btn-sm" onClick={() => onMonth(current)} disabled={isCurrent}>
              Today
            </button>
            <button className="btn btn-ghost btn-sm w-8 px-0" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month">
              ‹
            </button>
            <button className="btn btn-ghost btn-sm w-8 px-0" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month">
              ›
            </button>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-lg border border-line bg-surface">
          <div className="grid grid-cols-7 border-b border-line">
            {WEEKDAYS.map((d, i) => (
              <span key={d} className={`label py-2 text-center text-[10px] ${i >= 5 ? "text-faint" : ""}`}>
                <span className="sm:hidden">{d[0]}</span>
                <span className="hidden sm:inline">{d}</span>
              </span>
            ))}
          </div>
          <div role="grid" aria-label={monthLabel(month)}>
            {weeks.map((w, wi) => (
              <div key={wi} role="row" className="grid grid-cols-7 border-b border-line last:border-b-0">
                {w.map((date, di) => {
                  if (!date) return <span key={di} role="gridcell" className="aspect-square border-r border-line bg-bg/40 last:border-r-0 sm:aspect-[1.15]" />;
                  const cell = cells.get(date);
                  const isToday = date === today;
                  const sel = date === selected;
                  const after = date > today;
                  return (
                    <button
                      key={date}
                      id={`day-${date}`}
                      role="gridcell"
                      aria-selected={sel}
                      aria-label={`${formatDay(date)}${cell?.label ? `: ${cell.label}` : ""}`}
                      onClick={() => onSelect(sel ? null : date)}
                      onKeyDown={(e) => {
                        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
                        if (step) {
                          e.preventDefault();
                          move(date, step);
                        }
                      }}
                      className={`relative flex aspect-square cursor-pointer flex-col items-start justify-between border-r border-line p-1.5 text-left transition-colors duration-200 last:border-r-0 sm:aspect-[1.15] sm:p-2 ${
                        loading ? "" : `heat-${cell?.level ?? 0}`
                      } ${sel ? "outline outline-1 -outline-offset-1 outline-accent" : "hover:bg-hover/60"}`}
                    >
                      {loading && <span className="absolute inset-1 animate-pulse rounded bg-hover/80" />}
                      <span
                        className={`relative inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11.5px] leading-none sm:text-[12px] ${
                          isToday ? "bg-fg text-bg" : after ? "text-faint" : di >= 5 ? "text-muted" : "text-fg"
                        }`}
                      >
                        {Number(date.slice(8))}
                      </span>
                      {!loading && cell?.markers && (
                        <span className="relative flex w-full flex-wrap items-center gap-0.5 text-[9.5px] leading-none text-accent sm:gap-1 sm:text-[10.5px]">
                          {cell.markers}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <AnimatePresence>
            {!loading && empty && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center"
              >
                <span className="rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] text-muted">
                  {future ? "This month hasn’t started yet" : "No activity yet this month"}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {legend && <div className="meta mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">{legend}</div>}
      </div>

      {/* Side panel (desktop) */}
      <aside className="hidden lg:block" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={selected ?? "none"}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -4 }}
            transition={{ duration: 0.22, ease: EASE }}
            className="lg:sticky lg:top-20"
          >
            {selected ? (
              <DayPanel date={selected} onClose={() => onSelect(null)}>
                {detail}
              </DayPanel>
            ) : (
              <div className="border-t border-line pt-4">
                <p className="label mb-2">Day details</p>
                <p className="meta">Pick a day to see what happened.</p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </aside>

      {/* Bottom sheet (phones / tablets) */}
      <AnimatePresence>
        {selected && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end bg-black/20 lg:hidden dark:bg-black/50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onMouseDown={(e) => e.target === e.currentTarget && onSelect(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`Details for ${formatDay(selected)}`}
              className="max-h-[75dvh] w-full overflow-y-auto rounded-t-xl border border-line bg-surface px-5 pb-8 pt-3"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              transition={{ duration: 0.26, ease: EASE }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => info.offset.y > 80 && onSelect(null)}
            >
              <span className="mx-auto mb-3 block h-1 w-9 rounded-full bg-line" aria-hidden />
              <DayPanel date={selected} onClose={() => onSelect(null)}>
                {detail}
              </DayPanel>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div></LazyMotion>
  );
}

function DayPanel({ date, onClose, children }: { date: string; onClose: () => void; children: React.ReactNode }) {
  const [y, m, d] = date.split("-").map(Number);
  return (
    <div>
      <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
        <div>
          <p className="label">{formatDay(date)}</p>
          <p className="mt-1 text-[15px]">
            {new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>
        <button className="btn btn-ghost btn-sm -mr-2" onClick={onClose} aria-label="Close day details">
          ×
        </button>
      </div>
      <div className="pt-3">{children}</div>
    </div>
  );
}

/** One line in the day panel. */
export function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="min-w-0 text-right text-[14px]">{value}</span>
    </div>
  );
}

export function SummaryCards({ items, loading }: { items: { label: string; value: React.ReactNode; sub?: string }[]; loading: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3 lg:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="bg-surface px-4 py-4">
          <p className="label text-[10.5px]">{it.label}</p>
          {loading ? (
            <span className="mt-2.5 block h-[22px] w-14 animate-pulse rounded bg-hover" />
          ) : (
            <p className="mt-2 text-[22px] leading-none tracking-[-0.01em]">{it.value}</p>
          )}
          {it.sub && !loading && <p className="mt-1.5 text-[12px] text-muted">{it.sub}</p>}
        </div>
      ))}
    </div>
  );
}
