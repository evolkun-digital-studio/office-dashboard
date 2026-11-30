import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { FILE_ID, FileRequestError, safeStorageFileName, validateUpload } from "@/lib/files";
import { assertCalendarFileAccess, assertFileAccess, assertProjectFileAccess, fileError, fileJson, requireFileSession } from "@/lib/files/server";
import { chatStorage } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const session = await requireFileSession();
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) throw new FileRequestError("Invalid request origin.", 403);
    let body: unknown;
    try { body = await req.json(); } catch { throw new FileRequestError("Invalid JSON."); }
    const input = validateUpload(body);
    if (input.calendarItemId) await assertCalendarFileAccess(session, input.calendarItemId, { upload: true });
    else if (input.projectId) await assertProjectFileAccess(session, input.projectId, true);
    else await assertFileAccess(session, input.conversationId!, true);
    if (!FILE_ID.test(session.uid)) throw new FileRequestError("Invalid account id.");
    if (input.calendarItemId) {
      // Calendar files are listed on the item doc (attachCalendarFiles), never as messages.
      const batch = input.messageId ?? adminDb().collection("calendarItems").doc().id;
      const path = `calendar/${input.calendarItemId}/${session.uid}/${batch}/${randomUUID().slice(0, 12)}-${safeStorageFileName(input.fileName)}`;
      const { data, error } = await chatStorage().createSignedUploadUrl(path, { upsert: false });
      if (error || !data) throw error ?? new Error("Upload signing failed.");
      return fileJson({ path: data.path, token: data.token, signedUrl: data.signedUrl, messageId: batch });
    }
    // Optional messageId lets all ten attachments share the existing Firestore outbox id.
    const scope = input.projectId ? `projects/${input.projectId}` : `chat/${input.conversationId}`;
    const collection = input.projectId ? adminDb().collection(`projects/${input.projectId}/files`) : adminDb().collection(`conversations/${input.conversationId}/messages`);
    const messageId = input.messageId ?? collection.doc().id;
    const existing = await collection.doc(messageId).get();
    if (existing.exists) throw new FileRequestError("Files cannot be added to an existing message.", 409);
    const name = safeStorageFileName(input.fileName);
    const path = `${scope}/${session.uid}/${messageId}/${randomUUID().slice(0, 12)}-${name}`;
    const { data, error } = await chatStorage().createSignedUploadUrl(path, { upsert: false });
    if (error || !data) throw error ?? new Error("Upload signing failed.");
    return fileJson({ path: data.path, token: data.token, signedUrl: data.signedUrl, messageId });
  } catch (error) { return fileError(error); }
}
