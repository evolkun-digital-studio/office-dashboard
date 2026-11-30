/**
 * Edge-safe verification of Firebase *session cookies* for middleware.
 * firebase-admin cannot run on the Edge runtime, so we verify the JWT
 * signature against Google's published session-cookie certificates with `jose`.
 * (Revocation checks happen server-side in lib/admin/session.ts.)
 */
import { importX509, jwtVerify, decodeProtectedHeader } from "jose";

const CERTS_URL = "https://www.googleapis.com/identitytoolkit/v3/relyingparty/publicKeys";

let cache: { keys: Record<string, string>; expires: number } | null = null;
const imported = new Map<string, CryptoKey>();

async function getCerts(): Promise<Record<string, string>> {
  if (cache && cache.expires > Date.now()) return cache.keys;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error("Could not fetch session cookie certificates");
  const maxAge = /max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1];
  const keys = (await res.json()) as Record<string, string>;
  cache = { keys, expires: Date.now() + (maxAge ? Number(maxAge) * 1000 : 3_600_000) };
  imported.clear();
  return keys;
}

export interface EdgeSession {
  uid: string;
  role: "admin" | "employee" | "client" | undefined;
}

export async function verifySessionCookieEdge(cookie: string): Promise<EdgeSession | null> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId) return null;
  try {
    const { kid } = decodeProtectedHeader(cookie);
    if (!kid) return null;
    const certs = await getCerts();
    const pem = certs[kid];
    if (!pem) return null;
    let key = imported.get(kid);
    if (!key) {
      key = await importX509(pem, "RS256");
      imported.set(kid, key);
    }
    const { payload } = await jwtVerify(cookie, key, {
      issuer: `https://session.firebase.google.com/${projectId}`,
      audience: projectId,
      algorithms: ["RS256"],
    });
    if (!payload.sub) return null;
    const role =
      payload.role === "admin" || payload.role === "employee" || payload.role === "client" ? payload.role : undefined;
    return { uid: payload.sub, role };
  } catch {
    return null;
  }
}
