"use client";

import { useMemo } from "react";
import { useActivity } from "@/components/activity/ActivityProvider";
import { useSession } from "@/components/auth/SessionProvider";
import { ClientProjects, NotificationPrompt, TodayUpdate } from "@/components/employee/EmployeeDashboard";
import { useNow } from "@/components/ui/bits";
import { IconBell, IconCalendar, IconDoor, IconTasks, IconTodo, IconUpdate } from "@/components/ui/icons";
import { TEAM_ID } from "@/lib/chat";
import { useMyClients, useMyDailyUpdates, useMyTasks, useMyWaitingCalls, useMyWaitingUpdateRequests, useStaff } from "@/lib/firebase/hooks";
import { addDays, localDate, timeAgo, tsMillis } from "@/lib/utils";
import type { Task } from "@/types";
import { ProjectDueSoon } from "@/components/projects/ProjectExtras";
import { CalendarHomeCard } from "@/components/calendar/CalendarWidgets";
import { HomeScaffold } from "./HomeScaffold";
import { clock, dueInfo, QuickBox, timePill, type AgendaItem } from "./HomeParts";

export function EmployeeHome() {
  const { uid, profile } = useSession();
  const { unreadCount: activity } = useActivity();
  const now = useNow(30_000);
  const today = localDate(new Date(now));
  const tomorrow = addDays(today, 1);
  const { data: tasks, loading } = useMyTasks(uid);
  const { data: calls } = useMyWaitingCalls(uid);
  const { data: requests } = useMyWaitingUpdateRequests(uid);
  const { data: updates } = useMyDailyUpdates(uid);
  const { data: staff } = useStaff();
  const { data: clients } = useMyClients(uid);

  const people = useMemo(() => new Map(staff.map((u) => [u.id, u])), [staff]);
  const staffLite = useMemo(
    () =>
      staff
        .filter((u) => u.status === "active")
        .map((u) => ({ id: u.id, name: u.name, role: u.role, photo: u.photoThumb ?? u.photo, avatarTint: u.avatarTint, jobRole: u.jobRole })),
    [staff],
  );

  const taskItem = (t: Task): AgendaItem => {
    const d = dueInfo(t.dueDate, today);
    const by = people.get(t.assignedBy);
    const active = t.status === "in_progress" && d.group !== "overdue";
    return {
      id: `task:${t.id}`,
      kind: "task",
      task: t,
      title: t.title,
      at: Date.parse(t.dueDate || "9999-12-31"),
      group: t.status === "done" ? "earlier" : d.group,
      when: `${t.status === "in_progress" ? "In progress · " : ""}${d.when}`,
      pill: t.status === "done" ? { label: "Done", tone: "now" } : active ? { label: "In progress", tone: "now" } : d.pill,
      bar: active ? "green" : d.bar,
      icon: <IconTasks size={18} />,
      person: by,
      from: by ? `Task from ${by.name.split(" ")[0]}` : "Task",
    };
  };

  const { todayItems, tomorrowItems, upcoming } = useMemo(() => {
    const todayItems: AgendaItem[] = [];
    const tomorrowItems: AgendaItem[] = [];
    const upcoming: AgendaItem[] = [];
    for (const c of calls) {
      const at = tsMillis(c.calledAt) || now;
      const by = people.get(c.calledBy);
      todayItems.push({
        id: `call:${c.id}`,
        kind: "call",
        call: c,
        title: "You’re called to the cabin",
        at,
        group: "today",
        when: `${by?.name.split(" ")[0] ?? "Your admin"} · ${timeAgo(c.calledAt, now)}`,
        pill: timePill(at, now) ?? { label: "Waiting", tone: "now" },
        bar: "green",
        icon: <IconDoor size={18} />,
        person: by,
      });
    }
    for (const r of requests) {
      const at = tsMillis(r.requestedAt) || now;
      const by = r.requestedBy === "auto" ? null : people.get(r.requestedBy);
      todayItems.push({
        id: `request:${r.id}`,
        kind: "request",
        request: r,
        title: `${by?.name.split(" ")[0] ?? "Your admin"} is asking for an update`,
        at,
        group: "today",
        when: `${r.source === "auto" ? "Hourly check-in" : "Requested"} · ${clock(at)}`,
        pill: timePill(at, now) ?? { label: "Reply", tone: "due" },
        bar: "orange",
        icon: <IconUpdate size={18} />,
        person: by,
      });
    }
    for (const t of tasks) {
      if (t.status === "done") continue;
      const item = taskItem(t);
      if (t.dueDate === today) todayItems.push(item);
      else if (t.dueDate === tomorrow) tomorrowItems.push(item);
      else upcoming.push(item);
    }
    upcoming.sort((a, b) => (a.group === "overdue" ? 0 : 1) - (b.group === "overdue" ? 0 : 1) || a.at - b.at);
    return { todayItems, tomorrowItems, upcoming };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calls, requests, tasks, people, today, tomorrow, now]);

  const dueToday = tasks.filter((t) => t.status !== "done" && t.dueDate === today).length;
  const overdue = tasks.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const mine = updates.find((u) => u.date === today);
  const left = loading ? null : dueToday + overdue + calls.length + requests.length + (mine ? 0 : 1);
  const submittedAt = mine ? tsMillis(mine.updatedAt ?? mine.createdAt) : 0;

  return (
    <>
      <NotificationPrompt />
      <HomeScaffold
        extraLeft={<><ProjectDueSoon /><CalendarHomeCard /></>}
        name={profile?.name}
        left={left}
        quickBox={<QuickBox candidates={staffLite} roomId={TEAM_ID} roomLabel="#Team" />}
        suggested={[
          { key: "cal", icon: <IconCalendar size={20} />, label: "Calendar", detail: `${dueToday} ${dueToday === 1 ? "task" : "tasks"} due today`, href: "/dashboard/tasks" },
          { key: "todo", icon: <IconTodo size={20} />, label: "To-dos", detail: `${overdue} ${overdue === 1 ? "item" : "items"} overdue`, href: "/dashboard/tasks", tone: overdue ? "danger" : "default" },
          { key: "act", icon: <IconBell size={20} />, label: "Activity", detail: `${activity} unread ${activity === 1 ? "notification" : "notifications"}`, href: "/dashboard/activity" },
          {
            key: "upd",
            icon: <IconUpdate size={20} />,
            label: "Daily update",
            detail: mine ? `Submitted ${submittedAt ? clock(submittedAt) : ""}`.trim() : "Not submitted yet",
            onClick: () => document.getElementById("update")?.scrollIntoView({ behavior: "smooth", block: "center" }),
          },
        ]}
        groups={[
          { key: "today", label: "Today", items: todayItems },
          { key: "tomorrow", label: "Tomorrow", items: tomorrowItems, defaultOpen: tomorrowItems.length > 0 && todayItems.length < 4 },
        ]}
        upcoming={upcoming}
        agendaOpenHref="/dashboard/tasks"
        agendaEmpty="Nothing due today. Enjoy the calm."
        people={people}
        tasks={tasks}
        clients={clients}
        taskItem={taskItem}
        below={
          <div className="mt-6 grid items-start gap-5 lg:grid-cols-2 xl:gap-6">
            <TodayUpdate today={today} />
            <ClientProjects />
          </div>
        }
      />
    </>
  );
}
