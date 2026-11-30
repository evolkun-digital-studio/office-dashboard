"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PersonAvatar } from "@/components/chat/People";
import { Empty, PageHeader, useNow } from "@/components/ui/bits";
import { useUpdateRequestsSince, useUsers } from "@/lib/firebase/hooks";
import { formatDay, localDate, timeAgo, tsMillis } from "@/lib/utils";
import type { UpdateRequest } from "@/types";

const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
];

/** Tabs shared by the two Updates screens. */
export function UpdatesTabs({ active }: { active: "daily" | "hourly" }) {
  return (
    <div role="tablist" aria-label="Kind of update" className="inline-flex rounded-lg border border-line p-0.5">
      {(
        [
          ["daily", "Daily updates", "/admin/updates"],
          ["hourly", "Hourly updates", "/admin/updates?tab=hourly"],
        ] as const
      ).map(([id, label, href]) => (
        <Link
          key={id}
          href={href}
          role="tab"
          aria-selected={active === id}
          className={`flex h-8 items-center rounded-md px-3 text-[13px] transition-colors duration-200 ${
            active === id ? "bg-accent-bg text-accent" : "text-muted hover:text-fg"
          }`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}

const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function took(r: UpdateRequest) {
  const a = tsMillis(r.requestedAt);
  const b = tsMillis(r.answeredAt);
  if (!a || !b) return null;
  const m = Math.max(0, Math.round((b - a) / 60000));
  return m < 1 ? "under a minute" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** "Ask for update" replies, grouped by day and employee, with response times. */
export function HourlyUpdates() {
  const now = useNow(30_000);
  const [range, setRange] = useState(1);
  const [employee, setEmployee] = useState("all");
  const [date, setDate] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const since = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (range - 1));
    if (date) {
      const [y, m, dd] = date.split("-").map(Number);
      const picked = new Date(y, m - 1, dd);
      if (picked < d) return picked;
    }
    return d;
  }, [range, date]);
  const { data: requests, loading } = useUpdateRequestsSince(true, since);
  const { data: users } = useUsers();
  const people = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const employees = users.filter((u) => u.role === "employee" && u.status !== "removed");

  const filtered = requests.filter(
    (r) =>
      (employee === "all" || r.employeeId === employee) &&
      (showCancelled || r.status !== "cancelled") &&
      (!date || (r.requestedAt && localDate(r.requestedAt.toDate()) === date)),
  );
  const waiting = filtered.filter((r) => r.status === "waiting").length;
  const answered = filtered.filter((r) => r.status === "answered");
  const avg = answered.length
    ? Math.round(
        answered.reduce((s, r) => s + (tsMillis(r.answeredAt) - tsMillis(r.requestedAt)), 0) / answered.length / 60000,
      )
    : null;

  // day → employee → requests (oldest first within a person)
  const groups = useMemo(() => {
    const byDay = new Map<string, Map<string, UpdateRequest[]>>();
    for (const r of filtered) {
      const d = r.requestedAt ? localDate(r.requestedAt.toDate()) : localDate();
      const day = byDay.get(d) ?? new Map<string, UpdateRequest[]>();
      const list = day.get(r.employeeId) ?? [];
      list.push(r);
      day.set(r.employeeId, list);
      byDay.set(d, day);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([d, day]) => ({
        date: d,
        people: [...day.entries()]
          .map(([id, list]) => ({ id, list: list.sort((a, b) => tsMillis(a.requestedAt) - tsMillis(b.requestedAt)) }))
          .sort((a, b) => (people.get(a.id)?.name ?? "").localeCompare(people.get(b.id)?.name ?? "")),
      }));
  }, [filtered, people]);

  return (
    <>
      <PageHeader
        label="Reports"
        title="Hourly updates"
        description={`${answered.length} replies${waiting ? ` · ${waiting} waiting` : ""}${avg !== null ? ` · average reply ${avg < 1 ? "under a minute" : `${avg} min`}` : ""}`}
        actions={<UpdatesTabs active="hourly" />}
      />

      <div className="reveal mb-8 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-line p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.days}
              onClick={() => setRange(r.days)}
              className={`h-8 cursor-pointer rounded-md px-3 text-[13px] transition-colors duration-200 ${
                range === r.days ? "bg-accent-bg text-accent" : "text-muted hover:text-fg"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <select className="input h-9 w-auto" value={employee} onChange={(e) => setEmployee(e.target.value)} aria-label="Team member">
          <option value="all">Everyone</option>
          {employees.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <input type="date" className="input h-9 w-auto" value={date} max={localDate()} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
        {date && (
          <button className="btn btn-ghost btn-sm text-muted" onClick={() => setDate("")}>
            Clear date
          </button>
        )}
        <label className="meta ml-auto flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} className="accent-[var(--accent-fg)]" />
          Show cancelled
        </label>
      </div>

      {loading && <Empty>Loading…</Empty>}
      {!loading && groups.length === 0 && (
        <Empty>No update requests in this period. Use “Ask for update” on the Cabin screen, or turn on hourly requests in Settings.</Empty>
      )}

      <div className="space-y-12">
        {groups.map((g) => (
          <section key={g.date} className="reveal">
            <h2 className="label mb-2">{formatDay(g.date)}</h2>
            <ul className="list">
              {g.people.map(({ id, list }) => {
                const person = people.get(id);
                return (
                  <li key={id} className="list-row grid gap-3 py-5 md:grid-cols-[220px_1fr] md:gap-8">
                    <div className="flex items-start gap-3">
                      <PersonAvatar person={person} name="?" size={30} />
                      <div className="min-w-0">
                        <p className="truncate text-[14.5px] font-medium">{person?.name ?? "Unknown"}</p>
                        <p className="meta">
                          {list.filter((r) => r.status === "answered").length} of {list.filter((r) => r.status !== "cancelled").length} answered
                        </p>
                      </div>
                    </div>
                    <ol className="space-y-3">
                      {list.map((r) => {
                        const asked = tsMillis(r.requestedAt);
                        return (
                          <li
                            key={r.id}
                            className={`rounded-lg border px-3.5 py-2.5 ${
                              r.status === "waiting"
                                ? "border-accent/30 bg-accent-bg/60"
                                : r.status === "cancelled"
                                  ? "border-line opacity-60"
                                  : "border-line"
                            }`}
                          >
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
                              <span>Asked {asked ? time(asked) : "—"}</span>
                              {r.source === "auto" && <span className="tag h-[18px] px-1.5 text-[10.5px]">Hourly</span>}
                              {r.status === "answered" && (
                                <span>
                                  · Replied {time(tsMillis(r.answeredAt))} · in {took(r)}
                                </span>
                              )}
                              {r.status === "waiting" && <span className="text-accent">· No reply yet · {timeAgo(r.requestedAt, now)}</span>}
                              {r.status === "cancelled" && <span>· Cancelled</span>}
                            </p>
                            {r.status === "answered" && <p className="mt-1 whitespace-pre-wrap text-[14.5px] leading-relaxed">{r.response}</p>}
                          </li>
                        );
                      })}
                    </ol>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
