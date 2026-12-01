"use client";

import { useSession } from "@/components/auth/SessionProvider";
import { useInboxData } from "@/components/chat/InboxProvider";
import { updateStreak } from "@/lib/analytics";
import {
  useAllTasks,
  useClients,
  useDailyUpdatesSince,
  useDoc,
  useMyDailyUpdates,
  useMyTasks,
  useUsers,
} from "@/lib/firebase/hooks";
import { localDate, tsMillis } from "@/lib/utils";
import type { Client } from "@/types";

interface Item {
  label: string;
  value: string | number;
  sub?: string;
}

/** Big numbers, small uppercase labels — the same rhythm as the cabin summary. */
export function ProfileStats() {
  const { role } = useSession();
  if (role === "admin") return <AdminStats />;
  if (role === "client") return <ClientStats />;
  return <EmployeeStats />;
}

function Strip({ items, loading }: { items: Item[]; loading?: boolean }) {
  return (
    <section aria-label="At a glance" className="reveal mt-10 grid grid-cols-2 border-t border-line sm:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="border-b border-line py-5 pr-4 sm:border-b-0">
          <span className="label block">{it.label}</span>
          {loading ? (
            <span className="mt-2 block h-[22px] w-12 animate-pulse rounded bg-hover" />
          ) : (
            <span className="mt-2 block text-[26px] leading-none tracking-[-0.01em]">
              {it.value}
              {it.sub && <span className="ml-1.5 text-[13px] tracking-normal text-muted">{it.sub}</span>}
            </span>
          )}
        </div>
      ))}
    </section>
  );
}

function EmployeeStats() {
  const { uid } = useSession();
  const tasks = useMyTasks(uid);
  const updates = useMyDailyUpdates(uid);
  const dates = new Set(updates.data.map((u) => u.date));
  const streak = updateStreak(dates);
  return (
    <Strip
      loading={tasks.loading || updates.loading}
      items={[
        { label: "Tasks done", value: tasks.data.filter((t) => t.status === "done").length },
        { label: "Open tasks", value: tasks.data.filter((t) => t.status !== "done").length },
        { label: "Updates", value: updates.data.length },
        { label: "Streak", value: streak, sub: streak === 1 ? "day" : "days" },
      ]}
    />
  );
}

function AdminStats() {
  const today = localDate();
  const users = useUsers();
  const tasks = useAllTasks();
  const clients = useClients();
  const updates = useDailyUpdatesSince(today);
  const team = users.data.filter((u) => u.role === "employee" && u.status === "active");
  return (
    <Strip
      loading={users.loading || tasks.loading}
      items={[
        { label: "Team", value: team.length },
        { label: "Open tasks", value: tasks.data.filter((t) => t.status !== "done").length },
        { label: "Clients", value: clients.data.filter((c) => c.status === "active").length },
        { label: "Updates today", value: updates.data.filter((u) => u.date === today).length, sub: `of ${team.length}` },
      ]}
    />
  );
}

function ClientStats() {
  const { uid } = useSession();
  const { byId } = useInboxData();
  const client = useDoc<Client>(`clients/${uid}`);
  const room = byId.get(`client_${uid}`);
  const team = Object.values(room?.memberInfo ?? {}).filter((m) => m.role === "employee").length;
  const started = client.data?.createdAt ? tsMillis(client.data.createdAt) : null;
  const age = started ? Math.max(0, Math.floor((Date.now() - started) / 86_400_000)) : null;
  return (
    <Strip
      loading={client.loading}
      items={[
        { label: "Project", value: client.data?.projectName ? "Active" : "—" },
        { label: "Project age", value: age ?? "—", sub: age === null ? undefined : age === 1 ? "day" : "days" },
        { label: "Your team", value: team, sub: team === 1 ? "person" : "people" },
        {
          label: "Started",
          value: started ? new Date(started).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "—",
        },
      ]}
    />
  );
}
