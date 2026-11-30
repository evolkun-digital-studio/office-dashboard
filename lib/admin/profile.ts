"use server";

import { getSession, requireAdmin } from "@/lib/admin/session";
import { fail, syncClientConversation, syncMemberInfoEverywhere } from "@/lib/admin/shared";
import { adminDb } from "@/lib/firebase/admin";
import type { ActionResult } from "@/types";

/**
 * Called after someone changes their own photo/tint on their profile.
 * The profile fields themselves are written client-side (guarded by the rules);
 * this only mirrors name + photo thumbnail into the chat rooms they're in.
 */
export async function syncMyProfile(): Promise<ActionResult> {
  try {
    const session = await getSession();
    if (!session) throw new Error("Not signed in");
    await syncMemberInfoEverywhere(session.uid);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Backfill old room directories so clients can exclude banned/removed readers. */
export async function repairReceiptDirectories(): Promise<ActionResult> {
  try {
    await requireAdmin();
    const rooms = await adminDb().collection("conversations").where("type", "==", "client").get();
    for (const room of rooms.docs) {
      const info = room.get("memberInfo") ?? {};
      const members: string[] = room.get("members") ?? [];
      if (members.length && (members.some((id) => !info[id]?.status)
          || Object.values(info).some((p) => !(p as { status?: string }).status))) {
        const clientId = room.get("clientId") ?? room.id.slice("client_".length);
        await syncClientConversation(clientId);
      }
    }
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
