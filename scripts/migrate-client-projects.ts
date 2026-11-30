/** Run once: npm run migrate:projects. Deterministic IDs make retries safe. Does not alter clients. */
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { projectDraft, projectProgress } from "../lib/projects";

async function main() {
  if (!getApps().length) initializeApp({ credential: cert({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID, clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL, privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n") }) });
  const db = getFirestore(), users = await db.collection("users").get(), clients = await db.collection("clients").get();
  const active = new Map(users.docs.filter((d) => d.get("status") === "active" && ["employee", "admin"].includes(d.get("role"))).map((d) => [d.id, d]));
  const admin = [...active.values()].find((u) => u.get("role") === "admin");
  if (!admin) throw new Error("Create an active admin before migration.");
  let created = 0, skipped = 0;
  for (const client of clients.docs) {
    const id = `legacy_${client.id}`, ref = db.doc(`projects/${id}`), group = db.collection("conversations").doc(`group_${db.collection("conversations").doc().id}`);
    const members = (client.get("assignees") ?? []).filter((uid: string) => active.has(uid)) as string[];
    const leads = [members[0] ?? admin.id], accessIds = [...new Set([...leads, ...members])];
    const draft = { ...projectDraft(), name: String(client.get("projectName") || client.get("name") || "Client project").slice(0, 100),
      code: `CL-${client.id.slice(0, 12).toUpperCase()}`, description: String(client.get("brief") ?? "").slice(0, 4000), clientId: client.id,
      leadIds: leads, memberIds: members, clientVisible: true };
    const archived = client.get("status") === "removed", at = FieldValue.serverTimestamp();
    const made = await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) return false;
      const metadata = Object.fromEntries(accessIds.map((uid) => { const p = active.get(uid)!; return [uid, { name: p.get("name"), role: p.get("role"), photo: p.get("photoThumb") ?? null, avatarTint: p.get("avatarTint") ?? null, status: "active", createdAt: p.get("createdAt") ?? null }]; }));
      tx.set(ref, { ...draft, clientName: client.get("name") ?? "", accessIds, archived, conversationId: group.id, createdBy: admin.id, createdAt: at, updatedAt: at });
      const { description: _description, milestones: _milestones, links: _links, progressMode: _mode, manualProgress: _manual, clientVisible: _visible, ...summary } = draft;
      tx.set(db.doc(`projectSummaries/${id}`), { ...summary, clientName: client.get("name") ?? "", accessIds, archived, updatedAt: at, ...projectProgress(draft, []) });
      tx.set(db.doc(`clientProjects/${id}`), { clientId: client.id, clientVisible: true, name: draft.name, status: draft.status, progress: 0, dueDate: "", milestones: [], archived });
      tx.set(group, { type: "group", name: draft.name, title: draft.name, description: `Project ${draft.code}`, avatar: draft.color, members: accessIds, groupAdmins: leads,
        memberInfo: metadata, joinedAt: Object.fromEntries(accessIds.map((uid) => [uid, Timestamp.now()])), projectId: id, createdBy: admin.id, createdAt: at, archived });
      tx.set(ref.collection("activity").doc(), { type: "migrated", byId: admin.id, byName: admin.get("name"), text: "Migrated from the existing client project", at });
      return true;
    });
    if (made) created++; else skipped++;
  }
  console.log(`Projects migration complete: ${created} created, ${skipped} already migrated. Existing clients unchanged.`);
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
