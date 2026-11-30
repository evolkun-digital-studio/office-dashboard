"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar } from "@/components/chat/People";
import {
  adminMonth,
  clientMonth,
  employeeMonth,
  fmtClock,
  fmtDuration,
  fmtHours,
  heat,
  monthOf,
  monthRange,
  type DayStat,
  type Month,
} from "@/lib/analytics";
import {
  useActivityRange,
  useAllTasks,
  useCallsRange,
  useDailyUpdatesOf,
  useDailyUpdatesRange,
  useDoc,
  useRoomMessagesRange,
  useTasksOf,
  useUsers,
} from "@/lib/firebase/hooks";
import { localDate, tsMillis } from "@/lib/utils";
import type { AppUser, Client, DailyUpdate, Task } from "@/types";
import { DetailRow, MonthCalendar, SummaryCards, type DayCell } from "./MonthCalendar";

const time = (ms: number | null) => (ms ? new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "—");

/** Monthly calendar analytics on the profile page. */
export function ProfileAnalytics() {
  const { role, uid } = useSession();
  const [month, setMonth] = useState<Month>(() => monthOf());
  const [selected, setSelected] = useState<string | null>(null);
  const changeMonth = (m: Month) => {
    setMonth(m);
    setSelected(null);
  };
  const common = { month, onMonth: changeMonth, selected, onSelect: setSelected };

  return (
    <section id="activity" aria-labelledby="activity-h" className="reveal mt-16 scroll-mt-24">
      {role === "admin" ? (
        <AdminSection {...common} me={uid} />
      ) : (
        <>
          <SectionTitle title={role === "client" ? "Project activity" : "Your month"} />
          {role === "client" ? <ClientAnalytics {...common} uid={uid} /> : <EmployeeAnalytics {...common} uid={uid} />}
        </>
      )}
    </section>
  );
}

interface CalProps {
  month: Month;
  onMonth: (m: Month) => void;
  selected: string | null;
  onSelect: (d: string | null) => void;
}

function SectionTitle({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id="activity-h" className="label">
          Activity
        </h2>
        <p className="mt-2 text-[17px] font-medium">{title}</p>
      </div>
      {right}
    </div>
  );
}

/* ---------------- admin: own month, or any employee's ---------------- */

function AdminSection(props: CalProps & { me: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { data: users } = useUsers();
  const employees = useMemo(() => users.filter((u) => u.role === "employee" && u.status !== "removed"), [users]);
  const viewing = params.get("u");
  const person = viewing ? employees.find((e) => e.id === viewing) : undefined;

  const pick = (id: string) => {
    props.onSelect(null);
    router.replace(id ? `${pathname}?u=${encodeURIComponent(id)}#activity` : `${pathname}#activity`, { scroll: false });
  };

  const selector = (
    <label className="flex items-center gap-2">
      <span className="label hidden sm:inline">View</span>
      <select className="input h-9 w-auto min-w-[200px]" value={person ? person.id : ""} onChange={(e) => pick(e.target.value)}>
        <option value="">My activity</option>
        {employees.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
            {e.status === "banned" ? " (banned)" : ""}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <SectionTitle
        title={person ? `${person.name.split(" ")[0]}’s month` : "Your month"}
        right={selector}
      />
      {person ? (
        <>
          <div className="mb-5 flex items-center gap-3">
            <PersonAvatar person={person} size={36} />
            <div className="min-w-0">
              <p className="truncate text-[14.5px]">{person.name}</p>
              <p className="meta truncate">{person.jobRole}</p>
            </div>
          </div>
          <EmployeeAnalytics {...props} uid={person.id} key={person.id} />
        </>
      ) : (
        <AdminAnalytics {...props} people={new Map(users.map((u) => [u.id, u]))} />
      )}
    </>
  );
}

function AdminAnalytics({ me, people, ...cal }: CalProps & { me: string; people: Map<string, AppUser> }) {
  const r = monthRange(cal.month);
  const activity = useActivityRange(me, r.first, r.last);
  const tasks = useAllTasks();
  const calls = useCallsRange("calledBy", me, r.startAt, r.endAt);
  const updates = useDailyUpdatesRange(true, r.first, r.last);
  const loading = activity.loading || tasks.loading || calls.loading || updates.loading;

  const res = useMemo(
    () => adminMonth(cal.month, me, { activity: activity.data, tasks: tasks.data, callsMade: calls.data, updates: updates.data }),
    [cal.month, me, activity.data, tasks.data, calls.data, updates.data],
  );
  const s = res.summary;
  const cells = buildCells(res.days, (d) => d.activeMinutes + (d.callsMade ?? 0) * 5 + d.tasksDone * 5, (d) => (
    <>
      {(d.callsMade ?? 0) > 0 && <Marker kind="call" n={d.callsMade!} />}
      {d.tasksDone > 0 && <Marker kind="task" n={d.tasksDone} />}
      {(d.updatesReceived ?? 0) > 0 && <Marker kind="update" n={d.updatesReceived!} />}
    </>
  ), (d) => `${d.callsMade ?? 0} calls, ${d.tasksDone} tasks done, ${d.updatesReceived ?? 0} updates`);

  const day = cal.selected ? res.days.get(cal.selected) : undefined;
  const dayTasks = cal.selected ? tasksDoneOn(tasks.data, cal.selected) : [];
  const dayUpdates = cal.selected ? updates.data.filter((u) => u.date === cal.selected) : [];

  return (
    <>
      <SummaryCards
        loading={loading}
        items={[
          { label: "Calls made", value: s.callsMade },
          { label: "Tasks assigned", value: s.tasksAssigned },
          { label: "Done by the team", value: s.teamCompleted },
          { label: "Updates received", value: s.updatesReceived },
          { label: "Messages sent", value: s.messagesSent },
          { label: "Active hours", value: fmtHours(s.activeMinutes) },
        ]}
      />
      <div className="mt-6">
        <MonthCalendar
          {...cal}
          cells={cells}
          loading={loading}
          empty={!s.callsMade && !s.teamCompleted && !s.updatesReceived && !s.activeMinutes}
          legend={<Legend items={["call", "task", "update"]} labels={{ call: "Calls made", task: "Tasks done by the team", update: "Updates received" }} />}
          detail={
            day && (
              <>
                <DetailRow label="Active" value={fmtHours(day.activeMinutes)} />
                <DetailRow label="Calls made" value={day.callsMade ?? 0} />
                <DetailRow label="Messages sent" value={day.messages} />
                <DayList title="Tasks completed" empty="None" items={dayTasks.map((t) => `${t.title} · ${people.get(t.assignedTo)?.name.split(" ")[0] ?? "?"}`)} />
                <DayList title="Updates received" empty="None" items={dayUpdates.map((u) => people.get(u.employeeId)?.name ?? "Unknown")} />
              </>
            )
          }
        />
      </div>
    </>
  );
}

/* ---------------- employee (or an admin viewing one) ---------------- */

function EmployeeAnalytics({ uid, ...cal }: CalProps & { uid: string }) {
  const r = monthRange(cal.month);
  const activity = useActivityRange(uid, r.first, r.last);
  const updates = useDailyUpdatesOf(uid);
  const tasks = useTasksOf(uid);
  const calls = useCallsRange("employeeId", uid, r.startAt, r.endAt);
  const loading = activity.loading || updates.loading || tasks.loading || calls.loading;

  const res = useMemo(
    () => employeeMonth(cal.month, { activity: activity.data, updates: updates.data, tasks: tasks.data, calls: calls.data }),
    [cal.month, activity.data, updates.data, tasks.data, calls.data],
  );
  const s = res.summary;
  const cells = buildCells(res.days, (d) => d.activeMinutes, (d) => (
    <>
      {d.update && <Marker kind="update" />}
      {d.tasksDone > 0 && <Marker kind="task" n={d.tasksDone} />}
      {d.calls > 0 && <Marker kind="call" n={d.calls} />}
    </>
  ), (d) => `${fmtHours(d.activeMinutes)} active${d.update ? ", update submitted" : ""}, ${d.tasksDone} tasks done, ${d.calls} cabin calls`);

  const day = cal.selected ? res.days.get(cal.selected) : undefined;
  const update: DailyUpdate | undefined = cal.selected ? updates.data.find((u) => u.date === cal.selected) : undefined;
  const dayCalls = cal.selected ? calls.data.filter((c) => c.calledAt && localDate(c.calledAt.toDate()) === cal.selected) : [];

  return (
    <>
      <SummaryCards
        loading={loading}
        items={[
          { label: "Days active", value: s.daysActive },
          { label: "Active hours", value: fmtHours(s.activeMinutes) },
          { label: "Average start", value: fmtClock(s.avgStart) },
          { label: "Daily updates", value: `${s.updates}/${s.workingDays}`, sub: `${s.streak}-day streak` },
          { label: "Tasks completed", value: s.tasksCompleted },
          { label: "Overdue", value: s.overdue, sub: s.overdue ? "due this month, late" : "none late" },
          { label: "Cabin calls", value: s.callsReceived, sub: s.callsReceived ? `“On my way” in ${fmtDuration(s.avgResponseMs)}` : undefined },
          { label: "Messages sent", value: s.messagesSent },
        ]}
      />
      <div className="mt-6">
        <MonthCalendar
          {...cal}
          cells={cells}
          loading={loading}
          empty={!s.daysActive && !s.updates && !s.tasksCompleted && !s.callsReceived}
          legend={<Legend items={["update", "task", "call"]} labels={{ update: "Update submitted", task: "Tasks done", call: "Called to cabin" }} shade="Shade = active time" />}
          detail={
            day && (
              <>
                <DetailRow label="Active" value={fmtHours(day.activeMinutes)} />
                <DetailRow label="First seen" value={time(day.firstSeen)} />
                <DetailRow label="Last seen" value={time(day.lastSeen)} />
                <DetailRow label="Messages sent" value={day.messages} />
                <DetailRow label="Daily update" value={update ? "Submitted" : "—"} />
                {update && <p className="mt-1 line-clamp-6 whitespace-pre-wrap border-b border-line pb-3 text-[13px] text-muted">{update.content}</p>}
                <DayList title="Tasks completed" empty="None" items={tasksDoneOn(tasks.data, cal.selected!).map((t) => t.title)} />
                <DayList
                  title="Called to cabin"
                  empty="No calls"
                  items={dayCalls.map((c) =>
                    `${time(tsMillis(c.calledAt))} · ${
                      c.status === "acknowledged" && c.acknowledgedAt
                        ? `on the way in ${fmtDuration(tsMillis(c.acknowledgedAt) - tsMillis(c.calledAt))}`
                        : c.status === "cancelled"
                          ? "cancelled"
                          : "no response"
                    }`,
                  )}
                />
              </>
            )
          }
        />
      </div>
    </>
  );
}

/* ---------------- client ---------------- */

function ClientAnalytics({ uid, ...cal }: CalProps & { uid: string }) {
  const r = monthRange(cal.month);
  const client = useDoc<Client>(`clients/${uid}`);
  const messages = useRoomMessagesRange(`client_${uid}`, r.startAt, r.endAt);
  const loading = messages.loading || client.loading;
  const started = client.data?.createdAt ? tsMillis(client.data.createdAt) : null;

  const res = useMemo(() => clientMonth(cal.month, uid, messages.data, started), [cal.month, uid, messages.data, started]);
  const s = res.summary;
  const cells = buildCells(res.days, (d) => d.messages, (d) => (
    <>
      {(d.teamMessages ?? 0) > 0 && <Marker kind="reply" />}
      {d.messages > 0 && <span className="text-muted">{d.messages}</span>}
    </>
  ), (d) => `${d.messages} messages${(d.teamMessages ?? 0) > 0 ? ", the team replied" : ""}`);

  const day = cal.selected ? res.days.get(cal.selected) : undefined;
  const dayMsgs = cal.selected
    ? messages.data
        .filter((m) => m.createdAt && localDate(m.createdAt.toDate()) === cal.selected)
        .sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt))
    : [];
  const firstTeam = dayMsgs.find((m) => m.senderId !== uid);

  return (
    <>
      <SummaryCards
        loading={loading}
        items={[
          { label: "Messages", value: s.messages, sub: `${s.sent} from you` },
          { label: "Days the team replied", value: s.daysReplied },
          { label: "Avg. first reply", value: fmtDuration(s.avgFirstReplyMs) },
          { label: "Project age", value: s.projectAgeDays === null ? "—" : `${s.projectAgeDays} d` },
        ]}
      />
      <div className="mt-6">
        <MonthCalendar
          {...cal}
          cells={cells}
          loading={loading}
          empty={s.messages === 0}
          legend={<Legend items={["reply"]} labels={{ reply: "The team replied" }} shade="Shade = messages that day" />}
          detail={
            day && (
              <>
                <DetailRow label="From you" value={day.clientMessages ?? 0} />
                <DetailRow label="From the team" value={day.teamMessages ?? 0} />
                <DetailRow label="First team reply" value={firstTeam ? time(tsMillis(firstTeam.createdAt)) : "—"} />
              </>
            )
          }
        />
      </div>
    </>
  );
}

/* ---------------- shared bits ---------------- */

function buildCells(
  days: Map<string, DayStat>,
  score: (d: DayStat) => number,
  markers: (d: DayStat) => React.ReactNode,
  label: (d: DayStat) => string,
) {
  const max = Math.max(0, ...[...days.values()].map(score));
  const cells = new Map<string, DayCell>();
  days.forEach((d, date) => cells.set(date, { level: heat(score(d), max), markers: markers(d), label: label(d) }));
  return cells;
}

function tasksDoneOn(tasks: Task[], date: string) {
  return tasks.filter((t) => t.status === "done" && t.completedAt && localDate(t.completedAt.toDate()) === date);
}

type MarkerKind = "update" | "task" | "call" | "reply";

/** Tiny, quiet markers: a dot, a check with a count, a ring. */
function Marker({ kind, n }: { kind: MarkerKind; n?: number }) {
  const shape =
    kind === "update" ? (
      <span className="inline-block h-[5px] w-[5px] rounded-full bg-accent" />
    ) : kind === "task" ? (
      <span aria-hidden>✓</span>
    ) : kind === "call" ? (
      <span className="inline-block h-[7px] w-[7px] rounded-full border border-accent" />
    ) : (
      <span aria-hidden>↩</span>
    );
  return (
    <span className="inline-flex items-center gap-[2px]">
      {shape}
      {n !== undefined && n > 1 && <span>{n}</span>}
    </span>
  );
}

function Legend({ items, labels, shade }: { items: MarkerKind[]; labels: Partial<Record<MarkerKind, string>>; shade?: string }) {
  return (
    <>
      {items.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="text-accent">
            <Marker kind={k} />
          </span>
          {labels[k]}
        </span>
      ))}
      {shade && (
        <span className="inline-flex items-center gap-1.5">
          <span className="flex">
            {[1, 2, 3, 4].map((l) => (
              <span key={l} className={`heat-${l} h-2.5 w-2.5 border border-line first:rounded-l-sm last:rounded-r-sm`} />
            ))}
          </span>
          {shade}
        </span>
      )}
    </>
  );
}

function DayList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div className="border-b border-line py-2.5 last:border-b-0">
      <p className="text-[13px] text-muted">{title}</p>
      {items.length ? (
        <ul className="mt-1 space-y-0.5 text-[13.5px]">
          {items.map((x, i) => (
            <li key={i} className="truncate">
              {x}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-0.5 text-[13.5px] text-faint">{empty}</p>
      )}
    </div>
  );
}

