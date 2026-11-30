"use client";

import { doc, setDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import { Switch } from "@/components/chat/ChatInfoPanel";
import { useToast } from "@/components/ui/Toast";
import { db } from "@/lib/firebase/client";
import { useDoc } from "@/lib/firebase/hooks";
import { DEFAULT_UPDATE_SETTINGS } from "@/lib/updateSettings";
import type { UpdateSettings } from "@/types";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "UTC"];
const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** settings/updateRequests — "Ask for an update every hour" (run by the hourly cron job). */
export function AutoUpdateSettings() {
  const toast = useToast();
  const { data, loading } = useDoc<UpdateSettings & { id: string }>("settings/updateRequests");
  const [s, setS] = useState<UpdateSettings>(DEFAULT_UPDATE_SETTINGS);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data && !dirty) setS({ ...DEFAULT_UPDATE_SETTINGS, ...data });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const set = (patch: Partial<UpdateSettings>) => {
    setS((x) => ({ ...x, ...patch }));
    setDirty(true);
  };

  const save = async () => {
    if (s.endHour <= s.startHour) return toast("The end time must be after the start time", "error");
    if (!s.days.length) return toast("Pick at least one day", "error");
    setBusy(true);
    try {
      await setDoc(doc(db(), "settings", "updateRequests"), s);
      setDirty(false);
      toast(s.enabled ? "Hourly update requests are on" : "Saved");
    } catch {
      toast("Couldn’t save the settings", "error");
    } finally {
      setBusy(false);
    }
  };

  const asks = Math.max(0, s.endHour - s.startHour);

  return (
    <section aria-labelledby="auto-h" className="reveal mt-16 max-w-2xl">
      <h2 id="auto-h" className="label mb-2">
        Ask for updates automatically
      </h2>
      <div className="rounded-lg border border-line bg-surface p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[14.5px]">Ask for an update every hour</p>
            <p className="meta mt-0.5">
              During working hours, each team member gets an “Ask for update” pop-up on the hour. Anyone who still has a
              request waiting is skipped.
            </p>
          </div>
          <Switch checked={s.enabled} onChange={() => set({ enabled: !s.enabled })} label="Ask for an update every hour" />
        </div>

        <fieldset disabled={loading} className={`mt-5 grid gap-5 transition-opacity duration-200 ${s.enabled ? "" : "opacity-60"}`}>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="label mb-2 block">From</span>
              <select className="input" value={s.startHour} onChange={(e) => set({ startHour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {hour(h)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label mb-2 block">Until</span>
              <select className="input" value={s.endHour} onChange={(e) => set({ endHour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => h + 1).map((h) => (
                  <option key={h} value={h}>
                    {hour(h % 24)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label mb-2 block">Time zone</span>
              <select className="input" value={s.timezone} onChange={(e) => set({ timezone: e.target.value })}>
                {[...new Set([s.timezone, ...ZONES])].map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span className="label mb-2 block">Days</span>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => {
                const on = s.days.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ days: on ? s.days.filter((x) => x !== i) : [...s.days, i].sort() })}
                    className={`h-8 min-w-[46px] cursor-pointer rounded-md border px-2.5 text-[13px] transition-colors duration-200 ${
                      on ? "border-transparent bg-accent-bg text-accent" : "border-line text-muted hover:text-fg"
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[14px]">Only team members who are online</p>
              <p className="meta">Skip people who aren’t signed in right now.</p>
            </div>
            <Switch checked={s.onlyOnline} onChange={() => set({ onlyOnline: !s.onlyOnline })} label="Only team members who are online" />
          </div>
        </fieldset>

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-4">
          <p className="meta text-[12.5px]">
            {asks > 0
              ? `Asks at ${hour(s.startHour)}, ${s.startHour + 1 < s.endHour ? `${hour(s.startHour + 1)} … ${hour(s.endHour - 1)}` : ""} (${asks} a day) in ${s.timezone}.`
              : "Pick working hours."}{" "}
            Needs the hourly cron job (see README).
          </p>
          <button className="btn btn-primary btn-sm shrink-0" onClick={save} disabled={busy || !dirty}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </section>
  );
}
