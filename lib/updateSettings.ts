import type { UpdateSettings } from "@/types";

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = {
  enabled: false,
  startHour: 10,
  endHour: 19,
  days: [1, 2, 3, 4, 5, 6], // Mon–Sat
  timezone: "Asia/Kolkata",
  onlyOnline: true,
};

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Hour (0–23) and weekday (0 = Sunday) of `at` in a time zone. */
export function zonedHourAndDay(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(at);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const day = WEEKDAY[parts.find((p) => p.type === "weekday")?.value ?? "Sun"] ?? 0;
  return { hour, day };
}

/** True when an hourly ask is due at `at`: a chosen day, startHour ≤ hour < endHour. */
export function isWorkingHour(s: UpdateSettings, at = new Date()) {
  let tz = s.timezone || DEFAULT_UPDATE_SETTINGS.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = DEFAULT_UPDATE_SETTINGS.timezone;
  }
  const { hour, day } = zonedHourAndDay(at, tz);
  return s.days.includes(day) && hour >= s.startHour && hour < s.endHour;
}
