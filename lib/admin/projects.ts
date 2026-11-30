"use server";

import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSession, requireAdmin } from "./session";
import { fail, memberInfoOf } from "./shared";
import { addProjectActivity, writeProjectViews } from "./project-store";
import { DEFAULT_PROJECT_SETTINGS, projectDraft, validateProject, type Project, type ProjectDraft, type ProjectSettings, type ProjectStatus } from "@/lib/projects";
import { removeStoragePrefix } from "@/lib/supabase/server";
import type { ActionResult, Task } from "@/types";

export async function saveProject(id: string | null, input: ProjectDraft): Promise<ActionResult<{ id: string }>> {
  return persistProject(id, input);
}
async function persistProject(id: string | null, input: ProjectDraft | null, update?: (draft: ProjectDraft) => ProjectDraft): Promise<ActionResult<{ id: string }>> {
  try {
    const actor = await getSession();
    if (!actor || actor.role === "client") throw new Error("Not authorised");
    const db = adminDb(), ref = id ? db.collection("projects").doc(id) : db.collection("projects").doc();
    await db.runTransaction(async (tx) => {
      const before = await tx.get(ref), settings = await tx.get(db.doc("settings/projects"));
      if (id && !before.exists) throw new Error("Project not found.");
      const old = before.data() as Project | undefined;
      if (old?.deleting) throw new Error("Project deletion is in progress.");
      const draft = validateProject(update && old ? update(projectDraft(old)) : input!);
      if (old ? actor.role !== "admin" && !old.leadIds.includes(actor.uid)
        : actor.role !== "admin" && !(settings.get("employeesCanCreate") ?? false)) throw new Error("Only admins or project leads may edit this project.");
      if (!old && actor.role === "employee" && !draft.leadIds.includes(actor.uid)) draft.leadIds.push(actor.uid);
      if (!draft.leadIds.length) draft.leadIds = [actor.uid];
      const accessIds = [...new Set([...draft.leadIds, ...draft.memberIds])];
      if (accessIds.length > 100) throw new Error("Projects can include up to 100 people.");
      const users = await tx.getAll(...accessIds.map((uid) => db.doc(`users/${uid}`)));
      if (users.some((s) => !s.exists || s.get("status") !== "active" || !["admin", "employee"].includes(s.get("role")))) throw new Error("Choose active team members only.");
      let clientName = "";
      if (draft.clientId) {
        const client = await tx.get(db.doc(`clients/${draft.clientId}`));
        if (!client.exists || client.get("status") === "removed") throw new Error("Client not found.");
        clientName = client.get("name") ?? "";
      }
      const tasks = await tx.get(db.collection("tasks").where("projectId", "==", ref.id));
      const groupRef = old?.conversationId ? db.doc(`conversations/${old.conversationId}`) : db.collection("conversations").doc(`group_${db.collection("conversations").doc().id}`);
      const group = await tx.get(groupRef);
      const milestones = draft.milestones.map((m) => ({ ...m, doneAt: m.done ? old?.milestones.find((x) => x.id === m.id && x.done)?.doneAt ?? Timestamp.now() : null }));
      const project = { ...draft, clientName, milestones, accessIds, archived: old?.archived ?? false };
      tx.set(ref, { ...project, conversationId: groupRef.id, createdBy: old?.createdBy ?? actor.uid,
        createdAt: old?.createdAt ?? FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      writeProjectViews(tx, ref.id, project, tasks.docs.map((d) => d.data() as Task));
      const info = Object.fromEntries(users.map((s) => [s.id, memberInfoOf(s)]));
      const joinedAt = Object.fromEntries(accessIds.map((uid) => [uid, group.get("joinedAt")?.[uid] ?? Timestamp.now()]));
      tx.set(groupRef, { type: "group", name: draft.name.slice(0, 50), title: draft.name.slice(0, 50), description: `Project ${draft.code}`, avatar: draft.color,
        projectId: ref.id, members: accessIds, groupAdmins: draft.leadIds, memberInfo: info, joinedAt, archived: project.archived,
        createdBy: group.get("createdBy") ?? actor.uid, createdAt: group.get("createdAt") ?? FieldValue.serverTimestamp() }, { merge: true });
      const text = !old ? "Created the project" : old.status !== draft.status ? `Changed status to ${draft.status.replaceAll("_", " ")}`
        : draft.milestones.some((m) => m.done && !old.milestones.find((x) => x.id === m.id)?.done) ? "Completed a milestone"
        : JSON.stringify(old.accessIds) !== JSON.stringify(accessIds) ? "Updated the project team" : "Updated project details";
      addProjectActivity(tx, ref.id, actor, !old ? "created" : "updated", text);
      if (!group.exists || old?.name !== draft.name || JSON.stringify(old?.accessIds) !== JSON.stringify(accessIds)) {
        tx.update(groupRef, { lastMessage: `${actor.name} ${group.exists ? "updated the project group" : "created the project group"}`.slice(0, 140), lastMessageAt: FieldValue.serverTimestamp(), lastSenderId: "system" });
        tx.set(groupRef.collection("messages").doc(), { senderId: "system", senderName: "", senderRole: "admin", system: true,
          text: `${actor.name} ${group.exists ? "updated the project group" : "created the project group"}`, createdAt: FieldValue.serverTimestamp() });
      }
    });
    return { ok: true, data: { id: ref.id } };
  } catch (error) { return fail(error); }
}

/** Read and mutate in one transaction so a removed lead cannot replay an old draft. */
export async function setProjectStatus(id: string, status: ProjectStatus): Promise<ActionResult> {
  return mutateProject(id, (draft) => ({ ...draft, status }));
}
export async function toggleMilestone(id: string, milestoneId: string, done: boolean): Promise<ActionResult> {
  return mutateProject(id, (draft) => ({ ...draft, milestones: draft.milestones.map((m) => m.id === milestoneId ? { ...m, done } : m) }));
}
async function mutateProject(id: string, update: (draft: ProjectDraft) => ProjectDraft): Promise<ActionResult> {
  const result = await persistProject(id, null, update);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

export async function archiveProject(id: string, archived: boolean): Promise<ActionResult> {
  try {
    const actor = await requireAdmin(), db = adminDb();
    if (typeof archived !== "boolean") throw new Error("Invalid archive setting.");
    await db.runTransaction(async (tx) => {
      const ref = db.doc(`projects/${id}`), snap = await tx.get(ref);
      if (!snap.exists) throw new Error("Project not found.");
      const p = snap.data() as Project, tasks = await tx.get(db.collection("tasks").where("projectId", "==", id));
      tx.update(ref, { archived, updatedAt: FieldValue.serverTimestamp() });
      writeProjectViews(tx, id, { ...p, archived }, tasks.docs.map((d) => d.data() as Task));
      tx.update(db.doc(`conversations/${p.conversationId}`), { archived });
      addProjectActivity(tx, id, actor, "archived", archived ? "Archived the project" : "Restored the project");
    });
    return { ok: true };
  } catch (error) { return fail(error); }
}
export async function duplicateProject(id: string): Promise<ActionResult<{ id: string }>> {
  try {
    await requireAdmin();
    const snap = await adminDb().doc(`projects/${id}`).get();
    if (!snap.exists) throw new Error("Project not found.");
    const draft = projectDraft(snap.data() as Project);
    return saveProject(null, { ...draft, name: `${draft.name.slice(0, 90)} (copy)`, status: "planning", milestones: draft.milestones.map((m) => ({ ...m, done: false })) });
  } catch (error) { return fail(error); }
}
export async function deleteProject(id: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const db = adminDb(), ref = db.doc(`projects/${id}`), snap = await ref.get();
    if (!snap.exists) throw new Error("Project not found.");
    await ref.update({ deleting: true, archived: true });
    await removeStoragePrefix(`projects/${id}`);
    const tasks = await db.collection("tasks").where("projectId", "==", id).get();
    for (let i = 0; i < tasks.size; i += 400) {
      const batch = db.batch(); tasks.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { projectId: FieldValue.delete() })); await batch.commit();
    }
    const batch = db.batch();
    batch.delete(db.doc(`projectSummaries/${id}`)); batch.delete(db.doc(`clientProjects/${id}`));
    if (snap.get("conversationId")) batch.update(db.doc(`conversations/${snap.get("conversationId")}`), { archived: true, projectId: FieldValue.delete() });
    await batch.commit();
    await db.recursiveDelete(ref);
    return { ok: true };
  } catch (error) { return fail(error); }
}
export async function saveProjectSettings(input: ProjectSettings): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (typeof input.employeesCanCreate !== "boolean" || typeof input.employeesCanSeeAll !== "boolean") throw new Error("Invalid settings.");
    await adminDb().doc("settings/projects").set({ ...DEFAULT_PROJECT_SETTINGS, employeesCanCreate: input.employeesCanCreate, employeesCanSeeAll: input.employeesCanSeeAll });
    return { ok: true };
  } catch (error) { return fail(error); }
}
