"use server";

import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSession, requireAdmin } from "@/lib/admin/session";
import { fail } from "@/lib/admin/shared";
import { assertFileAccess } from "@/lib/files/server";
import { removeStoragePrefix } from "@/lib/supabase/server";
import type { ActionResult } from "@/types";

const CLEARED_NOTE = "Chat cleared by an admin";

/**
 * Admin-only: deletes the whole history of the Team room or a client room for everyone,
 * then posts a system note. Never for 1:1 chats (those are private to the two people).
 */
export async function clearChatForEveryone(conversationId: string): Promise<ActionResult<{ deleted: number }>> {
  try {
    const admin = await requireAdmin();
    if (conversationId !== "team" && !/^(client|group)_[A-Za-z0-9]+$/.test(conversationId)) {
      throw new Error("Only Team, client rooms and groups you belong to can be cleared for everyone.");
    }
    const db = adminDb();
    const convRef = db.collection("conversations").doc(conversationId);
    if (!(await convRef.get()).exists) throw new Error("Conversation not found.");

    await assertFileAccess(admin, conversationId);
    // Remove the private objects first; a failed cleanup leaves history available for retry.
    await removeStoragePrefix(`chat/${conversationId}`);

    // Batch-delete the messages subcollection in chunks of 400.
    let deleted = 0;
    for (;;) {
      const page = await convRef.collection("messages").limit(400).get();
      if (page.empty) break;
      const batch = db.batch();
      page.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deleted += page.size;
    }

    const batch = db.batch();
    batch.set(convRef.collection("messages").doc(), {
      senderId: "system",
      senderName: "",
      senderRole: "admin",
      system: true,
      text: CLEARED_NOTE,
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.update(convRef, {
      lastMessage: CLEARED_NOTE,
      lastMessageAt: FieldValue.serverTimestamp(),
      // The admin who cleared it has "seen" it; everyone else gets a quiet unread dot.
      lastSenderId: admin.uid,
      mentionedAt: {},
      lastMention: {},
      lastMentionId: FieldValue.delete(),
      typing: {},
    });
    await batch.commit();
    return { ok: true, data: { deleted } };
  } catch (err) {
    return fail(err);
  }
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * After "Delete for everyone" turns a message into a tombstone, removes its files from
 * Supabase Storage. Only the person who deleted it may ask (the rules already checked they were
 * allowed to delete it), and only once the message really is a tombstone.
 */
export async function deleteMessageFiles(conversationId: string, messageIds: string[]): Promise<ActionResult> {
  try {
    const session = await getSession();
    if (!session) throw new Error("Not signed in");
    if (!ID.test(conversationId)) throw new Error("Bad conversation id");
    await assertFileAccess(session, conversationId);
    const ids = [...new Set(messageIds)].filter((id) => ID.test(id)).slice(0, 400);
    const db = adminDb();
    const snaps = ids.length
      ? await db.getAll(...ids.map((id) => db.collection("conversations").doc(conversationId).collection("messages").doc(id)))
      : [];
    for (const m of snaps) {
      if (!m.exists || m.get("deleted") !== true || m.get("deletedBy") !== session.uid) continue;
      const sender = String(m.get("senderId") ?? "");
      if (!ID.test(sender)) continue;
      await removeStoragePrefix(`chat/${conversationId}/${sender}/${m.id}`);
    }
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
