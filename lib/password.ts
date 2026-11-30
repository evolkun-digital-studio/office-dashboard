"use client";

import { FirebaseError } from "firebase/app";
import { signInWithEmailAndPassword } from "firebase/auth";
import { signOutEverywhere } from "@/components/auth/SessionProvider";
import { changeMyPassword } from "@/lib/admin/account";
import { clientAuth } from "@/lib/firebase/client";
import { loginIdToEmail } from "@/lib/constants";
import { MIN_PASSWORD, newPasswordProblem } from "@/lib/passwordPolicy";

export { MIN_PASSWORD, newPasswordProblem };

/** A quiet 0–4 strength score with a short hint. Length matters most. */
export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; hint: string } {
  if (!pw) return { score: 0, hint: `At least ${MIN_PASSWORD} characters.` };
  if (pw.length < MIN_PASSWORD) return { score: 1, hint: `${MIN_PASSWORD - pw.length} more character${MIN_PASSWORD - pw.length === 1 ? "" : "s"}.` };
  const variety = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 14 && variety >= 3) return { score: 4, hint: "Strong." };
  if (pw.length >= 12 || variety >= 3) return { score: 3, hint: "Good. Longer is even better." };
  return { score: 2, hint: "Okay. Add length or mix in numbers and symbols." };
}

export function passwordError(err: unknown): string {
  const code = err instanceof FirebaseError ? err.code : (err as { code?: string })?.code;
  switch (code) {
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return `That password is too weak. Use at least ${MIN_PASSWORD} characters with a letter and a number.`;
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "Network error. Check your connection.";
  }
  return err instanceof Error && err.message ? err.message : "Couldn’t change your password.";
}

/** Thrown when the password changed but this tab couldn't be signed back in. */
export class SignedOutAfterChange extends Error {}

/**
 * Changes MY password with only the new one:
 * 1. tell SessionProvider to expect one sessionVersion bump (so this tab isn't kicked),
 * 2. the changeMyPassword server action updates it via the Admin SDK, revokes refresh tokens
 *    and bumps sessionVersion (other tabs/devices sign out),
 * 3. sign this tab in again with the new password and mint a fresh session cookie.
 * If step 3 fails, it signs out cleanly and sends you to /login.
 */
export async function changeOwnPassword(
  newPassword: string,
  opts: { loginId: string; expectSessionBump: () => () => void },
) {
  const problem = newPasswordProblem(newPassword, opts.loginId);
  if (problem) throw new Error(problem);

  const undo = opts.expectSessionBump();
  let res: Awaited<ReturnType<typeof changeMyPassword>>;
  try {
    res = await changeMyPassword(newPassword);
  } catch {
    undo();
    throw new Error("Couldn’t reach the server. Check your connection and try again.");
  }
  if (!res.ok) {
    undo(); // nothing changed
    throw new Error(res.error ?? "Couldn’t change your password.");
  }

  try {
    const email = clientAuth().currentUser?.email ?? loginIdToEmail(opts.loginId);
    const cred = await signInWithEmailAndPassword(clientAuth(), email, newPassword);
    const idToken = await cred.user.getIdToken(true);
    const r = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    if (!r.ok) throw new Error("session");
  } catch {
    await signOutEverywhere("password-changed");
    throw new SignedOutAfterChange("Password changed. Please sign in with your new password.");
  }
}
