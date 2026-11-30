"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar } from "@/components/chat/People";
import { Modal } from "@/components/ui/Modal";
import { useClients, useMyClients, useStaff } from "@/lib/firebase/hooks";
import { useCalendarActor, useCalendarSettings } from "@/lib/firebase/calendar-hooks";
import { useProjectSummaries } from "@/lib/firebase/project-hooks";
import {
  publicHolidays,
  statusDef,
  TEAM_LABEL,
  typeDef,
  type CalendarItem,
  type CalendarSettings,
  type CalendarTeam,
  type StatusDef,
  type TeamTag,
} from "@/lib/calendar";
import type { AppUser } from "@/types";
import { TypeIcon } from "./TypeIcon";

/* ---------------- environment (people, clients, projects, permissions) ---------------- */

export interface CalendarEnv {
  uid: string;
  role: "admin" | "employee" | "client";
  actor: ReturnType<typeof useCalendarActor>["actor"];
  leads: Set<string>;
  ready: boolean;
  staff: AppUser[];
  people: Map<string, AppUser>;
  clients: { id: string; name: string }[];
  projects: { id: string; name: string; clientId: string; color: string; accessIds: string[] }[];
  settings: CalendarSettings;
  nameOf: (uid: string) => string;
}

export function useCalendarEnv(): CalendarEnv {
  const { uid, role } = useSession();
  const { actor, leads, ready } = useCalendarActor();
  const { data: staff } = useStaff(role !== "client");
  const allClients = useClients(role === "admin");
  const myClients = useMyClients(role === "employee" ? uid : null);
  const { data: summaries } = useProjectSummaries();
  const { settings } = useCalendarSettings(role !== "client");
  return useMemo(() => {
    const people = new Map(staff.map((p) => [p.id, p]));
    const clients = (role === "admin" ? allClients.data : myClients.data)
      .filter((c) => c.status !== "removed")
      .map((c) => ({ id: c.id, name: c.company ? `${c.name} · ${c.company}` : c.name }));
    const projects = summaries.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, clientId: p.clientId, color: p.color, accessIds: p.accessIds ?? [] }));
    return { uid, role, actor, leads, ready, staff, people, clients, projects, settings, nameOf: (id: string) => people.get(id)?.name ?? "Someone" };
  }, [uid, role, actor, leads, ready, staff, allClients.data, myClients.data, summaries, settings]);
}

/* ---------------- colours ---------------- */

/** A calm wash of `color` over the surface (works in light and dark mode). */
export const wash = (color: string, pct = 14) => `color-mix(in srgb, ${color} ${pct}%, var(--surface))`;

const CLIENT_PALETTE = ["#3d86c6", "#3e9878", "#8a70c6", "#c2962f", "#c0608f", "#4a8ea2", "#cf7d4b", "#5d7ea2", "#7a5dc4", "#2f8c5b"];
export function clientColor(id: string | undefined) {
  if (!id) return "#8a94a3";
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLIENT_PALETTE[h % CLIENT_PALETTE.length];
}
const TONE_COLOR: Record<StatusDef["tone"], string> = { idle: "#8a94a3", work: "#1e90ff", review: "#7a5dc4", done: "#12a150", warn: "#e8a317", stop: "#d9363e" };

export type ColorBy = "type" | "client" | "status";
export function colorOf(i: Pick<CalendarItem, "type" | "color" | "clientId" | "team" | "status">, by: ColorBy) {
  if (by === "client") return clientColor(i.clientId);
  if (by === "status") return TONE_COLOR[statusDef(i.team, i.status).tone];
  return i.color || typeDef(i.type).color;
}

/* ---------------- small pieces ---------------- */

const TONE_CLASS: Record<StatusDef["tone"], string> = {
  idle: "bg-hover text-muted",
  work: "bg-brand-50 text-brand-strong",
  review: "tint-4",
  done: "bg-success-50 text-[#0b7a3b] dark:text-success",
  warn: "bg-warning-50 text-[#8a5d00] dark:text-warning",
  stop: "bg-danger-50 text-danger",
};

export function StatusPill({ team, status, className = "" }: { team: CalendarTeam; status: string; className?: string }) {
  const s = statusDef(team, status);
  return <span className={`pill ${TONE_CLASS[s.tone]} ${className}`}>{s.label}</span>;
}

export function TeamBadge({ team }: { team: TeamTag }) {
  return <span className={`pill ${team === "creative" ? "tint-4" : team === "development" ? "tint-1" : "bg-hover text-muted"}`}>{TEAM_LABEL[team]}</span>;
}

export function TypeBadge({ type, size = 16 }: { type: string; size?: number }) {
  const t = typeDef(type);
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-md" style={{ background: wash(t.color, 18), color: t.color, width: size + 10, height: size + 10 }}>
      <TypeIcon icon={t.icon} size={size} />
    </span>
  );
}

export function PriorityMark({ priority }: { priority: string }) {
  if (priority !== "high") return null;
  return <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-danger" title="High priority" aria-label="High priority" />;
}

export function AvatarStack({ ids, env, size = 22, max = 4 }: { ids: string[]; env: CalendarEnv; size?: number; max?: number }) {
  if (!ids.length) return null;
  return (
    <span className="flex -space-x-1.5">
      {ids.slice(0, max).map((id) => (
        <span key={id} className="rounded-full ring-2 ring-surface" title={env.nameOf(id)}>
          <PersonAvatar person={env.people.get(id) ?? { name: "?" }} size={size} />
        </span>
      ))}
      {ids.length > max && <span className="flex items-center justify-center rounded-full bg-hover text-[10px] font-semibold text-muted ring-2 ring-surface" style={{ width: size, height: size }}>+{ids.length - max}</span>}
    </span>
  );
}

/* ---------------- dates ---------------- */

const asDate = (d: string) => new Date(`${d}T12:00:00`);
export const monthTitle = (d: string) => asDate(d).toLocaleDateString(undefined, { month: "long", year: "numeric" });
export const dayLabel = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => asDate(d).toLocaleDateString(undefined, opts);
export function timeLabel(t: string) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function holidayMap(settings: CalendarSettings, from: string, to: string) {
  const map = new Map<string, string[]>();
  const years = new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))]);
  const all = [...(settings.showPublicHolidays ? [...years].flatMap(publicHolidays) : []), ...settings.holidays];
  for (const h of all) if (h.date >= from && h.date <= to) map.set(h.date, [...(map.get(h.date) ?? []), h.name]);
  return map;
}

/* ---------------- responsive ---------------- */

export function useMedia(query: string) {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

/* ---------------- recurring-edit scope ---------------- */

export type Scope = "one" | "following" | "all";

export function ScopeDialog({ open, verb = "Edit", onPick, onClose }: { open: boolean; verb?: string; onPick: (s: Scope) => void; onClose: () => void }) {
  const opts: { id: Scope; label: string; hint: string }[] = [
    { id: "one", label: "This one", hint: "Only this occurrence" },
    { id: "following", label: "This and following", hint: "This occurrence and every one after it" },
    { id: "all", label: "All", hint: "Every occurrence in the series" },
  ];
  return (
    <Modal open={open} onClose={onClose} title={`${verb} recurring item`} description="This item repeats. What should change?">
      <div className="space-y-2">
        {opts.map((o) => (
          <button key={o.id} className="flex w-full cursor-pointer flex-col items-start rounded-lg border border-line px-4 py-2.5 text-left transition-colors duration-150 hover:bg-hover" onClick={() => onPick(o.id)}>
            <span className="text-[14px] font-medium">{o.label}</span>
            <span className="meta">{o.hint}</span>
          </button>
        ))}
      </div>
      <div className="mt-5 flex justify-end border-t border-line pt-4">
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

/** Opens a "pick a scope" dialog when needed and resolves with the choice (null = cancelled). */
export function useScopeAsk() {
  const [pending, setPending] = useState<{ verb: string; resolve: (s: Scope | null) => void } | null>(null);
  const ask = (verb = "Edit") => new Promise<Scope | null>((resolve) => setPending({ verb, resolve }));
  const dialog = (
    <ScopeDialog
      open={!!pending}
      verb={pending?.verb}
      onPick={(s) => { pending?.resolve(s); setPending(null); }}
      onClose={() => { pending?.resolve(null); setPending(null); }}
    />
  );
  return { ask, dialog };
}

export function downloadText(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
