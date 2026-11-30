"use client";
import { collection, orderBy, query, where, limit } from "firebase/firestore";
import { useSession } from "@/components/auth/SessionProvider";
import { db } from "./client";
import { useDoc, useSnapshot } from "./hooks";
import { DEFAULT_PROJECT_SETTINGS, type Project, type ProjectSummary, type ProjectSettings, type ProjectActivity, type ClientProject } from "@/lib/projects";
import type { Attachment, DailyUpdate, Task } from "@/types";

export function useProjectSettings() {
  const { data, loading } = useDoc<ProjectSettings>("settings/projects");
  return { settings: { ...DEFAULT_PROJECT_SETTINGS, ...data }, loading };
}
export function useProjectSummaries() {
  const { uid, role } = useSession();
  const { settings, loading } = useProjectSettings();
  return useSnapshot<ProjectSummary>(() => loading || role === "client" ? null : role === "admin" || settings.employeesCanSeeAll
    ? query(collection(db(), "projectSummaries")) : query(collection(db(), "projectSummaries"), where("accessIds", "array-contains", uid)), `projectSummaries:${uid}:${role}:${loading}:${settings.employeesCanSeeAll}`);
}
export const useProject = (id: string | null) => useDoc<Project>(id ? `projects/${id}` : null);
export const useProjectTasks = (id: string | null) => useSnapshot<Task>(() => id ? query(collection(db(), "tasks"), where("projectId", "==", id)) : null, `projectTasks:${id}`);
export const useProjectActivity = (id: string | null) => useSnapshot<ProjectActivity>(() => id ? query(collection(db(), `projects/${id}/activity`), orderBy("at", "desc"), limit(100)) : null, `projectActivity:${id}`);
export const useProjectUpdates = (id: string | null) => useSnapshot<DailyUpdate>(() => id ? query(collection(db(), "dailyUpdates"), where("projectId", "==", id)) : null, `projectUpdates:${id}`);
export const useProjectFiles = (id: string | null) => useSnapshot<Attachment & { id: string }>(() => id ? query(collection(db(), `projects/${id}/files`), orderBy("createdAt", "desc")) : null, `projectFiles:${id}`);
export function useClientProjects() {
  const { uid, role } = useSession();
  return useSnapshot<ClientProject>(() => role === "client" ? query(collection(db(), "clientProjects"), where("clientId", "==", uid), where("clientVisible", "==", true)) : null, `clientProjects:${uid}:${role}`);
}
