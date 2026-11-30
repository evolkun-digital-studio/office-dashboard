"use server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSession } from "./session";
import { fail, memberInfoOf } from "./shared";
import { nextGroupAdmins, validateGroup, type GroupDraft } from "@/lib/groups";
import { removeStoragePrefix } from "@/lib/supabase/server";
import type { ActionResult } from "@/types";

export async function createGroup(input: GroupDraft): Promise<ActionResult<{ id: string }>> {
  try {
    const actor = await getSession(); if (!actor || actor.role === "client") throw new Error("Only active staff may create a group.");
    const draft = validateGroup(input), db = adminDb(), members = [...new Set([actor.uid, ...draft.members])];
    if (members.length > 100) throw new Error("Groups can contain up to 100 people.");
    const users = await db.getAll(...members.map((id) => db.doc(`users/${id}`)));
    if (users.some((p) => !p.exists || p.get("status") !== "active" || !["admin", "employee"].includes(p.get("role")))) throw new Error("Choose active staff only.");
    const ref = db.collection("conversations").doc(`group_${db.collection("conversations").doc().id}`), batch = db.batch(), at = Timestamp.now();
    const text = `${actor.name} created the group`;
    batch.set(ref, { type: "group", name: draft.name, title: draft.name, description: draft.description, avatar: draft.avatar, members, groupAdmins: [actor.uid], createdBy: actor.uid,
      createdAt: FieldValue.serverTimestamp(), memberInfo: Object.fromEntries(users.map((u) => [u.id, memberInfoOf(u)])), joinedAt: Object.fromEntries(members.map((id) => [id, at])),
      archived: false, lastMessage: text.slice(0, 140), lastMessageAt: FieldValue.serverTimestamp(), lastSenderId: "system" });
    batch.set(ref.collection("messages").doc(), { senderId: "system", senderName: "", senderRole: "admin", text, system: true, createdAt: FieldValue.serverTimestamp() });
    await batch.commit(); return { ok: true, data: { id: ref.id } };
  } catch (error) { return fail(error); }
}

type GroupChange = { kind: "details"; name: string; description: string; avatar: string } | { kind: "add"; ids: string[] } | { kind: "remove"; uid: string } | { kind: "promote"; uid: string } | { kind: "leave" };
export async function updateGroup(id: string, change: GroupChange): Promise<ActionResult> {
  try {
    const actor = await getSession(); if (!actor || actor.role === "client" || !/^group_[A-Za-z0-9]+$/.test(id)) throw new Error("Not authorised");
    const db = adminDb(), ref = db.doc(`conversations/${id}`);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("Group not found.");
      const before: string[] = snap.get("members") ?? [], beforeAdmins: string[] = snap.get("groupAdmins") ?? [];
      if (!before.includes(actor.uid) || (change.kind !== "leave" && !beforeAdmins.includes(actor.uid))) throw new Error("Only group admins can make this change.");
      if (snap.get("projectId") && change.kind !== "details") throw new Error("Manage this group's team from its project page.");
      let members = [...before], admins = [...beforeAdmins], text = "";
      const patch: Record<string, unknown> = {};
      if (change.kind === "details") {
        const draft = validateGroup({ name: change.name, description: change.description, avatar: change.avatar, members });
        Object.assign(patch, { name: draft.name, title: draft.name, description: draft.description, avatar: draft.avatar });
        text = snap.get("name") !== draft.name ? `${actor.name} changed the name to ${draft.name}` : `${actor.name} updated the group info`;
      } else if (change.kind === "add") {
        const draft = validateGroup({ name: snap.get("name"), description: "", avatar: "", members: change.ids });
        members = [...new Set([...before, ...draft.members])];
      } else if (change.kind === "remove" || change.kind === "leave") {
        const uid = change.kind === "leave" ? actor.uid : change.uid;
        if (!before.includes(uid)) throw new Error("That person is not in the group.");
        members = members.filter((id) => id !== uid); admins = admins.filter((id) => id !== uid);
        text = change.kind === "leave" ? `${actor.name} left` : `${actor.name} removed ${snap.get("memberInfo")?.[uid]?.name ?? "a member"}`;
      } else if (change.kind === "promote") {
        if (!members.includes(change.uid)) throw new Error("That person is not in the group.");
        admins = [...new Set([...admins, change.uid])]; text = `${actor.name} made ${snap.get("memberInfo")?.[change.uid]?.name ?? "a member"} a group admin`;
      } else throw new Error("Invalid group change.");
      if (members.length > 100) throw new Error("Groups can contain up to 100 people.");
      const users = members.length ? await tx.getAll(...members.map((uid) => db.doc(`users/${uid}`))) : [];
      if (change.kind === "add" && users.some((u) => !u.exists || u.get("status") !== "active" || !["admin", "employee"].includes(u.get("role")))) throw new Error("Choose active staff only.");
      if (change.kind === "add") text = `${actor.name} added ${users.filter((u) => !before.includes(u.id)).map((u) => u.get("name")).join(", ") || "team members"}`;
      const joinedAt = Object.fromEntries(members.map((uid) => [uid, snap.get("joinedAt")?.[uid] ?? Timestamp.now()]));
      admins = nextGroupAdmins(members, admins, joinedAt);
      tx.update(ref, { ...patch, members, groupAdmins: admins, memberInfo: Object.fromEntries(users.filter((u) => u.exists).map((u) => [u.id, memberInfoOf(u)])), joinedAt,
        ...(members.length ? {} : { archived: true }), lastMessage: text.slice(0, 140), lastMessageAt: FieldValue.serverTimestamp(), lastSenderId: "system" });
      tx.set(ref.collection("messages").doc(), { senderId: "system", senderName: "", senderRole: "admin", text, system: true, createdAt: FieldValue.serverTimestamp() });
    });
    return { ok: true };
  } catch (error) { return fail(error); }
}

export async function moderateGroup(id: string, operation: "archive" | "restore" | "delete"): Promise<ActionResult> {
  try {
    const actor = await getSession(); if (!actor || actor.role === "client" || !/^group_[A-Za-z0-9]+$/.test(id) || !["archive", "restore", "delete"].includes(operation)) throw new Error("Not authorised");
    const ref = adminDb().doc(`conversations/${id}`), snap = await ref.get();
    if (!snap.exists || (actor.role !== "admin" && (!snap.get("members").includes(actor.uid) || !snap.get("groupAdmins").includes(actor.uid)))) throw new Error("Not authorised");
    if (snap.get("projectId")) throw new Error("Archive or delete the linked project instead.");
    if (operation === "delete") { await removeStoragePrefix(`chat/${id}`); await adminDb().recursiveDelete(ref); }
    else await ref.update({ archived: operation === "archive" });
    return { ok: true };
  } catch (error) { return fail(error); }
}
