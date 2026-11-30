import "server-only";
import { adminDb, adminMessaging } from "@/lib/firebase/admin";

export type PushKind = "cabin" | "update" | "calendar" | "message" | "mention";

export interface PushMessage {
  kind: PushKind;
  title: string;
  body: string;
  /** Where a click on the notification should go. */
  url: string;
  tag?: string;
  conversationId?: string;
}

export function pushFor(kind: "cabin" | "update", from: string): PushMessage {
  const who = from.split(" ")[0] || "Your admin";
  return kind === "cabin"
    ? { kind, title: "You’re called to the cabin", body: `${who} is calling you in. Tap to say you’re on your way.`, url: "/dashboard" }
    : { kind, title: `${who} is asking for an update`, body: "What are you working on right now? Tap to reply.", url: "/dashboard" };
}

/**
 * Web push via Firebase Cloud Messaging, for when the tab is closed. Tokens live at
 * users/{uid}/fcmTokens/{token}. Does nothing unless NEXT_PUBLIC_FIREBASE_VAPID_KEY is set.
 * Dead tokens are removed. Never throws (push is a best-effort extra).
 */
export async function sendPush(uids: string[], msg: PushMessage): Promise<number> {
  if (!process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || !uids.length) return 0;
  try {
    const db = adminDb();
    const ids = [...new Set(uids)].filter((uid) => /^[A-Za-z0-9_-]{1,128}$/.test(uid));
    if (!ids.length) return 0;
    const users: FirebaseFirestore.DocumentSnapshot[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      users.push(...await db.getAll(...ids.slice(i, i + 200).map((uid) => db.collection("users").doc(uid))));
    }
    const eligible = users.filter((user) => {
      if (!user.exists || user.get("status") !== "active") return false;
      const role = user.get("role");
      if (!["admin", "employee", "client"].includes(role)) return false;
      if ((msg.kind === "cabin" || msg.kind === "update") && role !== "employee") return false;
      const prefs = user.get("notificationPrefs") ?? {};
      const key = msg.kind === "message" ? "messages" : msg.kind === "mention" ? "mentions" : msg.kind;
      if (prefs[key] === false) return false;
      return !(msg.kind === "message" && msg.conversationId && Array.isArray(prefs.muted) && prefs.muted.includes(msg.conversationId));
    });
    const snaps = await Promise.all(eligible.map((user) => user.ref.collection("fcmTokens").get()));
    const refs = snaps.flatMap((s) => s.docs);
    if (!refs.length) return 0;
    let sent = 0;
    for (let i = 0; i < refs.length; i += 500) {
      const chunk = refs.slice(i, i + 500);
      const res = await adminMessaging().sendEachForMulticast({
        tokens: chunk.map((d) => d.id),
        // Data-only avoids duplicate notifications: the shared /sw.js owns display and clicks.
        data: { kind: msg.kind, title: msg.title, body: msg.body, url: msg.url, tag: msg.tag ?? msg.kind },
        webpush: {
          headers: { Urgency: "high", TTL: "900" },
        },
      });
      sent += res.successCount;
      await Promise.all(
        res.responses.map((r, j) => {
          const code = r.error?.code ?? "";
          // invalid-argument can describe a bad payload; it does not prove a token is dead.
          if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
            return chunk[j].ref.delete().catch(() => {});
          }
        }),
      );
    }
    return sent;
  } catch (err) {
    console.error("Push failed", err);
    return 0;
  }
}
