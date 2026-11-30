"use client";

import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { useMemo } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { db } from "./client";
import { useDoc, useSnapshot } from "./hooks";
import { useProjectSummaries } from "./project-hooks";
import {
  addDaysTo,
  DEFAULT_CALENDAR_SETTINGS,
  effectiveTeams,
  MAX_SPAN_DAYS,
  type CalActor,
  type CalendarComment,
  type CalendarItem,
  type CalendarNotification,
  type CalendarSettings,
  type CalendarTeam,
  type ClientCalendarItem,
} from "@/lib/calendar";
import type { JobRole } from "@/types";

export type TeamView = CalendarTeam | "all";

/**
 * Staff: every item that can show in [from, to] — dated ones (looking back far enough for
 * multi-day items) plus every recurring series (expanded on the client).
 */
export function useCalendarItems(from: string, to: string, team: TeamView, enabled = true) {
  const lookback = addDaysTo(from, -MAX_SPAN_DAYS);
  const dated = useSnapshot<CalendarItem>(
    () => {
      if (!enabled) return null;
      const col = collection(db(), "calendarItems");
      return team === "all"
        ? query(col, where("date", ">=", lookback), where("date", "<=", to))
        : query(col, where("team", "==", team), where("date", ">=", lookback), where("date", "<=", to));
    },
    `calItems:${enabled}:${team}:${lookback}:${to}`,
  );
  const series = useSnapshot<CalendarItem>(
    () => {
      if (!enabled) return null;
      const col = collection(db(), "calendarItems");
      return team === "all" ? query(col, where("recurring", "==", true)) : query(col, where("team", "==", team), where("recurring", "==", true));
    },
    `calSeries:${enabled}:${team}`,
  );
  const data = useMemo(() => {
    const map = new Map<string, CalendarItem>();
    [...dated.data, ...series.data].forEach((i) => map.set(i.id, i));
    return [...map.values()];
  }, [dated.data, series.data]);
  return { data, loading: dated.loading || series.loading, error: dated.error ?? series.error };
}

export const useCalendarItem = (id: string | null) => useDoc<CalendarItem>(id ? `calendarItems/${id}` : null);

export function useProjectCalendar(projectId: string | null) {
  return useSnapshot<CalendarItem>(
    () => (projectId ? query(collection(db(), "calendarItems"), where("projectId", "==", projectId), orderBy("date")) : null),
    `calProject:${projectId}`,
  );
}

/** Items I'm assigned to (home agenda, reminders). */
export function useMyCalendarItems(uid: string | null) {
  return useSnapshot<CalendarItem>(
    () => (uid ? query(collection(db(), "calendarItems"), where("assigneeIds", "array-contains", uid)) : null),
    `calMine:${uid}`,
  );
}

/** Client: their own client-visible items (safe projection). */
export function useClientCalendar(uid: string | null) {
  return useSnapshot<ClientCalendarItem>(
    () => (uid ? query(collection(db(), "clientCalendar"), where("clientId", "==", uid), where("clientVisible", "==", true), orderBy("date")) : null),
    `calClient:${uid}`,
  );
}

export function useCalendarComments(itemId: string | null, clientOnly: boolean) {
  return useSnapshot<CalendarComment>(
    () => {
      if (!itemId) return null;
      const col = collection(db(), "calendarItems", itemId, "comments");
      return clientOnly ? query(col, where("clientVisible", "==", true), orderBy("at"), limit(300)) : query(col, orderBy("at"), limit(300));
    },
    `calComments:${itemId}:${clientOnly}`,
  );
}

export function useCalendarSettings(enabled = true) {
  const { data, loading } = useDoc<CalendarSettings>(enabled ? "settings/calendar" : null);
  return { settings: { ...DEFAULT_CALENDAR_SETTINGS, ...data }, loading };
}

export function useMyNotifications(uid: string | null) {
  return useSnapshot<CalendarNotification>(
    () => (uid ? query(collection(db(), "notifications"), where("uid", "==", uid), orderBy("at", "desc"), limit(60)) : null),
    `notifications:${uid}`,
  );
}

/**
 * Who I am to the calendar: my effective teams (users.teams, else my job role's team) and
 * the projects I lead (project leads may edit any item linked to their project).
 */
export function useCalendarActor(): { actor: CalActor; leads: Set<string>; ready: boolean } {
  const { uid, role, profile } = useSession();
  const staff = role !== "client";
  const roles = useSnapshot<JobRole>(() => (staff ? query(collection(db(), "jobRoles")) : null), `calJobRoles:${staff}`);
  const { data: projects } = useProjectSummaries();
  const teams = useMemo<CalendarTeam[]>(
    () => (role === "admin" ? ["creative", "development"] : staff ? effectiveTeams(profile, roles.data) : []),
    [role, staff, profile, roles.data],
  );
  const leads = useMemo(() => new Set(projects.filter((p) => p.leadIds?.includes(uid)).map((p) => p.id)), [projects, uid]);
  const actor = useMemo(() => ({ uid, role, teams }), [uid, role, teams]);
  return { actor, leads, ready: staff ? !!profile && !roles.loading : true };
}
