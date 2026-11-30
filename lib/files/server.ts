import "server-only";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { getSession, type Session } from "@/lib/admin/session";
import { canAccessFiles, CONVERSATION_ID, FileRequestError } from "@/lib/files";

export async function requireFileSession() {
  const session = await getSession();
  if (!session) throw new FileRequestError("Please sign in again.", 401);
  return session;
}

/** Mirrors firestore.rules canChat, including first-message DMs with no conversation doc yet. */
export async function assertFileAccess(session: Session, cid: string, upload = false) {
  if (!CONVERSATION_ID.test(cid)) throw new FileRequestError("Invalid conversation.");
  const members = (cid.startsWith("client_") && session.role !== "admin") || cid.startsWith("group_")
    ? (await adminDb().collection("conversations").doc(cid).get()).get("members") ?? [] : [];
  if (upload && cid.startsWith("group_") && (await adminDb().doc(`conversations/${cid}`).get()).get("archived")) throw new FileRequestError("This group is archived.", 403);
  if (!canAccessFiles(session, cid, members)) throw new FileRequestError("You cannot access these files.", 403);
}

export const fileJson = (data: unknown, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
});

export function fileError(error: unknown) {
  if (error instanceof FileRequestError) return fileJson({ error: error.message }, error.status);
  // Do not log signed URLs, upload tokens or SDK errors that may contain credentials.
  return fileJson({ error: "File storage is unavailable. Please try again." }, 503);
}

export async function assertProjectFileAccess(session: Session, id: string, upload = false) {
  const snap = await adminDb().doc(`projects/${id}`).get();
  if (!snap.exists || session.role === "client" || (session.role !== "admin" && !(upload ? snap.get("leadIds") : snap.get("accessIds")).includes(session.uid))) throw new FileRequestError("You cannot access these project files.", 403);
}

/**
 * Calendar files live at calendar/{itemId}/{uid}/{batch}/{file}.
 * Staff read any item's files; uploads need edit rights. Clients read only the preview
 * images listed in their own client-visible projection.
 */
export async function assertCalendarFileAccess(session: Session, id: string, opts: { upload?: boolean; path?: string } = {}) {
  const { calendarActor, assertCanEdit } = await import("@/lib/admin/calendar-store");
  if (session.role === "client") {
    if (opts.upload) throw new FileRequestError("You cannot upload calendar files.", 403);
    const view = await adminDb().doc(`clientCalendar/${id}`).get();
    const ok = view.exists && view.get("clientId") === session.uid && view.get("clientVisible") === true
      && ((view.get("attachments") as { path: string }[] | undefined) ?? []).some((a) => a.path === opts.path);
    if (!ok) throw new FileRequestError("You cannot access these files.", 403);
    return;
  }
  const snap = await adminDb().doc(`calendarItems/${id}`).get();
  if (!snap.exists) throw new FileRequestError("Calendar item not found.", 404);
  if (opts.upload) {
    try { await assertCanEdit(await calendarActor(session), { id, ...snap.data() } as never); }
    catch { throw new FileRequestError("You cannot add files to this item.", 403); }
  }
}
