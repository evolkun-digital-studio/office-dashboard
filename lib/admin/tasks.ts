"use server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSession } from "./session";
import { fail } from "./shared";
import { sendPush } from "./push-core";
import { addProjectActivity, writeProjectViews } from "./project-store";
import type { Project } from "@/lib/projects";
import type { ActionResult, Task, TaskStatus } from "@/types";

export async function saveTask(id: string | null, input: Pick<Task, "title" | "description" | "assignedTo" | "priority" | "dueDate" | "status" | "projectId">): Promise<ActionResult> {
  try {
    const actor = await getSession(); if (!actor || actor.role === "client") throw new Error("Not authorised");
    if (!input.title.trim() || input.title.length > 140 || input.description.length > 4000 || !["low", "medium", "high"].includes(input.priority)
        || !["pending", "in_progress", "done"].includes(input.status) || (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || !Number.isFinite(Date.parse(input.dueDate)) || new Date(input.dueDate).toISOString().slice(0, 10) !== input.dueDate)) throw new Error("Invalid task.");
    const db = adminDb(), ref = id ? db.doc(`tasks/${id}`) : db.collection("tasks").doc();
    const assignment = await db.runTransaction(async (tx) => {
      const old = await tx.get(ref), assignee = await tx.get(db.doc(`users/${input.assignedTo}`));
      if (id && !old.exists) throw new Error("Task not found.");
      const projectIds = [...new Set([old.get("projectId"), input.projectId].filter(Boolean))] as string[];
      const projects = await Promise.all(projectIds.map(async (pid) => ({ pid, snap: await tx.get(db.doc(`projects/${pid}`)), tasks: await tx.get(db.collection("tasks").where("projectId", "==", pid)) })));
      const target = projects.find((p) => p.pid === input.projectId)?.snap;
      if (input.projectId && (!target?.exists || target.get("archived") || target.get("deleting"))) throw new Error("Project is unavailable.");
      if (actor.role !== "admin" && (id || !target?.get("leadIds").includes(actor.uid))) throw new Error("Only admins or project leads may add tasks.");
      if (!assignee.exists || assignee.get("status") !== "active" || !["employee", "admin"].includes(assignee.get("role"))) throw new Error("Choose an active team member.");
      if (target && !target.get("accessIds").includes(input.assignedTo)) throw new Error("Assign project tasks to a project member.");
      if (projects.some((p) => p.snap.get("deleting"))) throw new Error("Project deletion is in progress.");
      const fields = { title: input.title.trim(), description: input.description.trim(), assignedTo: input.assignedTo, priority: input.priority, dueDate: input.dueDate,
        status: input.status, projectId: input.projectId || "", updatedAt: FieldValue.serverTimestamp(),
        completedAt: input.status === "done" ? old.get("status") === "done" ? old.get("completedAt") ?? FieldValue.serverTimestamp() : FieldValue.serverTimestamp() : null };
      tx.set(ref, { ...fields, createdAt: old.get("createdAt") ?? FieldValue.serverTimestamp(), assignedBy: old.get("assignedBy") ?? actor.uid });
      for (const p of projects) if (p.snap.exists) {
        const tasks = p.tasks.docs.filter((d) => d.id !== ref.id).map((d) => d.data() as Task);
        if (p.pid === input.projectId) tasks.push(fields as unknown as Task);
        writeProjectViews(tx, p.pid, p.snap.data() as Project, tasks);
        tx.update(p.snap.ref, { updatedAt: FieldValue.serverTimestamp() });
        addProjectActivity(tx, p.pid, actor, "task", `${id ? "Updated" : "Added"} task: ${input.title.trim()}`);
      }
      return { changed: !old.exists || old.get("assignedTo") !== input.assignedTo, role: assignee.get("role") };
    });
    if (assignment.changed && input.assignedTo !== actor.uid) await sendPush([input.assignedTo], {
      kind: "task", title: "A task was assigned to you", body: input.title.trim(), id: ref.id, tag: `task:${ref.id}`,
      url: assignment.role === "admin" ? "/admin/tasks" : "/dashboard/tasks",
    });
    return { ok: true };
  } catch (error) { return fail(error); }
}
export async function updateTaskStatus(id: string, status: TaskStatus): Promise<ActionResult> {
  try {
    const actor = await getSession(); if (!actor || actor.role === "client" || !["pending", "in_progress", "done"].includes(status)) throw new Error("Not authorised");
    const db = adminDb();
    await db.runTransaction(async (tx) => {
      const ref = db.doc(`tasks/${id}`), snap = await tx.get(ref);
      if (!snap.exists || (actor.role !== "admin" && snap.get("assignedTo") !== actor.uid)) throw new Error("Not authorised");
      const pid = snap.get("projectId"), project = pid ? await tx.get(db.doc(`projects/${pid}`)) : null;
      const tasks = pid ? await tx.get(db.collection("tasks").where("projectId", "==", pid)) : null;
      if (project?.get("deleting")) throw new Error("Project deletion is in progress.");
      if (snap.get("status") === status) return;
      tx.update(ref, { status, updatedAt: FieldValue.serverTimestamp(), completedAt: status === "done" ? FieldValue.serverTimestamp() : null });
      if (project?.exists && tasks) {
        writeProjectViews(tx, pid, project.data() as Project, tasks.docs.map((d) => ({ ...d.data(), status: d.id === id ? status : d.get("status") }) as Task));
        tx.update(project.ref, { updatedAt: FieldValue.serverTimestamp() });
        addProjectActivity(tx, pid, actor, "task_status", `${status === "done" ? "Completed" : "Updated"} task: ${snap.get("title")}`);
      }
    });
    return { ok: true };
  } catch (error) { return fail(error); }
}
export async function deleteTask(id: string): Promise<ActionResult> {
  try {
    const actor = await getSession(); if (actor?.role !== "admin") throw new Error("Not authorised");
    const db = adminDb();
    await db.runTransaction(async (tx) => {
      const ref = db.doc(`tasks/${id}`), snap = await tx.get(ref);
      if (!snap.exists) throw new Error("Task not found.");
      const pid = snap.get("projectId"), project = pid ? await tx.get(db.doc(`projects/${pid}`)) : null;
      const tasks = pid ? await tx.get(db.collection("tasks").where("projectId", "==", pid)) : null;
      if (project?.get("deleting")) throw new Error("Project deletion is in progress.");
      tx.delete(ref);
      if (project?.exists && tasks) {
        writeProjectViews(tx, pid, project.data() as Project, tasks.docs.filter((d) => d.id !== id).map((d) => d.data() as Task));
        tx.update(project.ref, { updatedAt: FieldValue.serverTimestamp() });
        addProjectActivity(tx, pid, actor, "task_deleted", `Deleted task: ${snap.get("title")}`);
      }
    });
    return { ok: true };
  } catch (error) { return fail(error); }
}
