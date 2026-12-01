import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { getSession, homeFor } from "@/lib/admin/session";
import { sendPush } from "@/lib/admin/push-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
});
const sameOrigin = (req: NextRequest) => req.headers.get("origin") === req.nextUrl.origin
  && req.headers.get("sec-fetch-site") !== "cross-site";

/** Device IDs are FCM tokens: return these only to their authenticated owner. */
export async function GET() {
  const session = await getSession();
  if (!session) return json({ error: "Please sign in again." }, 401);
  try {
    const devices = await adminDb().collection("users").doc(session.uid).collection("fcmTokens").get();
    return json({ devices: devices.docs.map((device) => ({
      token: device.id, platform: device.get("platform") ?? "Unknown device",
      userAgent: device.get("userAgent") ?? "",
      createdAt: device.get("createdAt")?.toMillis?.() ?? null,
      lastSeenAt: device.get("lastSeenAt")?.toMillis?.() ?? null,
    })) });
  } catch { return json({ error: "Couldn’t load your devices. Try again." }, 503); }
}

/** Send a real server push to every installation, regardless of per-type preferences. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Invalid request origin." }, 403);
  const session = await getSession();
  if (!session) return json({ error: "Please sign in again." }, 401);
  if (!process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY) return json({ error: "Push is not configured yet." }, 503);
  // A transaction keeps repeated taps / concurrent tabs from sending a burst of tests.
  try {
    const db = adminDb(), ref = db.collection("pushTestLimits").doc(session.uid);
    const allowed = await db.runTransaction(async (tx) => {
      const previous = await tx.get(ref);
      if (Date.now() - (previous.get("at") ?? 0) < 10_000) return false;
      tx.set(ref, { at: Date.now() });
      return true;
    });
    if (!allowed) return json({ error: "Wait a few seconds before sending another test." }, 429);
    const id = randomUUID();
    const sent = await sendPush([session.uid], { kind: "test", title: "Notifications are on ✓",
      body: "Office can now notify this device about your work.", url: homeFor(session.role), id, tag: `test:${id}` });
    if (!sent) return json({ error: "No device received the test. Enable notifications on this device and try again.", sent }, 409);
    return json({ sent });
  } catch { return json({ error: "Couldn’t send a test notification. Try again." }, 503); }
}

export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "Invalid request origin." }, 403);
  const session = await getSession();
  if (!session) return json({ error: "Please sign in again." }, 401);
  let token: unknown;
  try { ({ token } = await req.json()); } catch { return json({ error: "Invalid device." }, 400); }
  if (typeof token !== "string" || !/^[A-Za-z0-9_:\-]{1,4096}$/.test(token)) return json({ error: "Invalid device." }, 400);
  try {
    await adminDb().collection("users").doc(session.uid).collection("fcmTokens").doc(token).delete();
    return json({ ok: true });
  } catch { return json({ error: "Couldn’t remove this device. Try again." }, 503); }
}
