"use client";

import { browserLocalPersistence, setPersistence, signInWithCustomToken, signOut } from "firebase/auth";
import { clientAuth } from "@/lib/firebase/client";

/** Restore client auth only while its owner still permits it; sign-out always wins. */
export async function restoreFirebaseSession(canRestore: () => boolean, isSigningOut: () => boolean): Promise<void> {
  const response = await fetch("/api/auth/restore", { method: "POST", credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("Session expired");
  let token: string | undefined;
  try { ({ token } = await response.json() as { token?: string }); } catch { throw new Error(`Session restore returned a non-JSON response (HTTP ${response.status}).`); }
  if (!token) throw new Error("Session expired");
  if (!canRestore()) return;
  await setPersistence(clientAuth(), browserLocalPersistence);
  if (!canRestore()) return;
  await signInWithCustomToken(clientAuth(), token);
  // The SDK login request cannot be cancelled. Undo it if sign-out began in flight.
  if (isSigningOut()) await signOut(clientAuth());
}
