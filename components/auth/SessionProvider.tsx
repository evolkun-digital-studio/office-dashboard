"use client";

import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { clientAuth, db } from "@/lib/firebase/client";
import { HEARTBEAT_MS } from "@/lib/constants";
import { recordActiveMinute } from "@/lib/activity";
import { PrefsProvider } from "@/components/notify/PrefsProvider";
import { disablePush, refreshPushToken } from "@/lib/push";
import { restoreFirebaseSession } from "@/lib/firebase/restore-session";
import type { AppUser, Role } from "@/types";

interface SessionValue {
  uid: string;
  role: Role;
  profile: AppUser | null;
  ready: boolean;
  logout: (reason?: string) => Promise<void>;
  /**
   * Call right before an action that bumps MY OWN sessionVersion (e.g. changing my password),
   * so this tab isn't signed out by it; other tabs/devices still are.
   * Returns undo(), for when the action turned out not to bump it.
   */
  expectSessionBump: () => () => void;
}

const SessionContext = createContext<SessionValue | null>(null);
let signingOut = false;

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession must be used inside <SessionProvider>");
  return v;
}

export async function signOutEverywhere(reason?: string) {
  signingOut = true;
  try {
    await fetch("/api/auth/session", { method: "DELETE" });
  } catch {}
  try {
    await signOut(clientAuth());
  } catch {}
  window.location.replace(reason ? `/login?reason=${reason}` : "/login");
}

export function SessionProvider({
  uid,
  role,
  children,
}: {
  uid: string;
  role: Role;
  children: React.ReactNode;
}) {
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const baselineVersion = useRef<number | null>(null);
  /** Bumps announced by expectSessionBump() before the listener had a baseline. */
  const pendingBumps = useRef(0);
  const leaving = useRef(false);

  const expectSessionBump = useCallback(() => {
    if (baselineVersion.current === null) pendingBumps.current += 1;
    else baselineVersion.current += 1;
    let undone = false;
    return () => {
      if (undone) return;
      undone = true;
      if (baselineVersion.current === null) pendingBumps.current = Math.max(0, pendingBumps.current - 1);
      else baselineVersion.current -= 1;
    };
  }, []);

  const logout = useCallback(async (reason?: string) => {
    if (leaving.current) return;
    leaving.current = true;
    if (role !== "client") {
      // Best effort: mark offline before leaving.
      try {
        await updateDoc(doc(db(), "users", uid), { online: false, lastSeen: serverTimestamp() });
      } catch {}
    }
    // This device shouldn't get pushes for the account any more.
    await disablePush(uid).catch(() => {});
    await signOutEverywhere(reason);
  }, [role, uid]);

  // 1. The client SDK must be signed in as the same user as the server session.
  useEffect(() => {
    let cancelled = false;
    let restoring = false;
    const unsubscribe = onAuthStateChanged(clientAuth(), (user) => {
      if (cancelled || leaving.current || signingOut) return;
      if (user?.uid === uid) {
        setAuthReady(true);
        return;
      }
      if (user) { void logout("expired"); return; }
      if (restoring) return;
      restoring = true;
      // An installed app may have its valid cookie before Firebase has local state.
      // The server checks revocation + active account before issuing a custom token.
      void restoreFirebaseSession(
        () => !cancelled && !leaving.current && !signingOut,
        () => leaving.current || signingOut,
      ).catch(() => { if (!cancelled && !leaving.current && !signingOut) void logout("expired"); });
    });
    return () => { cancelled = true; unsubscribe(); };
  }, [uid, logout]);

  useEffect(() => {
    if (authReady && profile?.status === "active") void refreshPushToken(uid).catch(() => {});
  }, [authReady, profile?.status, uid]);

  // 2. Watch our own user doc: kicked out (sessionVersion bump), banned or removed → sign out now.
  useEffect(() => {
    if (!authReady) return;
    return onSnapshot(
      doc(db(), "users", uid),
      (snap) => {
        if (!snap.exists()) return void logout("removed");
        const data = { id: snap.id, ...snap.data() } as AppUser;
        if (data.status === "banned") return void logout("banned");
        if (data.status === "removed") return void logout("removed");
        const v = data.sessionVersion ?? 0;
        if (baselineVersion.current === null) {
          baselineVersion.current = v + pendingBumps.current;
          pendingBumps.current = 0;
        } else if (v > baselineVersion.current) return void logout("kicked");
        setProfile(data);
      },
      // Rules deny reads once an account is disabled/removed.
      () => void logout("expired"),
    );
  }, [authReady, uid, logout]);

  // 3. Presence heartbeat (team members; clients don't show presence).
  useEffect(() => {
    if (!authReady || role === "client") return;
    const ref = doc(db(), "users", uid);
    const beat = () => updateDoc(ref, { online: true, lastSeen: serverTimestamp() }).catch(() => {});
    const offline = () => updateDoc(ref, { online: false, lastSeen: serverTimestamp() }).catch(() => {});
    const onVisible = () => document.visibilityState === "visible" && beat();
    // Each heartbeat minute also counts towards today's activity (activity/{uid}_{date}).
    const minute = () => {
      beat();
      void recordActiveMinute(uid);
    };

    minute();
    const t = setInterval(minute, HEARTBEAT_MS);
    window.addEventListener("pagehide", offline);
    window.addEventListener("beforeunload", offline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", offline);
      window.removeEventListener("beforeunload", offline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [authReady, role, uid]);

  return (
    <SessionContext.Provider value={{ uid, role, profile, ready: authReady && !!profile, logout, expectSessionBump }}>
      <PrefsProvider uid={uid} profile={profile}>
        {authReady && profile?.status === "active" ? children : (
          <main className="flex min-h-dvh items-center justify-center bg-surface p-6 text-sm text-muted" role="status">Opening Office…</main>
        )}
      </PrefsProvider>
    </SessionContext.Provider>
  );
}
