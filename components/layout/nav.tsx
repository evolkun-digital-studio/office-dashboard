"use client";

import { useEffect } from "react";
import {
  IconBell,
  IconBriefcase,
  IconCalendar,
  IconChat,
  IconDoc,
  IconHome,
  IconSettings,
  IconTasks,
  IconUser,
  IconUsers,
} from "@/components/ui/icons";
import type { Role } from "@/types";

export interface NavItem {
  href: string;
  label: string;
  icon: (p: { size?: number; className?: string }) => React.ReactNode;
  badge?: "chat" | "activity";
}

export interface CreateAction {
  label: string;
  href: string;
  /** Fired as an "office:create" event so a page that's already open can react. */
  intent?: CreateIntent;
}

export type CreateIntent = "task" | "employee" | "client" | "update" | "project" | "group" | "calendar";

export interface RoleNav {
  base: string;
  primary: NavItem[];
  more: NavItem[];
  create: CreateAction[];
}

export function navFor(role: Role): RoleNav {
  if (role === "admin") {
    return {
      base: "/admin",
      primary: [
        { href: "/admin", label: "Home", icon: IconHome },
        { href: "/admin/chat", label: "Chat", icon: IconChat, badge: "chat" },
        { href: "/admin/activity", label: "Activity", icon: IconBell, badge: "activity" },
        { href: "/admin/tasks", label: "Tasks", icon: IconTasks },
        { href: "/admin/projects", label: "Projects", icon: IconBriefcase },
        { href: "/admin/calendar", label: "Calendar", icon: IconCalendar },
      ],
      more: [
        { href: "/admin/team", label: "Team", icon: IconUsers },
        { href: "/admin/clients", label: "Clients", icon: IconBriefcase },
        { href: "/admin/updates", label: "Updates", icon: IconDoc },
        { href: "/admin/settings", label: "Settings", icon: IconSettings },
        { href: "/admin/profile", label: "Profile", icon: IconUser },
      ],
      create: [
        { label: "New project", href: "/admin/projects?new=project", intent: "project" },
        { label: "New calendar item", href: "/admin/calendar?new=calendar", intent: "calendar" },
        { label: "New task", href: "/admin/tasks?new=1", intent: "task" },
        { label: "New team member", href: "/admin/team?new=1", intent: "employee" },
        { label: "New client", href: "/admin/clients?new=1", intent: "client" },
        { label: "New group", href: "/admin/chat?new=group", intent: "group" },
      ],
    };
  }
  if (role === "employee") {
    return {
      base: "/dashboard",
      primary: [
        { href: "/dashboard", label: "Home", icon: IconHome },
        { href: "/dashboard/chat", label: "Chat", icon: IconChat, badge: "chat" },
        { href: "/dashboard/activity", label: "Activity", icon: IconBell, badge: "activity" },
        { href: "/dashboard/tasks", label: "Tasks", icon: IconTasks },
        { href: "/dashboard/projects", label: "Projects", icon: IconBriefcase },
        { href: "/dashboard/calendar", label: "Calendar", icon: IconCalendar },
      ],
      more: [{ href: "/dashboard/profile", label: "Profile", icon: IconUser }],
      create: [
        { label: "New daily update", href: "/dashboard?new=update#update", intent: "update" },
        { label: "New calendar item", href: "/dashboard/calendar?new=calendar", intent: "calendar" },
        { label: "New message", href: "/dashboard/chat" },
        { label: "New group", href: "/dashboard/chat?new=group", intent: "group" },
      ],
    };
  }
  return {
    base: "/client",
    primary: [
      { href: "/client", label: "Home", icon: IconHome },
      { href: "/client/chat", label: "Chat", icon: IconChat, badge: "chat" },
      { href: "/client/activity", label: "Activity", icon: IconBell, badge: "activity" },
      { href: "/client/calendar", label: "Calendar", icon: IconCalendar },
    ],
    more: [{ href: "/client/profile", label: "Profile", icon: IconUser }],
    create: [{ label: "New message", href: "/client/chat" }],
  };
}

export function isActivePath(pathname: string, href: string, base: string) {
  return href === base ? pathname === base || pathname === `${base}/` : pathname === href || pathname.startsWith(`${href}/`);
}

/** Chat screens fill the whole content panel. */
export function isFullScreenRoute(pathname: string) {
  return /^\/(admin|dashboard|client)\/chat\/?$/.test(pathname);
}

/** Every page title, for the top bar (mobile) and the history list. */
export function titleFor(pathname: string): string {
  const seg = pathname.split("/").filter(Boolean);
  const last = seg[1];
  const map: Record<string, string> = {
    chat: "Chat",
    activity: "Activity",
    tasks: "Tasks",
    projects: "Projects",
    calendar: "Calendar",
    team: "Team",
    clients: "Clients",
    updates: "Updates",
    settings: "Settings",
    profile: "Profile",
  };
  return last ? (map[last] ?? "Office") : "Home";
}

const CREATE_EVENT = "office:create";

export function emitCreate(intent: CreateIntent) {
  window.dispatchEvent(new CustomEvent(CREATE_EVENT, { detail: intent }));
}

/**
 * Opens a page's "create" dialog when the quick-create menu asks for it: on arrival via
 * ?new=1 (or ?new=<intent>), or while the page is already open (custom event).
 */
export function useCreateIntent(intent: CreateIntent, open: () => void) {
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("new");
    if (p === "1" || p === intent) {
      open();
      const url = new URL(window.location.href);
      url.searchParams.delete("new");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    const on = (e: Event) => (e as CustomEvent<CreateIntent>).detail === intent && open();
    window.addEventListener(CREATE_EVENT, on);
    return () => window.removeEventListener(CREATE_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent]);
}
