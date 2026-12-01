"use server";

import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSession } from "@/lib/admin/session";
import { sendPush } from "@/lib/admin/push-core";
import { fail } from "@/lib/admin/shared";
import { canAccessFiles, CONVERSATION_ID, MESSAGE_ID } from "@/lib/files";
import type { ActionResult, Role } from "@/types";

/** Dispatch only an acknowledged message of the caller; never accept recipient IDs or text. */
export async function pushChatMessage(conversationId: string, messageId: string): Promise<ActionResult<{ sent: number }>> {
  try {
    const session = await getSession();
    if (!session) throw new Error("Not signed in.");
    if (typeof conversationId !== "string" || !CONVERSATION_ID.test(conversationId)
      || typeof messageId !== "string" || !MESSAGE_ID.test(messageId)) throw new Error("Invalid message.");
    const db = adminDb();
    const convRef = db.collection("conversations").doc(conversationId);
    const msgRef = convRef.collection("messages").doc(messageId);
    const [conversation, message] = await db.getAll(convRef, msgRef);
    const members: string[] = Array.isArray(conversation.get("members")) ? conversation.get("members") : [];
    if (!conversation.exists || !canAccessFiles(session, conversationId, members)) throw new Error("You cannot access this conversation.");
    const at = message.get("createdAt")?.toMillis?.();
    const age = Date.now() - at;
    if (!message.exists || message.get("senderId") !== session.uid || message.get("deleted") === true
      || message.get("system") === true || !Number.isFinite(age) || age < -60_000 || age > 5 * 60_000) {
      throw new Error("Only your recent messages can send notifications.");
    }
    if (conversationId.startsWith("group_") && conversation.get("archived") === true) throw new Error("This group is archived.");

    // This collection is server-only under the default-deny Firestore rule. A transaction
    // claims one dispatch even when a client retries or multiple requests arrive together.
    const claim = db.collection("pushDispatches").doc(`${conversationId}_${messageId}`);
    const claimed = await db.runTransaction(async (tx) => {
      if ((await tx.get(claim)).exists) return false;
      tx.create(claim, { createdAt: FieldValue.serverTimestamp(), expiresAt: new Date(Date.now() + 24 * 60 * 60_000) });
      return true;
    });
    if (!claimed) return { ok: true, data: { sent: 0 } };

    let users: FirebaseFirestore.DocumentSnapshot[];
    if (conversationId === "team") {
      users = (await db.collection("users").where("status", "==", "active").get()).docs;
    } else {
      const ids = conversationId.startsWith("dm_") ? conversationId.split("_").slice(1) : members;
      const unique = [...new Set(ids)].filter((uid) => typeof uid === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(uid));
      users = [];
      for (let i = 0; i < unique.length; i += 200) users.push(...await db.getAll(...unique.slice(i, i + 200).map((uid) => db.collection("users").doc(uid))));
      // Admins can access client rooms without appearing in the member list, as in canChat.
      if (conversationId.startsWith("client_")) users.push(...(await db.collection("users").where("role", "==", "admin").get()).docs);
    }
    const mentions: string[] = Array.isArray(message.get("mentions")) ? message.get("mentions") : [];
    const everyone = conversationId === "team" && session.role === "admin" && mentions.includes("everyone");
    const body = String(message.get("text") || (message.get("hasAttachments") ? "Sent an attachment" : "New message")).replace(/\s+/g, " ").slice(0, 180);
    const sender = session.name || "Someone";
    const recipients = [...new Map(users.map((user) => [user.id, user])).values()].filter((user) => user.id !== session.uid
      && user.exists && user.get("status") === "active"
      && ["admin", "employee", "client"].includes(user.get("role"))
      && canAccessFiles({ uid: user.id, role: user.get("role") as Role }, conversationId, members));
    let sent = 0;
    // Group recipients by their role and notification kind: every click gets the right route.
    for (const role of ["admin", "employee", "client"] as const) {
      for (const kind of ["mention", "message"] as const) {
        const ids = recipients.filter((user) => user.get("role") === role
          && ((everyone || mentions.includes(user.id)) ? "mention" : "message") === kind).map((user) => user.id);
        if (!ids.length) continue;
        const query = `m=${encodeURIComponent(messageId)}`;
        const url = role === "client" ? `/client/chat?${query}` : `${role === "admin" ? "/admin" : "/dashboard"}/chat?c=${encodeURIComponent(conversationId)}&${query}`;
        sent += await sendPush(ids, {
          kind, title: kind === "mention" ? `${sender} mentioned you` : sender,
          body, url, conversationId, id: messageId, tag: `chat:${conversationId}`,
        });
      }
    }
    return { ok: true, data: { sent } };
  } catch (err) {
    return fail(err);
  }
}
