"use client";

import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db, getFirebaseApp } from "@/lib/firebase/client";
import { registerOfficeWorker } from "@/lib/service-worker";

const VAPID = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
const TOKEN_KEY = "fcmToken";
const OWNER_KEY = "fcmTokenOwner";
const optOutKey = (uid: string) => `office-push-disabled:${uid}`;

export function isIosDevice() {
  return typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
}
export function needsHomeScreen() {
  return isIosDevice() && !window.matchMedia("(display-mode: standalone)").matches && !(navigator as Navigator & { standalone?: boolean }).standalone;
}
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
  const ref = doc(db(), "users", uid, "fcmTokens", token);
  const existing = await getDoc(ref);
  await setDoc(ref, {
    createdAt: existing.data()?.createdAt ?? serverTimestamp(),
    lastSeenAt: serverTimestamp(),
    platform: isIosDevice() ? "ios" : /Android/i.test(navigator.userAgent) ? "android" : "desktop",
    userAgent: navigator.userAgent.slice(0, 300),
  });
  if (previous && previous !== token && owner === uid) await deleteDoc(doc(db(), "users", uid, "fcmTokens", previous)).catch(() => {});
  try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(OWNER_KEY, uid); } catch { /* Token still works for this installation. */ }
}

export async function enablePush(uid: string) {
  if (!VAPID) throw new Error("Push isn’t set up for this app yet.");
  if (needsHomeScreen()) throw new Error("Use Share → Add to Home Screen, then open Office there (iOS 16.4 or later).");
  if (!pushSupported()) throw new Error("This browser doesn’t support push notifications. On iPhone or iPad, add Office to your Home Screen first.");
  if (process.env.NODE_ENV !== "production") throw new Error("Push is available in the production app.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser settings.");
  await saveToken(uid);
  try { localStorage.removeItem(optOutKey(uid)); } catch {}
  window.dispatchEvent(new Event("office-push-changed"));
}

/** Refresh an opted-in installation after a worker update or token rotation. Never prompts. */
export async function refreshPushToken(uid: string) {
  if (!VAPID || !pushSupported() || process.env.NODE_ENV !== "production") return;
  if (Notification.permission !== "granted") { if (pushEnabledHere(uid)) await disablePush(uid); return; }
  if (needsHomeScreen()) return;
  try { if (localStorage.getItem(optOutKey(uid)) === "1") return; } catch {}
  await saveToken(uid);
  window.dispatchEvent(new Event("office-push-changed"));
}

/** Remove the token before signing out, then unsubscribe this browser from FCM. */
export async function disablePush(uid: string, optOut = false) {
  if (optOut) { try { localStorage.setItem(optOutKey(uid), "1"); } catch {} }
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
  window.dispatchEvent(new Event("office-push-changed"));
}

export async function sendTestPush() {
  const response = await fetch("/api/notifications", { method: "POST" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Couldn’t send a test notification.");
  if (!data.sent) throw new Error("No device received the test. Turn on notifications on a device and try again.");
  return data.sent as number;
}
