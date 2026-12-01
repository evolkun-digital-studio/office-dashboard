"use client";

import type { NotificationPrefs } from "@/types";

/** Loud by default: people should notice cabin calls and update requests. */
export const DEFAULT_PREFS: NotificationPrefs = {
  volume: 0.8,
  cabin: true,
  update: true,
  messages: true,
  directMessages: true,
  groupMessages: true,
  tasks: true,
  calendar: true,
  mentions: true,
  muted: [],
};

export const MAX_MUTED = 200;
const KEY = "notificationPrefs";

export function readLocalPrefs(): Partial<NotificationPrefs> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Partial<NotificationPrefs>) : {};
  } catch {
    return {};
  }
}

export function writeLocalPrefs(p: NotificationPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}

/** Keeps only known keys with the right types (mirrors firestore.rules). */
export function cleanPrefs(p: Partial<NotificationPrefs> | undefined | null): NotificationPrefs {
  const b = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const vol = typeof p?.volume === "number" && Number.isFinite(p.volume) ? Math.min(1, Math.max(0, p.volume)) : DEFAULT_PREFS.volume;
  return {
    volume: vol,
    cabin: b(p?.cabin, true),
    update: b(p?.update, true),
    messages: b(p?.messages, true),
    directMessages: b(p?.directMessages, true),
    groupMessages: b(p?.groupMessages, true),
    tasks: b(p?.tasks, true),
    calendar: b(p?.calendar, true),
    mentions: b(p?.mentions, true),
    muted: Array.isArray(p?.muted) ? p.muted.filter((x): x is string => typeof x === "string").slice(0, MAX_MUTED) : [],
  };
}
