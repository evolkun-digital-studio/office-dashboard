"use client";

import { useEffect, useState } from "react";
import { PersonAvatar } from "@/components/chat/People";
import { useToast } from "@/components/ui/Toast";
import { saveCalendarSettings, setUserTeams } from "@/lib/admin/calendar";
import { CALENDAR_TEAMS, TEAM_LABEL, teamOfJobRole, type CalendarTeam, type Holiday } from "@/lib/calendar";
import { useCalendarSettings } from "@/lib/firebase/calendar-hooks";
import { useJobRoles, useStaff } from "@/lib/firebase/hooks";

/** Settings → Content calendar: who is on which team, and office holidays. */
export function CalendarSettingsPanel() {
  return (
    <>
      <TeamsCard />
      <HolidaysCard />
    </>
  );
}

function TeamsCard() {
  const toast = useToast();
  const { data: staff } = useStaff();
  const { data: roles } = useJobRoles();
  const [busy, setBusy] = useState<string | null>(null);
  const people = staff.filter((p) => p.role === "employee" && p.status === "active");
  const toggle = async (uid: string, current: CalendarTeam[], team: CalendarTeam) => {
    const next = current.includes(team) ? current.filter((t) => t !== team) : [...current, team];
    setBusy(uid);
    const r = await setUserTeams(uid, next);
    setBusy(null);
    if (!r.ok) toast(r.error ?? "Couldn’t save", "error");
  };
  return (
    <section className="card my-6 p-5" aria-labelledby="cal-teams-h">
      <h2 id="cal-teams-h" className="card-title">Calendar teams</h2>
      <p className="meta mb-4 mt-1">People join the team of their job role. Tick a team here to override it — tick both for someone who works with both teams.</p>
      {people.length === 0 && <p className="meta">No team members yet.</p>}
      <ul className="divide-y divide-line">
        {people.map((p) => {
          const explicit = (p.teams ?? []) as CalendarTeam[];
          const fromRole = teamOfJobRole(p.jobRole, roles);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <PersonAvatar person={p} size={30} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{p.name}</span>
                <span className="meta block truncate">{p.jobRole || "No job role"} · {explicit.length ? "Set here" : fromRole === "other" ? "No team from role" : `${TEAM_LABEL[fromRole]} (from role)`}</span>
              </span>
              <span className="flex gap-1.5">
                {CALENDAR_TEAMS.map((t) => {
                  const on = explicit.length ? explicit.includes(t) : fromRole === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={busy === p.id}
                      aria-pressed={on}
                      onClick={() => void toggle(p.id, explicit.length ? explicit : fromRole === "other" ? [] : [fromRole as CalendarTeam], t)}
                      className={`h-8 cursor-pointer rounded-full border px-3 text-[12.5px] font-medium transition-colors duration-150 disabled:opacity-50 ${on ? "border-brand bg-brand-50 text-brand-strong" : "border-line text-muted hover:bg-hover"} ${on && !explicit.length ? "border-dashed" : ""}`}
                    >
                      {TEAM_LABEL[t]}
                    </button>
                  );
                })}
                {explicit.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm text-muted" disabled={busy === p.id} onClick={async () => { setBusy(p.id); const r = await setUserTeams(p.id, []); setBusy(null); if (!r.ok) toast(r.error ?? "Couldn’t save", "error"); }}>
                    Reset
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function HolidaysCard() {
  const toast = useToast();
  const { settings, loading } = useCalendarSettings();
  const [list, setList] = useState<Holiday[]>([]);
  const [publicOn, setPublicOn] = useState(true);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (loading) return;
    setList(settings.holidays);
    setPublicOn(settings.showPublicHolidays);
  }, [loading, settings.holidays, settings.showPublicHolidays]);
  const dirty = JSON.stringify(list) !== JSON.stringify(settings.holidays) || publicOn !== settings.showPublicHolidays;
  const save = async () => {
    setBusy(true);
    const r = await saveCalendarSettings({ holidays: list, showPublicHolidays: publicOn });
    setBusy(false);
    if (!r.ok) toast(r.error ?? "Couldn’t save", "error");
    else toast("Holidays saved");
  };
  return (
    <section className="card my-6 p-5" aria-labelledby="cal-holidays-h">
      <h2 id="cal-holidays-h" className="card-title">Holidays</h2>
      <p className="meta mb-4 mt-1">Shown as greyed all-day markers on the calendar.</p>
      <label className="mb-4 flex items-center gap-3">
        <input type="checkbox" className="h-4 w-4 accent-[var(--brand-strong)]" checked={publicOn} disabled={loading} onChange={(e) => setPublicOn(e.target.checked)} />
        <span>
          <span className="block text-sm font-medium">Show India’s national holidays</span>
          <span className="meta">Republic Day, Independence Day, Gandhi Jayanti and Christmas. Add festivals (their dates change each year) as office holidays.</span>
        </span>
      </label>
      <ul className="mb-3 space-y-1.5">
        {list.map((h, i) => (
          <li key={`${h.date}-${i}`} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-[14px]">
            <span><span className="tabular-nums text-muted">{h.date}</span> · {h.name}</span>
            <button type="button" className="text-[13px] text-muted hover:text-danger" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>Remove</button>
          </li>
        ))}
        {!list.length && !loading && <li className="meta">No office holidays yet.</li>}
      </ul>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!date || !name.trim()) return;
          setList((l) => [...l, { date, name: name.trim().slice(0, 80) }].sort((a, b) => a.date.localeCompare(b.date)));
          setName("");
        }}
      >
        <input type="date" className="input h-9 w-auto" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Holiday date" required />
        <input className="input h-9 min-w-[180px] flex-1" placeholder="Diwali, Office offsite…" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} aria-label="Holiday name" required />
        <button className="btn h-9">Add</button>
      </form>
      <div className="mt-4 flex justify-end">
        <button className="btn btn-primary" disabled={!dirty || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save holidays"}</button>
      </div>
    </section>
  );
}
