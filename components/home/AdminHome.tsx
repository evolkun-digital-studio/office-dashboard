"use client";

import { useMemo, useState } from "react";
import { useActivity } from "@/components/activity/ActivityProvider";
import { CabinBoard } from "@/components/admin/CabinBoard";
import { TaskModal } from "@/components/admin/TasksView";
import { useSession } from "@/components/auth/SessionProvider";
import { useInboxData } from "@/components/chat/InboxProvider";
import { useNow } from "@/components/ui/bits";
import { IconBell, IconCalendar, IconChat, IconDoc, IconDoor, IconTasks, IconTodo, IconUpdate } from "@/components/ui/icons";
import { isUnread, TEAM_ID } from "@/lib/chat";
import { useAllTasks, useClients, useDailyUpdatesSince, useOpenCalls, useUpdateRequestsSince, useUsers } from "@/lib/firebase/hooks";
import { addDays, localDate, timeAgo, tsMillis } from "@/lib/utils";
import type { AppUser, Task } from "@/types";
import { ProjectDueSoon } from "@/components/projects/ProjectExtras";
import { CalendarHomeCard } from "@/components/calendar/CalendarWidgets";
import { HomeScaffold } from "./HomeScaffold";
import { clock, dueInfo, QuickBox, timePill, type AgendaItem } from "./HomeParts";

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

export function AdminHome() {
  const { uid, profile } = useSession();
  const { conversations } = useInboxData();
  const { unreadCount: activity } = useActivity();
  const now = useNow(30_000);
  const today = localDate(new Date(now));
  const tomorrow = addDays(today, 1);
  const [since] = useState(startOfToday);
  const { data: users, loading: usersLoading } = useUsers();
  const { data: tasks, loading: tasksLoading } = useAllTasks();
  const { data: calls } = useOpenCalls();
  const { data: requests } = useUpdateRequestsSince(true, since);
  const { data: updates } = useDailyUpdatesSince(today);
  const { data: clients } = useClients();
  const [taskDialog, setTaskDialog] = useState<{ task: Task | null; init?: { title?: string; assignedTo?: string } } | null>(null);

  const people = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const employees = useMemo(() => users.filter((u) => u.role === "employee" && u.status === "active"), [users]);
  const staffLite = useMemo(
    () =>
      users
        .filter((u) => u.role !== "client" && u.status === "active")
        .map((u) => ({ id: u.id, name: u.name, role: u.role, photo: u.photoThumb ?? u.photo, avatarTint: u.avatarTint, jobRole: u.jobRole })),
    [users],
  );

  const taskItem = (t: Task): AgendaItem => {
    const d = dueInfo(t.dueDate, today);
    const who = people.get(t.assignedTo);
    return {
      id: `task:${t.id}`,
      kind: "task",
      task: t,
      title: t.title,
      at: Date.parse(t.dueDate || "9999-12-31"),
      group: d.group,
      when: `${who?.name ?? "Unassigned"} · ${d.when}`,
      pill: t.status === "in_progress" && d.group !== "overdue" ? { label: "In progress", tone: "now" } : d.pill,
      bar: t.status === "in_progress" && d.group !== "overdue" ? "green" : d.bar,
      icon: <IconTasks size={18} />,
      person: who,
      from: `Task for ${who?.name.split(" ")[0] ?? "the team"}`,
    };
  };

  const { todayItems, tomorrowItems, upcoming } = useMemo(() => {
    const todayItems: AgendaItem[] = [];
    const tomorrowItems: AgendaItem[] = [];
    const upcoming: AgendaItem[] = [];

    for (const c of calls) {
      const at = tsMillis(c.calledAt) || now;
      const who = people.get(c.employeeId);
      todayItems.push({
        id: `call:${c.id}`,
        kind: "call",
        call: c,
        title: `${who?.name ?? "Someone"} to the cabin`,
        at,
        group: "today",
        when: `Called ${timeAgo(c.calledAt, now)} · ${clock(at)}`,
        pill: c.status === "acknowledged" ? { label: "On the way", tone: "soon" } : (timePill(at, now) ?? { label: "Waiting", tone: "now" }),
        bar: "green",
        icon: <IconDoor size={18} />,
        person: who,
      });
    }

    for (const r of requests) {
      if (r.status === "cancelled" || r.dismissedAt) continue;
      const at = tsMillis(r.requestedAt) || now;
      const who = people.get(r.employeeId);
      todayItems.push({
        id: `request:${r.id}`,
        kind: "request",
        request: r,
        title: r.status === "answered" ? `${who?.name.split(" ")[0] ?? "Someone"} replied with an update` : `Update from ${who?.name ?? "someone"}`,
        at,
        group: "today",
        when: `${r.source === "auto" ? "Hourly check-in" : "Requested"} · ${clock(at)}`,
        pill: r.status === "answered" ? { label: "Replied", tone: "soon" } : { label: "Waiting", tone: "due" },
        bar: "orange",
        icon: <IconUpdate size={18} />,
        person: who,
      });
    }

    for (const c of conversations) {
      if (c.type !== "client" || !isUnread(c, uid)) continue;
      const at = tsMillis(c.lastMessageAt);
      const client = c.memberInfo?.[c.clientId ?? ""];
      todayItems.push({
        id: `room:${c.id}`,
        kind: "room",
        conversation: c,
        title: `${client?.name ?? "Client"} · ${c.title || "Client chat"}`,
        at,
        group: "today",
        when: `New message · ${clock(at)}`,
        pill: { label: "Unread", tone: "soon" },
        bar: "brand",
        icon: <IconChat size={18} />,
        person: client ? { ...client, id: c.clientId } : null,
      });
    }

    for (const t of tasks) {
      if (t.status === "done") continue;
      const item = taskItem(t);
      if (t.dueDate === today) todayItems.push(item);
      else if (t.dueDate === tomorrow) tomorrowItems.push(item);
      else if (item.group === "overdue" || (t.dueDate && t.dueDate <= addDays(today, 14))) upcoming.push(item);
    }
    todayItems.sort((a, b) => order(a) - order(b) || b.at - a.at);
    upcoming.sort((a, b) => (a.group === "overdue" ? 0 : 1) - (b.group === "overdue" ? 0 : 1) || a.at - b.at);
    return { todayItems, tomorrowItems, upcoming: upcoming.slice(0, 12) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calls, requests, conversations, tasks, people, today, tomorrow, uid, now]);

  const dueToday = tasks.filter((t) => t.status !== "done" && t.dueDate === today).length;
  const overdue = tasks.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const posted = new Set(updates.filter((u) => u.date === today).map((u) => u.employeeId));
  const notPosted = employees.filter((e) => !posted.has(e.id)).length;
  const waitingCalls = calls.filter((c) => c.status === "waiting").length;
  const waitingReqs = requests.filter((r) => r.status === "waiting").length;
  const unreadClients = conversations.filter((c) => c.type === "client" && isUnread(c, uid)).length;
  const left = usersLoading || tasksLoading ? null : dueToday + overdue + waitingCalls + waitingReqs + unreadClients;

  return (
    <>
      <HomeScaffold
        extraLeft={<><ProjectDueSoon /><CalendarHomeCard /></>}
        name={profile?.name}
        left={left}
        quickBox={
          <QuickBox
            candidates={staffLite}
            employees={employees}
            roomId={TEAM_ID}
            roomLabel="#Team"
            onAssignTask={(init) => setTaskDialog({ task: null, init })}
          />
        }
        suggested={[
          { key: "cal", icon: <IconCalendar size={20} />, label: "Calendar", detail: `${dueToday} ${dueToday === 1 ? "task" : "tasks"} due today`, href: "/admin/tasks" },
          { key: "todo", icon: <IconTodo size={20} />, label: "To-dos", detail: `${overdue} ${overdue === 1 ? "item" : "items"} overdue`, href: "/admin/tasks", tone: overdue ? "danger" : "default" },
          { key: "act", icon: <IconBell size={20} />, label: "Activity", detail: `${activity} unread ${activity === 1 ? "notification" : "notifications"}`, href: "/admin/activity" },
          {
            key: "upd",
            icon: <IconDoc size={20} />,
            label: "Updates",
            detail: notPosted ? `${notPosted} ${notPosted === 1 ? "person hasn’t" : "people haven’t"} posted today` : "Everyone has posted today",
            href: "/admin/updates",
          },
        ]}
        groups={[
          { key: "today", label: "Today", items: todayItems },
          { key: "tomorrow", label: "Tomorrow", items: tomorrowItems, defaultOpen: false },
        ]}
        upcoming={upcoming}
        agendaOpenHref="/admin/tasks"
        agendaMenu={[{ label: "Assign a task", onClick: () => setTaskDialog({ task: null }) }]}
        agendaEmpty="No calls, requests or tasks due today."
        people={people}
        tasks={tasks}
        clients={clients}
        onEditTask={(t) => setTaskDialog({ task: t })}
        taskItem={taskItem}
        below={
          <div className="mt-6">
            <CabinBoard />
          </div>
        }
      />
      {taskDialog && (
        <TaskModal
          task={taskDialog.task}
          initial={taskDialog.init}
          employees={employees}
          people={people as Map<string, AppUser>}
          onClose={() => setTaskDialog(null)}
        />
      )}
    </>
  );
}

/** Calls first, then requests, client messages, tasks. */
function order(i: AgendaItem) {
  return i.kind === "call" ? 0 : i.kind === "request" ? 1 : i.kind === "room" ? 2 : 3;
}
