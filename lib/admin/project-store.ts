import "server-only";
import { FieldValue, type Transaction } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { projectProgress } from "@/lib/projects";
import type { Project, ProjectDraft } from "@/lib/projects";
import type { Task } from "@/types";

export function writeProjectViews(tx: Transaction, id: string, p: ProjectDraft & { archived: boolean; accessIds: string[]; clientName?: string }, tasks: Pick<Task, "status">[]) {
  const summary = { name: p.name, code: p.code, clientId: p.clientId, clientName: p.clientName ?? "", status: p.status, priority: p.priority, startDate: p.startDate, dueDate: p.dueDate,
    leadIds: p.leadIds, memberIds: p.memberIds, tags: p.tags, color: p.color, archived: p.archived, accessIds: p.accessIds, updatedAt: FieldValue.serverTimestamp(), ...projectProgress(p, tasks) };
  tx.set(adminDb().doc(`projectSummaries/${id}`), summary);
  tx.set(adminDb().doc(`clientProjects/${id}`), { clientId: p.clientId, clientVisible: p.clientVisible, name: p.name, status: p.status, progress: summary.progress,
    dueDate: p.dueDate, milestones: p.milestones.map(({ id, title, dueDate, done }) => ({ id, title, dueDate, done })), archived: p.archived });
}
export function addProjectActivity(tx: Transaction, id: string, actor: { uid: string; name: string }, type: string, text: string) {
  tx.set(adminDb().collection(`projects/${id}/activity`).doc(), { type, byId: actor.uid, byName: actor.name, text, at: FieldValue.serverTimestamp() });
}
export const projectAccess = (p: Pick<Project, "leadIds" | "memberIds">, uid: string) => [...p.leadIds, ...p.memberIds].includes(uid);
