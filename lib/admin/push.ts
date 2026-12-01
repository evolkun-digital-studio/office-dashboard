"use server";

import { requireAdmin } from "@/lib/admin/session";
import { adminDb } from "@/lib/firebase/admin";
import { fail } from "@/lib/admin/shared";
import { pushFor, sendPush } from "@/lib/admin/push-core";
import type { ActionResult } from "@/types";

/**
 * After an admin creates a cabin call or an update request (client-side), also send a
 * web push so it reaches people whose tab is closed.
 */
export async function pushToEmployees(employeeIds: string[], kind: "cabin" | "update", eventIds?: Record<string, string>): Promise<ActionResult<{ sent: number }>> {
  try {
    const admin = await requireAdmin();
    if ((kind !== "cabin" && kind !== "update") || !Array.isArray(employeeIds)) throw new Error("Invalid push request.");
    const ids = employeeIds.filter((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(x)).slice(0, 200);
    let sent = 0;
    for (const uid of [...new Set(ids)]) {
      const eventId = eventIds?.[uid];
      if (eventIds) {
        if (typeof eventId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) throw new Error("Invalid notification event.");
        const event = await adminDb().collection(kind === "cabin" ? "calls" : "updateRequests").doc(eventId).get();
        if (!event.exists || event.get("employeeId") !== uid || event.get(kind === "cabin" ? "calledBy" : "requestedBy") !== admin.uid || event.get("status") !== "waiting") continue;
      }
      sent += await sendPush([uid], { ...pushFor(kind, admin.name), id: eventId });
    }
    return { ok: true, data: { sent } };
  } catch (err) {
    return fail(err);
  }
}
