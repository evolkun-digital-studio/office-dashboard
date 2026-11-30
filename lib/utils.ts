import type { Timestamp } from "firebase/firestore";
import { ONLINE_WINDOW_MS } from "./constants";
import type { AppUser } from "@/types";

/** YYYY-MM-DD in the browser's local timezone. */
export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + n));
}

export function tsMillis(ts: Timestamp | null | undefined): number {
  return ts ? ts.toMillis() : 0;
}

export function timeAgo(ts: Timestamp | null | undefined, now = Date.now()): string {
  if (!ts) return "just now";
  const s = Math.max(0, Math.round((now - ts.toMillis()) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

export function formatDay(date: string): string {
  const today = localDate();
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: y === new Date().getFullYear() ? undefined : "numeric",
  });
}

export function isOnline(u: Pick<AppUser, "online" | "lastSeen">, now = Date.now()): boolean {
  return !!u.online && now - tsMillis(u.lastSeen) < ONLINE_WINDOW_MS;
}

export function generatePassword(length = 16): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%^&*-_=+?"];
  const all = sets.join("");
  const rand = (max: number) => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  };
  const chars = sets.map((s) => s[rand(s.length)]);
  while (chars.length < length) chars.push(all[rand(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export const STATUS_LABEL = { pending: "Pending", in_progress: "In progress", done: "Done" } as const;
export const PRIORITY_LABEL = { low: "Low", medium: "Medium", high: "High" } as const;
