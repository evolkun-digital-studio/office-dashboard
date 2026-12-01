"use client";

import { VirtualList } from "@/components/ui/VirtualList";
import { useMemo, useState } from "react";
import { Empty, PageHeader, useNow } from "@/components/ui/bits";
import { PersonAvatar } from "@/components/chat/People";
import { UpdatesTabs } from "./HourlyUpdates";
import { useDailyUpdatesSince, useUsers } from "@/lib/firebase/hooks";
import { addDays, formatDay, localDate } from "@/lib/utils";
import type { DailyUpdate } from "@/types";

const RANGES = [7, 14, 30, 90];

export function UpdatesView() {
  const now = useNow(60_000);
  const today = localDate(new Date(now));
  const [range, setRange] = useState(14);
  const [employee, setEmployee] = useState("all");
  const [date, setDate] = useState("");
  const since = date && date < addDays(today, -(range - 1)) ? date : addDays(today, -(range - 1));

  const { data: updates, loading } = useDailyUpdatesSince(since);
  const { data: users } = useUsers();
  const people = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const active = users.filter((u) => u.role === "employee" && u.status === "active");

  const submittedToday = new Set(updates.filter((u) => u.date === today).map((u) => u.employeeId));
  const missing = active.filter((u) => !submittedToday.has(u.id));

  const groups = useMemo(() => {
    const filtered = updates.filter(
      (u) => (employee === "all" || u.employeeId === employee) && (!date || u.date === date),
    );
    const map = new Map<string, DailyUpdate[]>();
    for (const u of filtered) {
      const list = map.get(u.date) ?? [];
      list.push(u);
      map.set(u.date, list);
    }
    return [...map.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([d, list]) => [
        d,
        list.sort((a, b) => (people.get(a.employeeId)?.name ?? "").localeCompare(people.get(b.employeeId)?.name ?? "")),
      ] as const);
  }, [updates, employee, date, people]);

  return (
    <>
      <PageHeader
        label="Reports"
        title="Daily updates"
        description={`${submittedToday.size} of ${active.length} submitted today`}
        actions={<UpdatesTabs active="daily" />}
      />

      {active.length > 0 && (
        <section className="reveal mb-12">
          <p className="label mb-3">Not submitted today</p>
          {missing.length === 0 ? (
            <p className="text-[14px] text-muted">Everyone has posted today’s update.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {missing.map((u) => (
                <li key={u.id}>
                  <button
                    onClick={() => {
                      setEmployee(u.id);
                      setDate("");
                    }}
                    className="tag tag-accent h-7 cursor-pointer px-2.5 text-[13px] transition-opacity hover:opacity-80"
                    title={`Show ${u.name}'s updates`}
                  >
                    {u.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="mb-8 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <select className="input h-9 sm:w-48" value={employee} onChange={(e) => setEmployee(e.target.value)}>
          <option value="all">All team members</option>
          {users
            .filter((u) => u.role === "employee")
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.status !== "active" ? ` (${u.status})` : ""}
              </option>
            ))}
        </select>
        <select
          className="input h-9 sm:w-36"
          value={range}
          onChange={(e) => setRange(Number(e.target.value))}
          disabled={!!date}
        >
          {RANGES.map((r) => (
            <option key={r} value={r}>
              Last {r} days
            </option>
          ))}
        </select>
        <input
          type="date"
          className="input h-9 sm:w-44"
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          aria-label="Filter by date"
        />
        {(date || employee !== "all") && (
          <button
            className="btn btn-ghost btn-sm h-9 text-muted"
            onClick={() => {
              setDate("");
              setEmployee("all");
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {loading && <Empty>Loading…</Empty>}
      {!loading && groups.length === 0 && <Empty>No updates for this selection.</Empty>}

      <div className="space-y-12">
        {groups.map(([d, list]) => (
          <section key={d} className="reveal">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="label">{formatDay(d)}</h2>
              <p className="meta">{list.length} {list.length === 1 ? "update" : "updates"}</p>
            </div>
            <div className="list" role="list">
              <VirtualList items={list} itemKey={u => u.id}>{(u) => {
                const person = people.get(u.employeeId);
                return (
                  <div key={u.id} className="list-row grid gap-2 py-5 md:grid-cols-[220px_1fr] md:gap-8">
                    <div className="flex items-start gap-3">
                      <PersonAvatar person={person} name="?" size={30} />
                      <div className="min-w-0">
                      <p className="text-[14.5px] font-medium">{person?.name ?? "Unknown"}</p>
                      <p className="meta">
                        {person?.jobRole}
                        {u.updatedAt &&
                          ` · ${u.updatedAt.toDate().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`}
                      </p>
                      </div>
                    </div>
                    <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed">{u.content}</p>
                  </div>
                );
              }}</VirtualList>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
