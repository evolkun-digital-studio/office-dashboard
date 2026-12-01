"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useToast } from "@/components/ui/Toast";
import { enablePush, isIosDevice, needsHomeScreen, pushEnabledHere, sendTestPush } from "@/lib/push";
import { getFirebaseApp } from "@/lib/firebase/client";
import { playSound } from "@/lib/sounds";

export function useDevicePush() {
  const { uid } = useSession();
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    const refresh = () => setEnabled(typeof Notification !== "undefined" && Notification.permission === "granted" && pushEnabledHere(uid));
    refresh();
    window.addEventListener("office-push-changed", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("office-push-changed", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [uid]);
  return enabled;
}

export function NotificationHelp() {
  const [help, setHelp] = useState("");
  useEffect(() => {
    setHelp(needsHomeScreen()
      ? "Add Office to your Home Screen to get notifications. In Safari, tap Share → Add to Home Screen, then open Office from that icon (iOS 16.4 or later)."
      : typeof Notification !== "undefined" && Notification.permission === "denied"
        ? isIosDevice() ? "Open Settings → Notifications → Office and allow notifications." : "In Chrome, open this site’s settings → Notifications → Allow. Then return to Office."
        : "Messages, calls and updates can reach you even when Office is closed.");
  }, []);
  return <p className="mt-3 text-sm text-muted">{help}</p>;
}

export function NotificationEnrollment() {
  const { uid, role } = useSession();
  const enabled = useDevicePush();
  const pathname = usePathname();
  const toast = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const [first, setFirst] = useState(false);
  const [banner, setBanner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = role === "admin" ? "/admin" : role === "client" ? "/client" : "/dashboard";
  const key = `office-notifications-seen:${uid}`;
  const dayKey = `${key}:dismissed`;
  const day = () => new Intl.DateTimeFormat("en-CA").format(new Date());
  useEffect(() => {
    const refresh = () => {
      try {
        setFirst(!localStorage.getItem(key));
        setBanner(localStorage.getItem(dayKey) !== day());
      } catch { setFirst(true); }
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 60_000);
    return () => { document.removeEventListener("visibilitychange", refresh); clearInterval(timer); };
  }, [key, dayKey]);
  const skip = useCallback(() => {
    try { localStorage.setItem(key, "1"); localStorage.setItem(dayKey, day()); } catch {}
    setFirst(false); setBanner(false);
  }, [key, dayKey]);
  useEffect(() => {
    if (first && !enabled) dialog.current?.showModal();
    else dialog.current?.close();
  }, [first, enabled]);

  // SDK forwards foreground messages from the single shared worker. Existing realtime
  // providers own chat/call/update popups and sounds; avoid repeating those alerts here.
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void import("firebase/messaging").then(async ({ getMessaging, isSupported, onMessage }) => {
      if (!(await isSupported()) || cancelled) return;
      unsubscribe = onMessage(getMessaging(getFirebaseApp()), payload => {
        const kind = payload.data?.type || payload.data?.kind;
        if (document.visibilityState !== "visible" || ["cabin", "update", "message", "mention", "calendar"].includes(kind || "")) return;
        toast(payload.data?.title || payload.notification?.title || "Office notification");
        playSound(kind === "task" ? "task" : "message", { test: kind === "test" });
      });
    }).catch(() => {});
    return () => { cancelled = true; unsubscribe?.(); };
  }, [toast]);

  const turnOn = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await enablePush(uid);
      try { await sendTestPush(); toast("Notifications are on ✓"); }
      catch (e) { toast(e instanceof Error ? e.message : "Test notification could not be sent", "error"); }
      skip();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t turn on notifications."); }
    finally { setBusy(false); }
  };
  return <>
    <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) skip(); }} className="fixed inset-0 m-auto h-dvh max-h-dvh w-screen max-w-none bg-surface p-6 text-fg backdrop:bg-black/30 sm:h-auto sm:max-w-lg sm:rounded-xl sm:p-8">
      <div className="flex min-h-full flex-col justify-center sm:min-h-0">
        <p className="label">Stay in the loop</p>
        <h1 className="mt-3 text-2xl font-semibold">Turn on notifications so you never miss a cabin call</h1>
        <NotificationHelp />
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        <button autoFocus className="btn btn-primary mt-6 min-h-12 w-full" disabled={busy} onClick={() => void turnOn()}>{busy ? "Turning on…" : "Turn on"}</button>
        <button className="btn btn-ghost mt-3 w-full" disabled={busy} onClick={skip}>Skip for now</button>
      </div>
    </dialog>
    {!enabled && !first && banner && pathname === base && <aside aria-label="Enable notifications" className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[80] mx-auto flex max-w-lg items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-soft-lg md:bottom-4">
      <span className="flex-1 text-sm">Turn on notifications for calls and messages.</span>
      <Link className="btn btn-primary btn-sm" href={`${base}/profile#notifications`}>Turn on</Link>
      <button className="icon-btn" aria-label="Dismiss notification reminder for today" onClick={skip}>×</button>
    </aside>}
  </>;
}
