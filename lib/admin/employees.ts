"use server";

import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/admin/session";
import { loginIdToEmail } from "@/lib/constants";
import { checkPassword, fail, removeMemberFromClients, syncMemberInfoEverywhere } from "@/lib/admin/shared";
import { evolkunIdProblem, loginIdCandidates, pickLoginId, type LoginIdPick } from "@/lib/loginId";
import type { ActionResult } from "@/types";

/*
 * All account management runs here, server-side, through the Admin SDK.
 * Every action re-checks that the caller holds a valid, non-revoked admin session.
 */

function cleanName(name: string) {
  const n = String(name ?? "").trim().replace(/\s+/g, " ");
  if (n.length < 2 || n.length > 80) throw new Error("Enter a full name (2–80 characters).");
  return n;
}

function cleanJobRole(jobRole: string) {
  const j = String(jobRole ?? "").trim();
  if (!j || j.length > 60) throw new Error("Choose a job role.");
  return j;
}

/** Loads the target and refuses to touch admins or the caller's own account. */
async function employeeRef(uid: string, callerUid: string) {
  if (!uid || uid === callerUid) throw new Error("You can't do that to your own account.");
  const ref = adminDb().collection("users").doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Team member not found.");
  if (snap.get("role") !== "employee") throw new Error("Only team member accounts can be managed here.");
  if (snap.get("status") === "removed") throw new Error("This member has been removed.");
  return ref;
}

/* ---------------- login IDs ---------------- */

/**
 * Which of these login IDs are already used: by a Firebase Auth account, or by any users doc
 * (every role, including removed members, so old IDs aren't handed out again by mistake).
 */
async function takenLoginIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  const taken = new Set<string>();
  const byEmail = new Map(unique.map((id) => [loginIdToEmail(id), id]));
  for (let i = 0; i < unique.length; i += 100) {
    const res = await adminAuth().getUsers(unique.slice(i, i + 100).map((id) => ({ email: loginIdToEmail(id) })));
    res.users.forEach((u) => {
      const id = u.email ? byEmail.get(u.email.toLowerCase()) : undefined;
      if (id) taken.add(id);
    });
  }
  for (let i = 0; i < unique.length; i += 30) {
    const snap = await adminDb().collection("users").where("loginId", "in", unique.slice(i, i + 30)).get();
    snap.docs.forEach((d) => taken.add(d.get("loginId") as string));
  }
  return taken;
}

/** Generates the login ID for a name, checking availability (all candidates in one go). */
async function generateLoginId(name: string, exclude: Set<string> = new Set()): Promise<LoginIdPick> {
  const taken = await takenLoginIds(loginIdCandidates(name));
  exclude.forEach((id) => taken.add(id));
  return pickLoginId(name, async (id) => taken.has(id) || (await takenLoginIds([id])).has(id));
}

/** Live preview for "New team member": the login ID we'd create for this name right now. */
export async function suggestLoginId(name: string): Promise<ActionResult<LoginIdPick>> {
  try {
    await requireAdmin();
    const n = String(name ?? "").trim().slice(0, 80);
    if (!n) throw new Error("Type a name.");
    return { ok: true, data: await generateLoginId(n) };
  } catch (err) {
    return fail(err);
  }
}

/** For a login ID the admin typed by hand: valid ".evolkun" ID, and still free? */
export async function checkLoginId(loginId: string): Promise<ActionResult<{ loginId: string; available: boolean }>> {
  try {
    await requireAdmin();
    const id = String(loginId ?? "").trim().toLowerCase();
    const problem = evolkunIdProblem(id);
    if (problem) throw new Error(problem);
    return { ok: true, data: { loginId: id, available: !(await takenLoginIds([id])).has(id) } };
  } catch (err) {
    return fail(err);
  }
}

/* ---------------- create ---------------- */

const MAX_CREATE_ATTEMPTS = 5;

/**
 * Creates a team member. `loginId` is optional: without it the server generates
 * "firstname.evolkun" (the same function as the form's preview, re-run here as the source of
 * truth). If two admins create the same name at once, Auth refuses the duplicate and we move
 * on to the next candidate (up to 5 attempts). Returns the login ID that was actually saved.
 */
export async function createEmployee(input: {
  name: string;
  password: string;
  jobRole: string;
  loginId?: string;
}): Promise<ActionResult<{ uid: string; loginId: string }>> {
  try {
    await requireAdmin();
    const name = cleanName(input.name);
    const jobRole = cleanJobRole(input.jobRole);
    checkPassword(input.password);

    const manual = String(input.loginId ?? "").trim().toLowerCase();
    if (manual) {
      const problem = evolkunIdProblem(manual);
      if (problem) throw new Error(problem);
      if ((await takenLoginIds([manual])).has(manual)) throw new Error(`“${manual}” is already taken. Choose another login ID.`);
    }

    const tried = new Set<string>();
    let user: Awaited<ReturnType<ReturnType<typeof adminAuth>["createUser"]>> | null = null;
    let loginId = manual;
    for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS && !user; attempt++) {
      if (!manual) loginId = (await generateLoginId(name, tried)).loginId;
      try {
        user = await adminAuth().createUser({
          email: loginIdToEmail(loginId),
          emailVerified: true,
          password: input.password,
          displayName: name,
        });
      } catch (err) {
        if ((err as { code?: string })?.code !== "auth/email-already-exists" || manual) throw err;
        tried.add(loginId); // someone else just took it: next candidate
      }
    }
    if (!user) throw new Error("Couldn’t find a free login ID. Try again, or edit it by hand.");

    try {
      await adminAuth().setCustomUserClaims(user.uid, { role: "employee" });
      await adminDb().collection("users").doc(user.uid).set({
        name,
        loginId,
        role: "employee",
        jobRole,
        status: "active",
        online: false,
        lastSeen: null,
        sessionVersion: 0,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch (err) {
      // Don't leave a half-created account behind.
      await adminAuth().deleteUser(user.uid).catch(() => {});
      throw err;
    }

    return { ok: true, data: { uid: user.uid, loginId } };
  } catch (err) {
    return fail(err);
  }
}

export async function updateEmployee(uid: string, input: { name: string; jobRole: string }): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ref = await employeeRef(uid, admin.uid);
    const name = cleanName(input.name);
    const jobRole = cleanJobRole(input.jobRole);
    await adminAuth().updateUser(uid, { displayName: name });
    await ref.update({ name, jobRole });
    // Client rooms keep a copy of the name.
    await syncMemberInfoEverywhere(uid);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setEmployeePassword(uid: string, password: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await employeeRef(uid, admin.uid);
    checkPassword(password);
    await adminAuth().updateUser(uid, { password });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Revokes refresh tokens and bumps sessionVersion so open tabs sign out instantly. */
async function forceSignOut(uid: string, ref: DocumentReference, extra: Record<string, unknown> = {}) {
  await adminAuth().revokeRefreshTokens(uid);
  await ref.update({
    sessionVersion: FieldValue.increment(1),
    online: false,
    ...extra,
  });
}

export async function kickEmployee(uid: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ref = await employeeRef(uid, admin.uid);
    await forceSignOut(uid, ref);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setEmployeeBanned(uid: string, banned: boolean): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ref = await employeeRef(uid, admin.uid);
    await adminAuth().updateUser(uid, { disabled: banned });
    if (banned) {
      await forceSignOut(uid, ref, { status: "banned" });
    } else {
      await ref.update({ status: "active" });
    }
    await syncMemberInfoEverywhere(uid);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Permanently deletes the Auth user. The Firestore doc stays (status: "removed")
 * so task history and daily updates keep a name attached.
 */
export async function removeEmployee(uid: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ref = await employeeRef(uid, admin.uid);

    await adminAuth().revokeRefreshTokens(uid).catch(() => {});
    await adminAuth()
      .deleteUser(uid)
      .catch((e: { code?: string }) => {
        if (e?.code !== "auth/user-not-found") throw e;
      });

    await ref.update({
      status: "removed",
      online: false,
      sessionVersion: FieldValue.increment(1),
      removedAt: FieldValue.serverTimestamp(),
    });

    await syncMemberInfoEverywhere(uid);

    // Take them off client projects and client chats.
    await removeMemberFromClients(uid);

    // Close any open cabin calls for this person.
    const calls = await adminDb()
      .collection("calls")
      .where("employeeId", "==", uid)
      .where("status", "in", ["waiting", "acknowledged"])
      .get();
    if (!calls.empty) {
      const batch = adminDb().batch();
      calls.docs.forEach((d) => batch.update(d.ref, { status: "cancelled" }));
      await batch.commit();
    }

    // …and any update requests still waiting for them.
    const reqs = await adminDb()
      .collection("updateRequests")
      .where("employeeId", "==", uid)
      .where("status", "==", "waiting")
      .get();
    if (!reqs.empty) {
      const batch = adminDb().batch();
      reqs.docs.forEach((d) => batch.update(d.ref, { status: "cancelled" }));
      await batch.commit();
    }

    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
