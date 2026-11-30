import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { nextGroupAdmins } from "@/lib/groups";
import type { ActionResult } from "@/types";

export function fail(err: unknown): ActionResult<never> {
  const code = (err as { code?: string })?.code;
  const map: Record<string, string> = {
    "auth/email-already-exists": "That login ID is already taken.",
    "auth/invalid-password": "Password must be at least 8 characters.",
    "auth/user-not-found": "That account no longer exists in Authentication.",
  };
  const message = (code && map[code]) || (err instanceof Error ? err.message : "Something went wrong.");
  return { ok: false, error: message };
}

export function checkPassword(pw: string) {
  if (typeof pw !== "string" || pw.length < 8) throw new Error("Password must be at least 8 characters.");
  if (pw.length > 128) throw new Error("Password is too long.");
}

export function cleanText(value: unknown, label: string, min: number, max: number) {
  const v = String(value ?? "").trim().replace(/[ \t]+/g, " ");
  if (v.length < min || v.length > max) {
    throw new Error(min > 0 ? `${label}: ${min}–${max} characters.` : `${label}: up to ${max} characters.`);
  }
  return v;
}

/** Keeps only uids that belong to active employees. */
export async function activeEmployeeIds(ids: unknown): Promise<string[]> {
  if (!Array.isArray(ids)) return [];
  const unique = [...new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0))].slice(0, 50);
  if (!unique.length) return [];
  const snaps = await adminDb().getAll(...unique.map((id) => adminDb().collection("users").doc(id)));
  return snaps
    .filter((s) => s.exists && s.get("role") === "employee" && s.get("status") === "active")
    .map((s) => s.id);
}

export const clientConversationId = (clientId: string) => `client_${clientId}`;

type Snap = FirebaseFirestore.DocumentSnapshot;

/**
 * What a chat room stores about each person: name, role and the small 64px photo
 * thumbnail (never the full photo, so conversation docs stay small).
 */
export function memberInfoOf(s: Snap) {
  return {
    status: (s.get("status") as string) ?? "active",
    createdAt: s.get("createdAt") ?? null,
    name: (s.get("name") as string) ?? "",
    role: s.get("role") as string,
    photo: (s.get("photoThumb") as string | undefined) ?? null,
    avatarTint: (s.get("avatarTint") as number | undefined) ?? null,
  };
}

async function activeAdmins(): Promise<Snap[]> {
  const snap = await adminDb().collection("users").where("role", "==", "admin").get();
  return snap.docs.filter((d) => d.get("status") === "active");
}

/**
 * Rebuilds the client's chat room membership from the client doc:
 * the client + every team member allowed to chat with them.
 * (Admins can always open client chats; they don't need to be members, but they
 * are listed in memberInfo so the client sees their names/photos and can @mention them.)
 */
export async function syncClientConversation(clientId: string) {
  const db = adminDb();
  const client = await db.collection("clients").doc(clientId).get();
  if (!client.exists) return;
  const active = client.get("status") !== "removed";
  const chatMembers: string[] = active ? (client.get("chatMembers") ?? []) : [];
  const memberIds = active ? [clientId, ...chatMembers] : [];

  const memberInfo: Record<string, ReturnType<typeof memberInfoOf>> = {};
  if (memberIds.length) {
    const snaps = await db.getAll(...memberIds.map((id) => db.collection("users").doc(id)));
    snaps.forEach((s) => {
      if (s.exists) memberInfo[s.id] = memberInfoOf(s);
    });
    (await activeAdmins()).forEach((s) => {
      memberInfo[s.id] = memberInfoOf(s);
    });
  }

  const ref = db.collection("conversations").doc(clientConversationId(clientId));
  const exists = (await ref.get()).exists;
  // mergeFields replaces memberInfo as a whole, so people who left the room drop out of it.
  await ref.set(
    {
      type: "client",
      clientId,
      title: client.get("projectName") ?? "",
      members: memberIds,
      memberInfo,
      ...(exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    },
    { mergeFields: ["type", "clientId", "title", "members", "memberInfo", ...(exists ? [] : ["createdAt"])] },
  );
}

/**
 * Lightweight sync after someone changes their name or photo: updates only their own
 * memberInfo entry in every client room they appear in.
 */
export async function syncMemberInfoEverywhere(uid: string) {
  const db = adminDb();
  const user = await db.collection("users").doc(uid).get();
  if (!user.exists) return;
  const role = user.get("role");
  let rooms: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  if (role === "admin") {
    const clientRooms = (await db.collection("conversations").where("type", "==", "client").get()).docs;
    const groups = (await db.collection("conversations").where("members", "array-contains", uid).get()).docs.filter((d) => d.id.startsWith("group_"));
    rooms = [...clientRooms, ...groups];
  } else {
    rooms = (await db.collection("conversations").where("members", "array-contains", uid).get()).docs.filter(
      (d) => d.get("type") === "client" || d.id.startsWith("group_"),
    );
  }
  const info = memberInfoOf(user);
  if (info.status !== "active") {
    for (const room of rooms.filter((r) => r.id.startsWith("group_"))) {
      await db.runTransaction(async (tx) => {
        const current = await tx.get(room.ref);
        const members: string[] = (current.get("members") ?? []).filter((id: string) => id !== uid);
        const joinedAt = current.get("joinedAt") ?? {};
        const memberInfo = { ...(current.get("memberInfo") ?? {}) };
        delete memberInfo[uid]; delete joinedAt[uid];
        const text = `${info.name} is no longer in the group`;
        tx.update(room.ref, { members, memberInfo, joinedAt, groupAdmins: nextGroupAdmins(members, current.get("groupAdmins") ?? [], joinedAt),
          lastMessage: text.slice(0, 140), lastMessageAt: FieldValue.serverTimestamp(), lastSenderId: "system" });
        tx.set(room.ref.collection("messages").doc(), { senderId: "system", senderName: "", senderRole: "admin", system: true, text, createdAt: FieldValue.serverTimestamp() });
      });
    }
    rooms = rooms.filter((r) => !r.id.startsWith("group_"));
  }

  for (let i = 0; i < rooms.length; i += 400) {
    const batch = db.batch();
    rooms.slice(i, i + 400).forEach((r) => batch.update(r.ref, { [`memberInfo.${uid}`]: info }));
    await batch.commit();
  }
}

/** When a team member is removed, take them off every client they were assigned to. */
export async function removeMemberFromClients(uid: string) {
  const db = adminDb();
  const [a, b] = await Promise.all([
    db.collection("clients").where("assignees", "array-contains", uid).get(),
    db.collection("clients").where("chatMembers", "array-contains", uid).get(),
  ]);
  const ids = new Set([...a.docs, ...b.docs].map((d) => d.id));
  for (const id of ids) {
    await db
      .collection("clients")
      .doc(id)
      .update({ assignees: FieldValue.arrayRemove(uid), chatMembers: FieldValue.arrayRemove(uid) });
    await syncClientConversation(id);
  }
}
