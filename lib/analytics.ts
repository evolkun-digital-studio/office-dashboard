import { addDays, localDate, tsMillis } from "@/lib/utils";
import type { Activity, Call, DailyUpdate, Message, Task } from "@/types";

/* ---------------- calendar helpers ---------------- */

export interface Month {
  year: number;
  month: number; // 0–11
}

export function monthOf(d = new Date()): Month {
  return { year: d.getFullYear(), month: d.getMonth() };
}

export function shiftMonth(m: Month, n: number): Month {
  const d = new Date(m.year, m.month + n, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** First/last local date of the month (YYYY-MM-DD) and the [start, end) instants. */
export function monthRange(m: Month) {
  const startAt = new Date(m.year, m.month, 1);
  const endAt = new Date(m.year, m.month + 1, 1);
  return {
    first: localDate(startAt),
    last: localDate(new Date(m.year, m.month + 1, 0)),
    startAt,
    endAt,
    key: `${m.year}-${String(m.month + 1).padStart(2, "0")}`,
  };
}

export function monthLabel(m: Month) {
  return new Date(m.year, m.month, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/** Weeks (Mon → Sun) covering the month; days outside it are null. */
export function monthGrid(m: Month): (string | null)[][] {
  const first = new Date(m.year, m.month, 1);
  const days = new Date(m.year, m.month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(localDate(new Date(m.year, m.month, d)));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function isWorkingDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return wd !== 0 && wd !== 6;
}

/** Working days (Mon–Fri) of the month up to and including today. */
export function workingDaysSoFar(m: Month, today = localDate()) {
  const { first, last } = monthRange(m);
  let n = 0;
  for (let d = first; d <= last && d <= today; d = addDays(d, 1)) if (isWorkingDay(d)) n++;
  return n;
}

/**
 * Consecutive working days with a daily update, ending today — or yesterday's working
 * day if today's isn't in yet (the day isn't over). Weekends never break a streak.
 */
export function updateStreak(dates: Set<string>, today = localDate()) {
  let d = today;
  if (!dates.has(d)) d = addDays(d, -1);
  let n = 0;
  for (let guard = 0; guard < 800; guard++) {
    if (!isWorkingDay(d)) {
      if (dates.has(d)) n++; // weekend bonus, never a break
      d = addDays(d, -1);
      continue;
    }
    if (!dates.has(d)) break;
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** 0–4 intensity relative to the month's busiest day. */
export function heat(value: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (!value || !max) return 0;
  const r = value / max;
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1;
}

/* ---------------- formatting ---------------- */

export function fmtHours(minutes: number) {
  if (!minutes) return "0 h";
  if (minutes < 60) return `${minutes} min`;
  const h = minutes / 60;
  return `${h >= 10 ? Math.round(h) : Math.round(h * 10) / 10} h`;
}

export function fmtDuration(ms: number | null) {
  if (ms === null || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60 ? `${m % 60} min` : ""}`.trim();
  return `${Math.round(h / 24)} d`;
}

/** Minutes after local midnight → "9:05 AM" (in the viewer's locale). */
export function fmtClock(minutes: number | null) {
  if (minutes === null) return "—";
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60), Math.round(minutes % 60));
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function minutesOfDay(ms: number) {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

const inMonth = (ms: number, startAt: Date, endAt: Date) => ms >= startAt.getTime() && ms < endAt.getTime();

/* ---------------- per-role aggregates ---------------- */

export interface DayStat {
  activeMinutes: number;
  firstSeen: number | null; // ms
  lastSeen: number | null;
  messages: number;
  update: boolean;
  tasksDone: number;
  calls: number;
  /** Admin view of their own month. */
  callsMade?: number;
  updatesReceived?: number;
  /** Client view. */
  clientMessages?: number;
  teamMessages?: number;
}

const blank = (): DayStat => ({
  activeMinutes: 0,
  firstSeen: null,
  lastSeen: null,
  messages: 0,
  update: false,
  tasksDone: 0,
  calls: 0,
});

function dayMap(m: Month) {
  const map = new Map<string, DayStat>();
  monthGrid(m)
    .flat()
    .forEach((d) => d && map.set(d, blank()));
  return map;
}

function addActivity(map: Map<string, DayStat>, activity: Activity[]) {
  for (const a of activity) {
    const s = map.get(a.date);
    if (!s) continue;
    s.activeMinutes += a.activeMinutes ?? 0;
    s.messages += a.messagesSent ?? 0;
    s.firstSeen = a.firstSeenAt ? tsMillis(a.firstSeenAt) : s.firstSeen;
    s.lastSeen = a.lastSeenAt ? tsMillis(a.lastSeenAt) : s.lastSeen;
  }
}

export function employeeMonth(
  m: Month,
  data: { activity: Activity[]; updates: DailyUpdate[]; tasks: Task[]; calls: Call[] },
  today = localDate(),
) {
  const { first, last, startAt, endAt } = monthRange(m);
  const days = dayMap(m);
  addActivity(days, data.activity);

  const updateDates = new Set(data.updates.map((u) => u.date));
  updateDates.forEach((d) => {
    const s = days.get(d);
    if (s) s.update = true;
  });

  const completed = data.tasks.filter((t) => t.status === "done" && t.completedAt && inMonth(tsMillis(t.completedAt), startAt, endAt));
  completed.forEach((t) => {
    const s = days.get(localDate(t.completedAt!.toDate()));
    if (s) s.tasksDone++;
  });

  // Overdue: due this month (up to today) and not finished by the due date.
  const overdue = data.tasks.filter((t) => {
    if (!t.dueDate || t.dueDate < first || t.dueDate > last || t.dueDate >= today) return false;
    if (t.status !== "done") return true;
    return !!t.completedAt && localDate(t.completedAt.toDate()) > t.dueDate;
  }).length;

  const responses: number[] = [];
  data.calls.forEach((c) => {
    if (!c.calledAt) return;
    const s = days.get(localDate(c.calledAt.toDate()));
    if (s) s.calls++;
    if (c.status === "acknowledged" && c.acknowledgedAt) responses.push(tsMillis(c.acknowledgedAt) - tsMillis(c.calledAt));
  });

  const active = [...days.values()].filter((d) => d.activeMinutes > 0);
  const starts = active.filter((d) => d.firstSeen).map((d) => minutesOfDay(d.firstSeen!));
  const monthUpdates = [...updateDates].filter((d) => d >= first && d <= last).length;

  return {
    days,
    summary: {
      daysActive: active.length,
      activeMinutes: active.reduce((a, d) => a + d.activeMinutes, 0),
      avgStart: avg(starts),
      updates: monthUpdates,
      workingDays: workingDaysSoFar(m, today),
      streak: updateStreak(updateDates, today),
      tasksCompleted: completed.length,
      overdue,
      callsReceived: data.calls.length,
      avgResponseMs: avg(responses),
      messagesSent: [...days.values()].reduce((a, d) => a + d.messages, 0),
    },
  };
}

export function adminMonth(
  m: Month,
  me: string,
  data: { activity: Activity[]; tasks: Task[]; callsMade: Call[]; updates: DailyUpdate[] },
) {
  const { startAt, endAt } = monthRange(m);
  const days = dayMap(m);
  addActivity(days, data.activity);

  data.callsMade.forEach((c) => {
    if (!c.calledAt) return;
    const s = days.get(localDate(c.calledAt.toDate()));
    if (s) s.callsMade = (s.callsMade ?? 0) + 1;
  });
  const teamDone = data.tasks.filter((t) => t.status === "done" && t.completedAt && inMonth(tsMillis(t.completedAt), startAt, endAt));
  teamDone.forEach((t) => {
    const s = days.get(localDate(t.completedAt!.toDate()));
    if (s) s.tasksDone++;
  });
  data.updates.forEach((u) => {
    const s = days.get(u.date);
    if (s) s.updatesReceived = (s.updatesReceived ?? 0) + 1;
  });
  const assigned = data.tasks.filter((t) => t.assignedBy === me && t.createdAt && inMonth(tsMillis(t.createdAt), startAt, endAt));

  return {
    days,
    summary: {
      callsMade: data.callsMade.length,
      tasksAssigned: assigned.length,
      teamCompleted: teamDone.length,
      updatesReceived: data.updates.length,
      messagesSent: [...days.values()].reduce((a, d) => a + d.messages, 0),
      activeMinutes: [...days.values()].reduce((a, d) => a + d.activeMinutes, 0),
    },
  };
}

export function clientMonth(m: Month, me: string, messages: Message[], projectStart: number | null, now = Date.now()) {
  const days = dayMap(m);
  const sorted = [...messages].filter((x) => x.createdAt).sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
  const replies: number[] = [];
  let waitingSince: number | null = null;
  for (const msg of sorted) {
    const t = tsMillis(msg.createdAt);
    const s = days.get(localDate(new Date(t)));
    const mine = msg.senderId === me;
    if (s) {
      if (mine) s.clientMessages = (s.clientMessages ?? 0) + 1;
      else s.teamMessages = (s.teamMessages ?? 0) + 1;
      s.messages++;
    }
    if (mine) {
      if (waitingSince === null) waitingSince = t;
    } else if (waitingSince !== null) {
      replies.push(t - waitingSince);
      waitingSince = null;
    }
  }
  const list = [...days.values()];
  return {
    days,
    summary: {
      messages: sorted.length,
      sent: list.reduce((a, d) => a + (d.clientMessages ?? 0), 0),
      daysReplied: list.filter((d) => (d.teamMessages ?? 0) > 0).length,
      avgFirstReplyMs: avg(replies),
      projectAgeDays: projectStart ? Math.max(0, Math.floor((now - projectStart) / 86_400_000)) : null,
    },
  };
}
