"use server";

import { requireAdmin } from "@/lib/admin/session";
import { fail } from "@/lib/admin/shared";
import { pushFor, sendPush } from "@/lib/admin/push-core";
import type { ActionResult } from "@/types";

/**
 * After an admin creates a cabin call or an update request (client-side), also send a
 * web push so it reaches people whose tab is closed.
 */
export async function pushToEmployees(employeeIds: string[], kind: "cabin" | "update"): Promise<ActionResult<{ sent: number }>> {
  try {
    const admin = await requireAdmin();
    if ((kind !== "cabin" && kind !== "update") || !Array.isArray(employeeIds)) throw new Error("Invalid push request.");
    const ids = employeeIds.filter((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(x)).slice(0, 200);
    const sent = await sendPush(ids, pushFor(kind, admin.name));
    return { ok: true, data: { sent } };
  } catch (err) {
    return fail(err);
  }
}
