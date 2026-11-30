"use server";

import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { getSession } from "@/lib/admin/session";
import { fail } from "@/lib/admin/shared";
import { newPasswordProblem, PASSWORD_CHANGES_PER_HOUR } from "@/lib/passwordPolicy";
import type { ActionResult } from "@/types";

const HOUR_MS = 60 * 60 * 1000;

/**
 * Change your OWN password without the current one (any role).
 *
 * The session cookie is verified with checkRevoked = true and the account must be active
 * (getSession), so only the signed-in person can do this. The client SDK's updatePassword()
 * would need a recent sign-in; the Admin SDK doesn't.
 *
 * Afterwards every refresh token is revoked and sessionVersion is bumped, so the person's
 * other tabs and devices sign out at once. The calling tab re-signs in with the new password.
 */
export async function changeMyPassword(newPassword: string): Promise<ActionResult> {
  try {
    const session = await getSession();
    if (!session) throw new Error("You’re not signed in. Please sign in again.");

    const ref = adminDb().collection("users").doc(session.uid);
    const snap = await ref.get();
    const problem = newPasswordProblem(newPassword, snap.get("loginId") as string | undefined);
    if (problem) throw new Error(problem);

    // Rate limit: at most N changes per rolling hour. Reserved in a transaction so two
    // parallel requests can't both slip under the limit.
    await adminDb().runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      const now = Date.now();
      const recent = ((doc.get("passwordChanges") as number[] | undefined) ?? []).filter(
        (t) => typeof t === "number" && now - t < HOUR_MS,
      );
      if (recent.length >= PASSWORD_CHANGES_PER_HOUR) {
        const wait = Math.max(1, Math.ceil((HOUR_MS - (now - Math.min(...recent))) / 60_000));
        throw new Error(`You’ve changed your password too many times. Try again in ${wait} min.`);
      }
      tx.update(ref, { passwordChanges: [...recent, now] });
    });

    await adminAuth().updateUser(session.uid, { password: newPassword });

    // The password has changed from here on; sign-out of other devices is best effort.
    try {
      await adminAuth().revokeRefreshTokens(session.uid);
      await ref.update({ sessionVersion: FieldValue.increment(1) });
    } catch (err) {
      console.error("changeMyPassword: could not sign out other devices", err);
    }

    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
