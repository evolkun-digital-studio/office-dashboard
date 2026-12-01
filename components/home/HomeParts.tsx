"use client";

import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar, type AvatarSource } from "@/components/chat/People";
import { MenuItem, Popover } from "@/components/layout/Popover";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useNow } from "@/components/ui/bits";
import {
  IconAt,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconExternal,
  IconMoreV,
  IconPlus,
  IconSend,
  IconTasks,
} from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";
import { pushToEmployees } from "@/lib/admin/push";
import { EVERYONE, findMentions, MAX_MESSAGE, newMessageId, sendMessage, TEAM_ID } from "@/lib/chat";
import { db } from "@/lib/firebase/client";
import { addDays, formatDay } from "@/lib/utils";
import type { AppUser, Call, Conversation, PersonLite, Task, UpdateRequest } from "@/types";

/* ---------------- agenda model ---------------- */

export type Bar = "brand" | "green" | "orange" | "red";
export type PillTone = "now" | "soon" | "due" | "overdue";

interface AgendaBase {
  id: string;
  title: string;
  /** Sort key (ms). */
  at: number;
  group: "today" | "tomorrow" | "upcoming" | "overdue" | "earlier";
  /** "10:30 am" / "Due today". */
  when: string;
  pill?: { label: string; tone: PillTone };
  bar: Bar;
  icon: React.ReactNode;
  person?: (AvatarSource & { id?: string }) | null;
  /** "Task: Landing page" — the "From …" line on upcoming cards. */
  from?: string;
}

export type AgendaItem = AgendaBase &
  (
    | { kind: "task"; task: Task }
    | { kind: "call"; call: Call }
    | { kind: "request"; request: UpdateRequest }
    | { kind: "room"; conversation: Conversation }
    | { kind: "message"; conversation: Conversation; messageId: string; text: string }
  );

export function dueInfo(dueDate: string, today: string): { group: AgendaBase["group"]; when: string; pill?: AgendaBase["pill"]; bar: Bar } {
  if (!dueDate) return { group: "upcoming", when: "No due date", bar: "brand" };
  if (dueDate < today) {
    const days = Math.round((Date.parse(today) - Date.parse(dueDate)) / 86_400_000);
    return { group: "overdue", when: `Was due ${formatDay(dueDate)}`, pill: { label: days === 1 ? "Overdue · 1 day" : `Overdue · ${days} days`, tone: "overdue" }, bar: "red" };
  }
  if (dueDate === today) return { group: "today", when: "Due today", pill: { label: "Due today", tone: "due" }, bar: "brand" };
  if (dueDate === addDays(today, 1)) return { group: "tomorrow", when: "Due tomorrow", bar: "brand" };
  return { group: "upcoming", when: `Due ${formatDay(dueDate)}`, bar: "brand" };
}

export const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "Now" for the last 10 minutes, then "In 30m"-style for the future, else the clock time. */
export function timePill(ms: number, now: number): AgendaBase["pill"] | undefined {
  const d = ms - now;
  if (d <= 0 && d > -10 * 60_000) return { label: "Now", tone: "now" };
  if (d > 0 && d < 60 * 60_000) return { label: `In ${Math.max(1, Math.round(d / 60_000))}m`, tone: "soon" };
  return undefined;
}

/* ---------------- greeting ---------------- */

function partOfDay(h: number) {
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}

export function Greeting({ name, left, meta }: { name?: string; left: number | null; meta?: React.ReactNode }) {
  const now = useNow(60_000);
  const first = name?.trim().split(/\s+/)[0];
  return (
    <header className="reveal mx-auto mb-6 max-w-[760px] pt-4 text-center sm:mb-7 sm:pt-3">
      <p className="mb-2 text-[13px] font-medium text-muted" suppressHydrationWarning>
        {new Date(now).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
      </p>
      <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.015em] sm:text-[30px]" suppressHydrationWarning>
        Good {partOfDay(new Date(now).getHours())}
        {first ? `, ${first}` : ""}! <span aria-hidden>👋</span>
      </h1>
      <p className="mt-1.5 text-[15px] text-muted">
        {left === null ? "Loading your day…" : left === 0 ? "You’re all caught up for today." : `You have ${left} ${left === 1 ? "thing" : "things"} left for today.`}
        {meta}
      </p>
    </header>
  );
}

/* ---------------- quick box ---------------- */

const PLACEHOLDER = {
  admin: "Post to Team, assign a task, or call someone in…",
  employee: "Write your update or message the team…",
  client: "Send a message to your project team…",
} as const;

type SlashCmd = { kind: "call" | "ask"; person: AppUser } | null;

export function QuickBox({
  candidates,
  employees = [],
  onAssignTask,
  roomId,
  roomLabel,
}: {
  /** Who can be @mentioned here. */
  candidates: PersonLite[];
  /** Admin only: who /call and /ask can target. */
  employees?: AppUser[];
  /** Admin: open the task dialog (from the Task button or /task). */
  onAssignTask?: (init: { title?: string; assignedTo?: string }) => void;
  roomId: string;
  roomLabel: string;
}) {
  const { uid, role, profile } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [cmd, setCmd] = useState<SlashCmd>(null);
  const [mention, setMention] = useState<{ q: string; start: number } | null>(null);
  const [mi, setMi] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const chatHref = role === "client" ? "/client/chat" : `${role === "admin" ? "/admin" : "/dashboard"}/chat?c=${roomId}`;

  // Auto-grow, 1–6 lines.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 6 * 24 + 16)}px`;
  }, [text]);

  const matches = useMemo(() => {
    if (!mention) return [];
    const s = mention.q.toLowerCase();
    const list = candidates.filter((p) => p.id !== uid && p.name.toLowerCase().includes(s)).slice(0, 5);
    if (role === "admin" && roomId === TEAM_ID && "everyone".startsWith(s)) list.push({ id: EVERYONE, name: "everyone", role: "admin" });
    return list;
  }, [mention, candidates, uid, role, roomId]);

  const detectMention = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = /(^|\s)@([^\s@]{0,24}(?: [^\s@]{0,24})?)$/.exec(before);
    if (m) {
      setMention({ q: m[2], start: caret - m[2].length - 1 });
      setMi(0);
    } else setMention(null);
  };

  const pick = (p: PersonLite) => {
    if (!mention) return;
    const el = area.current;
    const caret = el?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + p.name.length + 2;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  const insertAt = () => {
    const el = area.current;
    const caret = el?.selectionStart ?? text.length;
    const pre = text.slice(0, caret);
    const add = pre && !/\s$/.test(pre) ? " @" : "@";
    const next = pre + add + text.slice(caret);
    setText(next);
    requestAnimationFrame(() => {
      const pos = caret + add.length;
      el?.focus();
      el?.setSelectionRange(pos, pos);
      detectMention(next, pos);
    });
  };

  const findEmployee = (s: string) => {
    const ids = findMentions(s, employees.map((e) => ({ id: e.id, name: e.name, role: e.role })), false);
    return employees.find((e) => e.id === ids[0]) ?? null;
  };

  const submit = async () => {
    const body = text.trim();
    if (!body || busy) return;
    // Admin slash commands.
    if (role === "admin") {
      const m = /^\/(task|call|ask)\b\s*(.*)$/is.exec(body);
      if (m) {
        const verb = m[1].toLowerCase();
        const rest = m[2].trim();
        const person = findEmployee(rest);
        if (verb === "task") {
          const title = rest.replace(person ? new RegExp(`@${person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i") : /$^/, "").trim();
          onAssignTask?.({ title, assignedTo: person?.id });
          setText("");
          return;
        }
        if (!person) {
          toast(`Type /${verb} @Name — that name isn’t on the team`, "error");
          return;
        }
        setCmd({ kind: verb === "call" ? "call" : "ask", person });
        return;
      }
    }
    setBusy(true);
    try {
      const mentions = findMentions(body, candidates.filter((p) => p.id !== uid), role === "admin" && roomId === TEAM_ID);
      await sendMessage(
        roomId,
        { uid, name: profile?.name ?? "", role },
        { id: newMessageId(roomId), text: body.slice(0, MAX_MESSAGE), mentions },
        { exists: true },
      );
      setText("");
      toast(`Sent to ${roomLabel}`, "default", { action: { label: "Open", onClick: () => router.push(chatHref) } });
    } catch (err) {
      console.error(err);
      toast("Couldn’t send. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  const runCmd = async () => {
    if (!cmd) return;
    const { kind, person } = cmd;
    setCmd(null);
    try {
      if (kind === "call") {
        const call = await addDoc(collection(db(), "calls"), { employeeId: person.id, calledBy: uid, calledAt: serverTimestamp(), status: "waiting", acknowledgedAt: null });
        void pushToEmployees([person.id], "cabin", { [person.id]: call.id });
        toast(`Called ${person.name.split(" ")[0]} to the cabin`);
      } else {
        const request = await addDoc(collection(db(), "updateRequests"), {
          employeeId: person.id,
          requestedBy: uid,
          requestedAt: serverTimestamp(),
          status: "waiting",
          response: "",
          answeredAt: null,
          source: "manual",
        });
        void pushToEmployees([person.id], "update", { [person.id]: request.id });
        toast(`Asked ${person.name.split(" ")[0]} for an update`);
      }
      setText("");
    } catch (err) {
      console.error(err);
      toast("That didn’t go through. Try again.", "error");
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && matches.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMi((i) => (i + 1) % matches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMi((i) => (i - 1 + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(matches[mi]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const tool = "flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-field hover:text-fg max-md:h-10 max-md:w-10";

  return (
    <div className="relative mx-auto mb-7 max-w-[760px]">
      <div className="rounded-[12px] border border-line bg-surface px-4 pb-2.5 pt-3.5 shadow-[0_2px_8px_rgba(16,24,40,0.06)] transition-[border-color,box-shadow] duration-150 ease-out focus-within:border-brand focus-within:shadow-[0_0_0_3px_rgba(30,144,255,0.12),0_2px_8px_rgba(16,24,40,0.06)] dark:shadow-none">
        <div>
          <textarea
            ref={area}
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => setTimeout(() => setMention(null), 150)}
            placeholder={PLACEHOLDER[role]}
            aria-label={PLACEHOLDER[role]}
            maxLength={MAX_MESSAGE}
            className="block min-h-[32px] w-full resize-none bg-transparent text-[15.5px] leading-6 text-fg outline-none placeholder:text-placeholder focus-visible:outline-none"
          />
          <div className="mt-2 flex items-center gap-1">
            <Link href={chatHref} className={tool} aria-label="Attach files (opens the chat)" title="Attach files in chat">
              <IconPlus size={20} />
            </Link>
            {role === "admin" && onAssignTask && (
              <button type="button" className={tool} aria-label="Assign a task" title="Assign a task" onClick={() => onAssignTask({ title: text.trim() || undefined })}>
                <IconTasks size={19} />
              </button>
            )}
            <button type="button" className={tool} aria-label="Mention someone" title="Mention someone" onClick={insertAt}>
              <IconAt size={19} />
            </button>
            {role === "admin" && (
              <span className="ml-2 hidden truncate text-[12px] text-placeholder lg:inline">Try /task, /call @name or /ask @name</span>
            )}
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!text.trim() || busy}
              aria-label={`Send to ${roomLabel}`}
              className="ml-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-brand-strong text-white transition-colors duration-150 hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-line disabled:text-placeholder dark:text-[#06121f] dark:disabled:text-placeholder"
            >
              <IconSend size={18} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </div>
      <p className="mt-2 text-center text-[12px] text-placeholder">
        Enter sends to <span className="font-medium">{roomLabel}</span> · Shift+Enter for a new line
      </p>

      <AnimatePresence>
        {mention && matches.length > 0 && (
          <motion.ul
            role="listbox"
            aria-label="People"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="absolute left-3 top-[calc(100%-18px)] z-30 w-[280px] rounded-xl border border-line bg-surface p-1.5 shadow-soft-lg"
          >
            {matches.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === mi}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(p);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[14px] ${i === mi ? "bg-brand-50 text-brand-strong" : ""}`}
                >
                  {p.id === EVERYONE ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-brand-strong">
                      <IconAt size={14} />
                    </span>
                  ) : (
                    <PersonAvatar person={p} size={24} />
                  )}
                  <span className="truncate font-medium">{p.id === EVERYONE ? "everyone" : p.name}</span>
                  {p.jobRole && <span className="ml-auto truncate text-[12px] text-faint">{p.jobRole}</span>}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={!!cmd}
        title={cmd?.kind === "call" ? `Call ${cmd.person.name} to the cabin?` : `Ask ${cmd?.person.name ?? ""} for an update?`}
        message={
          cmd?.kind === "call"
            ? "They’ll get a loud pop-up and a notification until they say they’re on the way."
            : "They’ll get a pop-up asking what they’re working on right now."
        }
        confirmLabel={cmd?.kind === "call" ? "Call in" : "Ask"}
        onConfirm={() => void runCmd()}
        onClose={() => setCmd(null)}
      />
    </div>
  );
}

/* ---------------- suggested ---------------- */

export interface SuggestedRow {
  key: string;
  icon: React.ReactNode;
  label: string;
  detail: string;
  href?: string;
  onClick?: () => void;
  tone?: "danger" | "default";
}

export function Suggested({ rows }: { rows: SuggestedRow[] }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="mx-auto mb-8 max-w-[760px]" aria-labelledby="suggested-h">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mb-1.5 flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 text-[15px] font-semibold text-muted transition-colors duration-150 hover:text-fg"
      >
        <span id="suggested-h">Suggested for you</span>
        <IconChevronDown size={16} className={`transition-transform duration-200 ${open ? "" : "-rotate-90"}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            {rows.map((r) => {
              const body = (
                <>
                  <span className="text-muted">{r.icon}</span>
                  <span className="font-semibold text-fg">{r.label}</span>
                  <span className="text-faint">•</span>
                  <span className={`truncate ${r.tone === "danger" ? "text-danger" : "text-muted"}`}>{r.detail}</span>
                  <IconChevronRight size={16} className="ml-auto text-faint opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                </>
              );
              const cls =
                "group flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-[15px] transition-colors duration-150 hover:bg-hover";
              return (
                <li key={r.key}>
                  {r.href ? (
                    <Link href={r.href} className={cls}>
                      {body}
                    </Link>
                  ) : (
                    <button type="button" onClick={r.onClick} className={cls}>
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </section>
  );
}

/* ---------------- agenda card ---------------- */

const BAR: Record<Bar, string> = {
  brand: "bg-brand",
  green: "bg-success",
  orange: "bg-warning",
  red: "bg-danger",
};

export function AgendaRow({ item, selected, onSelect }: { item: AgendaItem; selected: boolean; onSelect: (i: AgendaItem) => void }) {
  const live = item.pill?.tone === "now";
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      aria-pressed={selected}
      className={`relative flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-[10px] border py-2.5 pl-4 pr-3 text-left transition-colors duration-150 ${
        selected
          ? "border-brand/40 bg-brand-50"
          : live
            ? "border-success/30 bg-success-50 hover:border-success/50"
            : "border-line bg-surface hover:bg-hover"
      }`}
    >
      <span className={`absolute inset-y-2 left-1.5 w-[4px] rounded-full ${BAR[item.bar]}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={`truncate text-[14.5px] font-semibold ${selected ? "text-brand-strong" : ""}`}>{item.title}</span>
          {item.pill && <span className={`pill pill-${item.pill.tone}`}>{item.pill.label}</span>}
        </span>
        <span className="block truncate text-[12.5px] text-muted">{item.when}</span>
      </span>
      <span className={`shrink-0 ${selected ? "text-brand-strong" : "text-muted"}`}>{item.icon}</span>
    </button>
  );
}

export function AgendaCard({
  groups,
  selectedId,
  onSelect,
  openHref,
  menu,
  emptyText = "Nothing on the agenda.",
}: {
  groups: { key: string; label: string; items: AgendaItem[]; defaultOpen?: boolean }[];
  selectedId: string | null;
  onSelect: (i: AgendaItem) => void;
  openHref?: string;
  menu?: { label: string; onClick: () => void }[];
  emptyText?: string;
}) {
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <section className="card p-4 sm:p-5" aria-labelledby="agenda-h">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-strong">
          <IconCalendar size={18} />
        </span>
        <h2 id="agenda-h" className="card-title">
          Agenda
        </h2>
        <span className="text-[13px] text-muted">
          {total} {total === 1 ? "item" : "items"}
        </span>
        <span className="ml-auto flex items-center">
          {openHref && (
            <Link href={openHref} className="icon-btn" aria-label="Open full list">
              <IconExternal size={17} />
            </Link>
          )}
          {menu && menu.length > 0 && (
            <span className="relative">
              <button type="button" data-popover-trigger className="icon-btn" aria-label="Agenda options" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
                <IconMoreV size={17} />
              </button>
              <Popover open={menuOpen} onClose={() => setMenuOpen(false)} label="Agenda options" className="right-0 top-10">
                {menu.map((m) => (
                  <MenuItem
                    key={m.label}
                    onClick={() => {
                      setMenuOpen(false);
                      m.onClick();
                    }}
                  >
                    {m.label}
                  </MenuItem>
                ))}
              </Popover>
            </span>
          )}
        </span>
      </div>
      {total === 0 && <AgendaEmpty text={emptyText} />}
      <div className="space-y-2">
        {groups.map((g) => (
          <AgendaGroup key={g.key} label={g.label} items={g.items} defaultOpen={g.defaultOpen ?? true} selectedId={selectedId} onSelect={onSelect} />
        ))}
      </div>
    </section>
  );
}

function AgendaGroup({
  label,
  items,
  defaultOpen,
  selectedId,
  onSelect,
}: {
  label: string;
  items: AgendaItem[];
  defaultOpen: boolean;
  selectedId: string | null;
  onSelect: (i: AgendaItem) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-1 text-[14px] font-semibold text-fg"
      >
        <IconChevronDown size={16} className={`text-muted transition-transform duration-200 ${open ? "" : "-rotate-90"}`} />
        {label}
        <span className="text-[12.5px] font-normal text-muted">
          {items.length} {items.length === 1 ? "item" : "items"}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="space-y-1.5 pb-1 pt-1">
              {items.length === 0 && <p className="px-1 py-1.5 text-[13px] text-faint">Nothing here.</p>}
              <AnimatePresence initial={false}>
                {items.map((i) => (
                  <motion.div key={i.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                    <AgendaRow item={i} selected={selectedId === i.id} onSelect={onSelect} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AgendaEmpty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-6 text-center">
      <svg width="96" height="56" viewBox="0 0 96 56" aria-hidden>
        <rect x="6" y="12" width="52" height="34" rx="10" fill="var(--brand-50)" />
        <rect x="34" y="4" width="56" height="34" rx="10" fill="var(--brand-100)" />
        <path d="m52 21 5 5 9-10" stroke="var(--brand)" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="text-[14px] text-muted">{text}</p>
    </div>
  );
}

/* ---------------- upcoming & overdue ---------------- */

export function UpcomingList({
  items,
  selectedId,
  onSelect,
  title = "Upcoming and overdue",
}: {
  items: AgendaItem[];
  selectedId: string | null;
  onSelect: (i: AgendaItem) => void;
  title?: string;
}) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="upcoming-h" className="mt-6">
      <h2 id="upcoming-h" className="mb-2.5 px-1 text-[15px] font-semibold">
        {title}
      </h2>
      <ul className="overflow-hidden rounded-[12px] border border-line bg-surface shadow-soft-sm">
        <AnimatePresence initial={false}>
          {items.map((i) => (
            <motion.li
              key={i.id}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="border-b border-line last:border-b-0"
            >
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-pressed={selectedId === i.id}
                className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 ${
                  selectedId === i.id ? "bg-brand-50" : "hover:bg-hover"
                }`}
              >
                <span className="relative shrink-0">
                  <PersonAvatar person={i.person ?? undefined} name={i.person?.name ?? "?"} size={40} />
                  <span
                    className={`absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full ring-2 ring-surface ${
                      i.group === "overdue" ? "bg-danger text-white" : "bg-surface text-muted ring-line"
                    }`}
                  >
                    <IconCheck size={11} strokeWidth={2.6} />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{i.title}</span>
                  {i.from && (
                    <span className="block truncate text-[13px] text-muted">
                      From <span className="font-medium text-brand-strong">{i.from}</span>
                    </span>
                  )}
                </span>
                <span className={`flex shrink-0 items-center gap-1 text-[13px] ${i.group === "overdue" ? "text-danger" : "text-muted"}`}>
                  <IconClock size={15} />
                  {i.group === "overdue" ? "Overdue" : i.when.replace(/^Due /, "")}
                </span>
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

/* ---------------- 2-column layout ---------------- */

/** Left: agenda & lists. Right: the detail panel (a placeholder when nothing is selected). */
export function HomeColumns({ left, detail, placeholder }: { left: React.ReactNode; detail: React.ReactNode | null; placeholder: React.ReactNode }) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] xl:gap-6">
      <div className="min-w-0">{left}</div>
      <div className="hidden lg:sticky lg:top-0 lg:block">{detail ?? placeholder}</div>
    </div>
  );
}

export function DetailPlaceholder({ text }: { text: string }) {
  return (
    <div className="card flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center">
      <svg width="140" height="96" viewBox="0 0 140 96" aria-hidden>
        <rect x="10" y="22" width="78" height="58" rx="14" fill="var(--brand-50)" />
        <rect x="46" y="10" width="84" height="58" rx="14" fill="var(--surface)" stroke="var(--line)" />
        <rect x="58" y="24" width="40" height="6" rx="3" fill="var(--brand)" />
        <rect x="58" y="36" width="58" height="5" rx="2.5" fill="var(--line)" />
        <rect x="58" y="46" width="46" height="5" rx="2.5" fill="var(--line)" />
        <circle cx="30" cy="66" r="7" fill="var(--success)" opacity=".5" />
        <circle cx="116" cy="78" r="5" fill="var(--warning)" opacity=".6" />
      </svg>
      <p className="max-w-[240px] text-[14px] text-muted">{text}</p>
    </div>
  );
}

export { formatDay };
