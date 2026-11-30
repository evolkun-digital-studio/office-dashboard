import type { Timestamp } from "firebase/firestore";
import type { Task } from "@/types";

export const PROJECT_STATUSES = ["planning", "active", "on_hold", "review", "completed", "cancelled"] as const;
export type ProjectStatus = typeof PROJECT_STATUSES[number];
export const PROJECT_COLORS = ["#a9cfff", "#a9ddd0", "#c9b8ed", "#f2c9ac", "#e8b8ca", "#b4d8e6", "#ded19d", "#bfc9d6"] as const;
export const statusLabel = (value: string) => value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
export interface Milestone { id: string; title: string; dueDate: string; done: boolean; doneAt?: Timestamp | null }
export interface ProjectDraft {
  name: string; code: string; description: string; clientId: string; status: ProjectStatus;
  priority: "low" | "medium" | "high"; startDate: string; dueDate: string;
  leadIds: string[]; memberIds: string[]; tags: string[]; color: string;
  progressMode: "auto" | "manual"; manualProgress: number;
  milestones: Omit<Milestone, "doneAt">[]; links: { label: string; url: string }[]; clientVisible: boolean;
}
export interface Project extends Omit<ProjectDraft, "milestones"> {
  id: string; deleting?: boolean; clientName?: string; milestones: Milestone[]; accessIds: string[]; conversationId: string;
  createdBy: string; createdAt: Timestamp | null; updatedAt: Timestamp | null; archived: boolean;
}
export interface ProjectSummary extends Pick<Project, "id" | "name" | "code" | "clientId" | "status" | "priority" | "startDate" | "dueDate" | "leadIds" | "memberIds" | "tags" | "color" | "archived" | "accessIds" | "updatedAt"> {
  clientName?: string; progress: number; taskCount: number; doneTasks: number; openTasks: number; doneMilestones: number; milestoneCount: number;
}
export interface ClientProject { id: string; clientId: string; clientVisible: boolean; name: string; status: ProjectStatus; progress: number; dueDate: string; milestones: Omit<Milestone, "doneAt">[]; archived: boolean }
export interface ProjectActivity { id: string; type: string; byId: string; byName: string; text: string; at: Timestamp | null }
export interface ProjectSettings { employeesCanSeeAll: boolean; employeesCanCreate: boolean }
export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = { employeesCanSeeAll: true, employeesCanCreate: false };

export function projectProgress(project: Pick<ProjectDraft, "progressMode" | "manualProgress" | "milestones">, tasks: Pick<Task, "status">[]) {
  const doneTasks = tasks.filter((t) => t.status === "done").length;
  const doneMilestones = project.milestones.filter((m) => m.done).length;
  const total = tasks.length + project.milestones.length;
  return { progress: project.progressMode === "manual" ? Math.max(0, Math.min(100, project.manualProgress || 0)) : total ? Math.round((doneTasks + doneMilestones) / total * 100) : 0,
    doneTasks, taskCount: tasks.length, openTasks: tasks.length - doneTasks, doneMilestones, milestoneCount: project.milestones.length };
}
export function dueLabel(project: { dueDate: string; status: ProjectStatus }, today: string) {
  if (!project.dueDate) return "No due date";
  const days = Math.round((Date.parse(project.dueDate) - Date.parse(today)) / 86400000);
  if (days < 0 && !["completed", "cancelled"].includes(project.status)) return `Overdue ${-days} day${days === -1 ? "" : "s"}`;
  return days === 0 ? "Due today" : days > 0 ? `Due in ${days} days` : `Due ${project.dueDate}`;
}
export function projectDraft(p?: Project): ProjectDraft {
  return { name: p?.name ?? "", code: p?.code ?? "", description: p?.description ?? "", clientId: p?.clientId ?? "", status: p?.status ?? "planning", priority: p?.priority ?? "medium",
    startDate: p?.startDate ?? "", dueDate: p?.dueDate ?? "", leadIds: p?.leadIds ?? [], memberIds: p?.memberIds ?? [], tags: p?.tags ?? [], color: p?.color ?? PROJECT_COLORS[0],
    progressMode: p?.progressMode ?? "auto", manualProgress: p?.manualProgress ?? 0, milestones: (p?.milestones ?? []).map(({ id, title, dueDate, done }) => ({ id, title, dueDate, done })),
    links: (p?.links ?? []).map(({ label, url }) => ({ label, url })), clientVisible: p?.clientVisible ?? false };
}
export function validateProject(input: ProjectDraft): ProjectDraft {
  const text = (v: unknown, max: number, required = false) => {
    if (typeof v !== "string" || v.trim().length > max || (required && !v.trim())) throw new Error("Invalid project text.");
    return v.trim();
  };
  const ids = (v: unknown) => {
    if (!Array.isArray(v) || v.length > 100 || v.some((x) => typeof x !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(x))) throw new Error("Invalid project team.");
    return [...new Set(v)] as string[];
  };
  const date = (v: unknown) => {
    if (v === "") return "";
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw new Error("Invalid date.");
    return v;
  };
  if (!input || !PROJECT_STATUSES.includes(input.status) || !["low", "medium", "high"].includes(input.priority) || !["auto", "manual"].includes(input.progressMode)
      || !(PROJECT_COLORS as readonly string[]).includes(input.color) || typeof input.clientVisible !== "boolean" || !Number.isFinite(input.manualProgress) || input.manualProgress < 0 || input.manualProgress > 100) throw new Error("Invalid project options.");
  if (!Array.isArray(input.milestones) || input.milestones.length > 50 || !Array.isArray(input.links) || input.links.length > 10 || !Array.isArray(input.tags) || input.tags.length > 20) throw new Error("Too many milestones, links or tags.");
  const startDate = date(input.startDate), dueDate = date(input.dueDate);
  if (startDate && dueDate && startDate > dueDate) throw new Error("Due date must follow the start date.");
  const milestones = input.milestones.map((m) => {
    if (typeof m.done !== "boolean" || !/^[A-Za-z0-9_-]{1,50}$/.test(m.id)) throw new Error("Invalid milestone.");
    return { id: m.id, title: text(m.title, 140, true), dueDate: date(m.dueDate), done: m.done };
  });
  if (new Set(milestones.map((m) => m.id)).size !== milestones.length) throw new Error("Duplicate milestone ids.");
  return { name: text(input.name, 100, true), code: text(input.code, 20, true), description: text(input.description, 4000), clientId: text(input.clientId, 128), status: input.status, priority: input.priority,
    startDate, dueDate, leadIds: ids(input.leadIds), memberIds: ids(input.memberIds), tags: [...new Set(input.tags.map((t) => text(t, 30, true)))], color: input.color,
    progressMode: input.progressMode, manualProgress: Math.round(input.manualProgress), milestones,
    links: input.links.map((l) => { const url = text(l.url, 1000, true); if (!/^https?:\/\//.test(url)) throw new Error("Links must use http or https."); new URL(url); return { label: text(l.label, 80, true), url }; }), clientVisible: input.clientVisible };
}
