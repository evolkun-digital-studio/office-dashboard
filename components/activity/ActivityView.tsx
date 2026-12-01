"use client";

import { VirtualList } from "@/components/ui/VirtualList";
import { AnimatePresence, m as motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { memo, useState } from "react";
import { TAB_KINDS, useActivity, type ActivityItem, type ActivityTab } from "@/components/activity/ActivityProvider";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar } from "@/components/chat/People";
import { useNow } from "@/components/ui/bits";
import { IconAt, IconCalendar, IconCheck, IconChat, IconDoor, IconTasks, IconUpdate } from "@/components/ui/icons";

const TABS: { id: ActivityTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "mentions", label: "Mentions" },
  { id: "calls", label: "Calls & requests" },
  { id: "tasks", label: "Tasks" },
  { id: "calendar", label: "Calendar" },
];

export function ActivityView() {
  const { role } = useSession();
  const { items, unreadCount, isRead, markRead, markAllRead } = useActivity();
  const router = useRouter();
  const [tab, setTab] = useState<ActivityTab>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const tabs = role === "client" ? TABS.filter((t) => t.id === "all" || t.id === "mentions" || t.id === "calendar") : TABS;

  const kinds = TAB_KINDS[tab];
  const visible = items.filter((i) => (!kinds || kinds.includes(i.kind)) && (!unreadOnly || !isRead(i)));
  const countFor = (t: ActivityTab) => {
    const k = TAB_KINDS[t];
    return items.filter((i) => (!k || k.includes(i.kind)) && !isRead(i)).length;
  };

  const open = (i: ActivityItem) => {
    markRead(i.id);
    router.push(i.href);
  };

  return (
    <div className="reveal mx-auto max-w-3xl">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="page-title">Activity</h1>
          <p className="meta mt-0.5">{unreadCount ? `${unreadCount} unread` : "You’re all caught up"} · last 7 days</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" className="h-4 w-4 accent-[var(--brand-strong)]" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
            Unread only
          </label>
          <button className="btn btn-sm" onClick={markAllRead} disabled={!unreadCount}>
            <IconCheck size={16} /> Mark all as read
          </button>
        </div>
      </header>

      <div role="tablist" aria-label="Filter activity" className="no-scrollbar -mx-1 mb-4 flex gap-1 overflow-x-auto px-1">
        {tabs.map((t) => {
          const n = countFor(t.id);
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.id)}
              className={`relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full px-3.5 text-[13.5px] font-medium transition-colors duration-150 ${
                on ? "text-brand-strong" : "text-muted hover:bg-hover hover:text-fg"
              }`}
            >
              {on && <motion.span layoutId="activity-tab" className="absolute inset-0 rounded-full bg-brand-50" transition={{ duration: 0.2, ease: "easeOut" }} />}
              <span className="relative">{t.label}</span>
              {n > 0 && (
                <span className="relative inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10.5px] font-semibold leading-none text-white">
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="list" role="list">
        {visible.length === 0 && (
          <div className="list-row flex flex-col items-center gap-2 py-14 text-center">
            <EmptyArt />
            <p className="text-[15px] font-semibold">Nothing here yet</p>
            <p className="meta max-w-xs">Mentions, cabin calls, update requests, task changes and calendar reminders will show up here.</p>
          </div>
        )}
        <VirtualList items={visible} itemKey={i => i.id}>{(i) => {
            const unread = !isRead(i);
            return (
              <motion.div
                key={i.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className={`list-row px-0! ${unread ? "bg-brand-50/50" : ""}`}
              >
                <button
                  onClick={() => open(i)}
                  className="flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-hover"
                >
                  <span className="relative mt-0.5">
                    <PersonAvatar person={i.actor} name={i.actor.name} size={38} />
                    <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-surface text-brand-strong ring-1 ring-line">
                      <KindIcon kind={i.kind} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-[14px]">
                        <b className="font-semibold">{i.actor.name.split(" ")[0]}</b> {i.action}
                        {i.target && <b className="font-semibold"> {i.target}</b>}
                      </span>
                      <span className="shrink-0 text-[12px] text-faint"><RelativeActivityTime at={i.at} /></span>
                    </span>
                    {i.preview && <span className="mt-0.5 line-clamp-2 block text-[13.5px] text-muted">{i.preview}</span>}
                  </span>
                  <span className="mt-2 w-2 shrink-0">
                    {unread && <span className="block h-2 w-2 rounded-full bg-brand" aria-label="Unread" />}
                  </span>
                </button>
              </motion.div>
            );
          }}</VirtualList>
      </div>
    </div>
  );
}

function KindIcon({ kind }: { kind: ActivityItem["kind"] }) {
  const s = 11;
  if (kind === "mention") return <IconAt size={s} strokeWidth={2.2} />;
  if (kind === "call") return <IconDoor size={s} strokeWidth={2.2} />;
  if (kind === "request") return <IconUpdate size={s} strokeWidth={2.2} />;
  if (kind === "task") return <IconTasks size={s} strokeWidth={2.2} />;
  if (kind === "calendar") return <IconCalendar size={s} strokeWidth={2.2} />;
  return <IconChat size={s} strokeWidth={2.2} />;
}

export function ago(at: number, now: number) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = new Date(at);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Small abstract illustration: rounded shapes in brand tints. */
function EmptyArt() {
  return (
    <svg width="120" height="72" viewBox="0 0 120 72" aria-hidden className="mb-1">
      <rect x="10" y="18" width="62" height="40" rx="12" fill="var(--brand-50)" />
      <rect x="44" y="8" width="66" height="40" rx="12" fill="var(--brand-100)" />
      <circle cx="62" cy="28" r="6" fill="var(--brand)" />
      <rect x="74" y="24" width="26" height="4" rx="2" fill="var(--brand)" opacity=".5" />
      <rect x="74" y="32" width="18" height="4" rx="2" fill="var(--brand)" opacity=".3" />
      <circle cx="26" cy="46" r="4" fill="var(--success)" opacity=".6" />
    </svg>
  );
}

const RelativeActivityTime = memo(function RelativeActivityTime({ at }: { at: number }) {
  const now = useNow(30000);
  return <>{ago(at, now)}</>;
});
