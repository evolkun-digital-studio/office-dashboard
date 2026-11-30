"use client";

import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db, getFirebaseApp } from "@/lib/firebase/client";
import { registerOfficeWorker } from "@/lib/service-worker";

const VAPID = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
const TOKEN_KEY = "fcmToken";
const OWNER_KEY = "fcmTokenOwner";

export function pushConfigured() { return !!VAPID; }
export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined";
}
export function pushEnabledHere(uid?: string) {
  try { return !!localStorage.getItem(TOKEN_KEY) && (!uid || localStorage.getItem(OWNER_KEY) === uid); }
  catch { return false; }
}

async function saveToken(uid: string) {
  const { getMessaging, getToken, deleteToken, isSupported } = await import("firebase/messaging");
  if (!(await isSupported())) throw new Error("This browser doesn’t support push notifications.");
  let oldOwner: string | null = null;
  try { oldOwner = localStorage.getItem(OWNER_KEY); } catch {}
  if (oldOwner && oldOwner !== uid) await deleteToken(getMessaging(getFirebaseApp()));
  const reg = await registerOfficeWorker();
  const token = await getToken(getMessaging(getFirebaseApp()), { vapidKey: VAPID, serviceWorkerRegistration: reg });
  if (!token) throw new Error("Couldn’t get a push token.");
  let previous: string | null = null;
  let owner: string | null = null;
  try { previous = localStorage.getItem(TOKEN_KEY); owner = localStorage.getItem(OWNER_KEY); } catch {}
  await setDoc(doc(db(), "users", uid, "fcmTokens", token), { createdAt: serverTimestamp(), userAgent: navigator.userAgent.slice(0, 300) });
  if (previous && previous !== token && owner === uid) await deleteDoc(doc(db(), "users", uid, "fcmTokens", previous)).catch(() => {});
  try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(OWNER_KEY, uid); } catch { /* Token still works for this installation. */ }
}

export async function enablePush(uid: string) {
  if (!VAPID) throw new Error("Push isn’t set up for this app yet.");
  if (!pushSupported()) throw new Error("This browser doesn’t support push notifications. On iPhone or iPad, add Office to your Home Screen first.");
  if (process.env.NODE_ENV !== "production") throw new Error("Push is available in the production app.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
  await saveToken(uid);
}

/** Refresh an opted-in installation after a worker update or token rotation. Never prompts. */
export async function refreshPushToken(uid: string) {
  if (!VAPID || !pushSupported() || process.env.NODE_ENV !== "production") return;
  if (Notification.permission !== "granted") { if (pushEnabledHere(uid)) await disablePush(uid); return; }
  if (pushEnabledHere(uid)) await saveToken(uid);
  // Legacy tokens predate the owner marker. Remove their subscription rather than
  // associating one person's token with another account on a shared device.
  else {
    try {
      if (localStorage.getItem(TOKEN_KEY) && !localStorage.getItem(OWNER_KEY)) await disablePush(uid);
      else if (localStorage.getItem(OWNER_KEY) && localStorage.getItem(OWNER_KEY) !== uid) {
        const { getMessaging, deleteToken, isSupported } = await import("firebase/messaging");
        if (await isSupported()) await deleteToken(getMessaging(getFirebaseApp()));
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(OWNER_KEY);
      }
    } catch {}
  }
}

/** Remove the token before signing out, then unsubscribe this browser from FCM. */
export async function disablePush(uid: string) {
  let token: string | null = null;
  let owner: string | null = null;
  try { token = localStorage.getItem(TOKEN_KEY); owner = localStorage.getItem(OWNER_KEY); } catch {}
  if (owner && owner !== uid) return;
  if (token) await deleteDoc(doc(db(), "users", uid, "fcmTokens", token)).catch(() => {});
  try {
    const { getMessaging, deleteToken, isSupported } = await import("firebase/messaging");
    if (await isSupported()) await deleteToken(getMessaging(getFirebaseApp()));
  } catch { /* Best effort if the browser has already cleared its subscription. */ }
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(OWNER_KEY); } catch {}
}
