"use client";

import { doc, getDoc, increment, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { localDate } from "@/lib/utils";

/*
 * activity/{uid}_{YYYY-MM-DD} — one doc per person per LOCAL day.
 * The rules only allow +1 steps: one heartbeat minute, or one sent message.
 */

const ref = (uid: string, date: string) => doc(db(), "activity", `${uid}_${date}`);

/** The day we already know has a firstSeenAt (so we don't re-read every minute). */
let firstSeenKnown: string | null = null;

/** Called by the 60-second presence heartbeat. Best effort; never throws. */
export async function recordActiveMinute(uid: string) {
  const date = localDate();
  const key = `${uid}_${date}`;
  const data: Record<string, unknown> = {
    uid,
    date,
    activeMinutes: increment(1),
    lastSeenAt: serverTimestamp(),
  };
  try {
    if (firstSeenKnown !== key) {
      const snap = await getDoc(ref(uid, date));
      if (!snap.exists() || !snap.get("firstSeenAt")) data.firstSeenAt = serverTimestamp();
    }
    await setDoc(ref(uid, date), data, { merge: true });
    firstSeenKnown = key;
  } catch {
    // Another tab already counted this minute, or we're offline. Fine.
  }
}

/** Called after a message is sent (staff only). Best effort; never throws. */
export async function recordMessageSent(uid: string) {
  const date = localDate();
  try {
    await setDoc(ref(uid, date), { uid, date, messagesSent: increment(1) }, { merge: true });
  } catch {}
}
