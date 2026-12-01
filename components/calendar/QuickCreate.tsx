"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { createCalendarItem } from "@/lib/admin/calendar";
import { CALENDAR_TYPES, canCreateFor, defaultStatus, emptyDraft, TEAM_LABEL, type CalendarDraft, type CalendarTeam } from "@/lib/calendar";
import type { CalendarEnv } from "./shared";

export interface QuickTarget { date: string; time?: string; x: number; y: number; team: CalendarTeam }

/** Title, type, date and team — "More options" continues in the full drawer. */
export function QuickCreate({ target, env, onClose, onMore, onCreated }: {
  target: QuickTarget | null;
  env: CalendarEnv;
  onClose: () => void;
  onMore: (draft: CalendarDraft) => void;
  onCreated: (id: string, date: string) => void;
}) {
  const toast = useToast();
  const teams = (["creative", "development"] as CalendarTeam[]).filter((t) => canCreateFor(env.actor, t));
  const [team, setTeam] = useState<CalendarTeam>("creative");
  const [title, setTitle] = useState("");
  const [type, setType] = useState("social_post");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  useEffect(() => {
    if (!target) return;
    const t = teams.includes(target.team) ? target.team : teams[0] ?? "creative";
    setTeam(t);
    setType(CALENDAR_TYPES.find((x) => x.team === t)!.id);
    setDate(target.date);
    setTitle("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useLayoutEffect(() => {
    if (!target || !box.current) return;
    const w = box.current.offsetWidth, h = box.current.offsetHeight;
    setPos({
      left: Math.max(8, Math.min(window.innerWidth - w - 8, target.x - w / 2)),
      top: Math.max(8, Math.min(window.innerHeight - h - 8, target.y + 12)),
    });
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onDown = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown), 0);
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey); };
  }, [target, onClose]);

  const draft = (): CalendarDraft => {
    const d = emptyDraft(team, env.uid, date || target!.date);
    return { ...d, title: title.trim(), type, status: defaultStatus(team), ...(target?.time ? { allDay: false, time: target.time } : {}) };
  };

  if (!teams.length) return null;
  return (
    <AnimatePresence>
      {target && (
        <motion.form
          ref={box}
          role="dialog"
          aria-label="New calendar item"
          initial={{ opacity: 0, y: -4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className="fixed z-[58] w-[min(340px,calc(100vw-16px))] rounded-xl border border-line bg-surface p-3.5 shadow-soft-lg"
          style={pos}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            setBusy(true);
            const d = draft();
            const r = await createCalendarItem(d);
            setBusy(false);
            if (!r.ok) return toast(r.error ?? "Couldn’t create the item", "error");
            onClose();
            onCreated(r.data!.id, d.date);
          }}
        >
          <input autoFocus className="input mb-2.5 text-[15px] font-medium" placeholder="Title" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
          {teams.length > 1 && (
            <div className="mb-2.5 inline-flex w-full rounded-lg border border-line p-0.5" role="group" aria-label="Team">
              {teams.map((t) => (
                <button key={t} type="button" aria-pressed={team === t} onClick={() => { setTeam(t); setType(CALENDAR_TYPES.find((x) => x.team === t)!.id); }} className={`h-7 flex-1 cursor-pointer rounded-md text-[12.5px] font-medium transition-colors duration-150 ${team === t ? "bg-brand-50 text-brand-strong" : "text-muted hover:bg-hover"}`}>
                  {TEAM_LABEL[t]}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <select className="input h-9" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
              {CALENDAR_TYPES.filter((t) => t.team === team).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <input type="date" className="input h-9" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" className="btn btn-ghost btn-sm text-brand-strong" onClick={() => { const d = draft(); onClose(); onMore(d); }}>More options</button>
            <button className="btn btn-primary btn-sm" disabled={busy || !title.trim()}>{busy ? "Adding…" : "Create"}</button>
          </div>
        </motion.form>
      )}
    </AnimatePresence>
  );
}
