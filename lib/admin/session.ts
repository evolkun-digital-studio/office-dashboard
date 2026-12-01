import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { SESSION_COOKIE } from "@/lib/constants";
import type { Role } from "@/types";

export function homeFor(role: Role): string {
  return role === "admin" ? "/admin" : role === "client" ? "/client" : "/dashboard";
}

export interface Session {
  uid: string;
  role: Role;
  name: string;
}

/**
 * Full server-side session check (Node runtime): verifies the session cookie
 * signature AND that the user's refresh tokens have not been revoked
 * (kick-out / ban / removal), and that the Firestore user is still active.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  try {
    const decoded = await adminAuth().verifySessionCookie(cookie, true);
    const role = decoded.role as Role | undefined;
    if (role !== "admin" && role !== "employee" && role !== "client") return null;
    const snap = await adminDb().collection("users").doc(decoded.uid).get();
    if (!snap.exists || snap.get("status") !== "active") return null;
    return { uid: decoded.uid, role, name: (snap.get("name") as string) ?? "" };
  } catch {
    return null;
  }
});

/** Use in server layouts/pages. Redirects instead of throwing. */
export async function requireRolePage(role: Role): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login?reason=expired");
  if (session.role !== role) redirect(homeFor(session.role));
  return session;
}

/** Use in server actions / route handlers. Throws on failure. */
export async function requireAdmin(): Promise<Session> {
  const session = await getSession();
  if (!session || session.role !== "admin") throw new Error("Not authorised");
  return session;
}
