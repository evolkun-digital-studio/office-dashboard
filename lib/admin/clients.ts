"use server";

import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/admin/session";
import { LOGIN_ID_PATTERN, loginIdToEmail } from "@/lib/constants";
import {
  activeEmployeeIds,
  checkPassword,
  cleanText,
  clientConversationId,
  fail,
  syncClientConversation,
} from "@/lib/admin/shared";
import type { ActionResult } from "@/types";

/*
 * Client accounts: a login (role "client") + a `clients/{uid}` doc with the
 * project brief and who on the team works on it / may chat with the client.
 */

interface ClientInput {
  name: string;
  company: string;
  projectName: string;
  brief: string;
  assignees: string[];
  chatMembers: string[];
}

async function cleanInput(input: ClientInput) {
  return {
    name: cleanText(input.name, "Client name", 2, 80),
    company: cleanText(input.company, "Company", 0, 80),
    projectName: cleanText(input.projectName, "Project name", 2, 120),
    brief: String(input.brief ?? "").trim().slice(0, 4000),
    assignees: await activeEmployeeIds(input.assignees),
    chatMembers: await activeEmployeeIds(input.chatMembers),
  };
}

async function clientRef(uid: string) {
  const ref = adminDb().collection("clients").doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Client not found.");
  if (snap.get("status") === "removed") throw new Error("This client has been removed.");
  return ref;
}

export async function createClient(
  input: ClientInput & { loginId: string; password: string },
): Promise<ActionResult<{ uid: string }>> {
  try {
    await requireAdmin();
    const data = await cleanInput(input);
    const loginId = String(input.loginId ?? "").trim().toLowerCase();
    if (!LOGIN_ID_PATTERN.test(loginId)) {
      throw new Error("Login ID: 3–32 characters, lowercase letters, numbers, dot, dash or underscore.");
    }
    checkPassword(input.password);

    const user = await adminAuth().createUser({
      email: loginIdToEmail(loginId),
      emailVerified: true,
      password: input.password,
      displayName: data.name,
    });

    try {
      await adminAuth().setCustomUserClaims(user.uid, { role: "client" });
      const db = adminDb();
      const batch = db.batch();
      batch.set(db.collection("users").doc(user.uid), {
        name: data.name,
        loginId,
        role: "client",
        jobRole: data.company || "Client",
        status: "active",
        online: false,
        lastSeen: null,
        sessionVersion: 0,
        createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(db.collection("clients").doc(user.uid), {
        ...data,
        loginId,
        status: "active",
        createdAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      await syncClientConversation(user.uid);
    } catch (err) {
      await adminAuth().deleteUser(user.uid).catch(() => {});
      throw err;
    }

    return { ok: true, data: { uid: user.uid } };
  } catch (err) {
    return fail(err);
  }
}

export async function updateClient(uid: string, input: ClientInput): Promise<ActionResult> {
  try {
    await requireAdmin();
    const ref = await clientRef(uid);
    const data = await cleanInput(input);
    await ref.update(data);
    await adminDb()
      .collection("users")
      .doc(uid)
      .update({ name: data.name, jobRole: data.company || "Client" });
    await adminAuth().updateUser(uid, { displayName: data.name });
    await syncClientConversation(uid);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setClientPassword(uid: string, password: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    await clientRef(uid);
    checkPassword(password);
    await adminAuth().updateUser(uid, { password });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setClientBanned(uid: string, banned: boolean): Promise<ActionResult> {
  try {
    await requireAdmin();
    const ref = await clientRef(uid);
    const status = banned ? "banned" : "active";
    await adminAuth().updateUser(uid, { disabled: banned });
    if (banned) await adminAuth().revokeRefreshTokens(uid);
    await ref.update({ status });
    await adminDb()
      .collection("users")
      .doc(uid)
      .update({
        status,
        ...(banned ? { sessionVersion: FieldValue.increment(1), online: false } : {}),
      });
    await syncClientConversation(uid);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Deletes the client's login. The project record and chat history stay (admin-only). */
export async function removeClient(uid: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const ref = await clientRef(uid);
    await adminAuth().revokeRefreshTokens(uid).catch(() => {});
    await adminAuth()
      .deleteUser(uid)
      .catch((e: { code?: string }) => {
        if (e?.code !== "auth/user-not-found") throw e;
      });
    await ref.update({ status: "removed" });
    await adminDb()
      .collection("users")
      .doc(uid)
      .update({ status: "removed", online: false, sessionVersion: FieldValue.increment(1) });
    await adminDb().collection("conversations").doc(clientConversationId(uid)).set({ members: [] }, { merge: true });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
