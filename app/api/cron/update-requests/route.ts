import { timingSafeEqual } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { NextResponse, type NextRequest } from "next/server";
import { pushFor, sendPush } from "@/lib/admin/push-core";
import { ONLINE_WINDOW_MS } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import { DEFAULT_UPDATE_SETTINGS, isWorkingHour } from "@/lib/updateSettings";
import type { UpdateSettings } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Vercel Cron sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set. */
function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Hourly: "Ask for an update" for every active employee (online ones only, if set),
 * during the working hours in settings/updateRequests. Skips anyone with a request waiting.
 */
async function run(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = adminDb();
  const snap = await db.collection("settings").doc("updateRequests").get();
  const settings: UpdateSettings = { ...DEFAULT_UPDATE_SETTINGS, ...(snap.data() as Partial<UpdateSettings> | undefined) };
  if (!settings.enabled) return NextResponse.json({ ok: true, skipped: "disabled" });
  if (!isWorkingHour(settings)) return NextResponse.json({ ok: true, skipped: "outside working hours" });

  const [users, waiting] = await Promise.all([
    db.collection("users").where("role", "==", "employee").where("status", "==", "active").get(),
    db.collection("updateRequests").where("status", "==", "waiting").get(),
  ]);
  const busy = new Set(waiting.docs.map((d) => d.get("employeeId") as string));
  const now = Date.now();
  const targets = users.docs.filter((u) => {
    if (busy.has(u.id)) return false;
    if (!settings.onlyOnline) return true;
    const seen = u.get("lastSeen")?.toMillis?.() ?? 0;
    return u.get("online") === true && now - seen < ONLINE_WINDOW_MS;
  });

  const eventIds = new Map<string, string>();
  for (let i = 0; i < targets.length; i += 400) {
    const batch = db.batch();
    targets.slice(i, i + 400).forEach((u) => {
      const ref = db.collection("updateRequests").doc();
      eventIds.set(u.id, ref.id);
      batch.set(ref, {
        employeeId: u.id,
        requestedBy: "auto",
        requestedAt: FieldValue.serverTimestamp(),
        status: "waiting",
        response: "",
        answeredAt: null,
        source: "auto",
      });
    });
    await batch.commit();
  }

  const pushed = (await Promise.all(targets.map((u) => sendPush([u.id], { ...pushFor("update", "Your admin"), id: eventIds.get(u.id) })))).reduce((sum, n) => sum + n, 0);
  return NextResponse.json({ ok: true, created: targets.length, skipped: busy.size, pushed });
}

export const GET = run;
export const POST = run;
