"use client";

import { doc, updateDoc } from "firebase/firestore";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { db } from "@/lib/firebase/client";
import { cleanPrefs, readLocalPrefs, writeLocalPrefs } from "@/lib/prefs";
import { useToast } from "@/components/ui/Toast";
import { setSoundPrefs } from "@/lib/sounds";
import type { AppUser, NotificationPrefs } from "@/types";

interface PrefsValue {
  prefs: NotificationPrefs;
  setPrefs: (patch: Partial<NotificationPrefs>) => Promise<void>;
  isMuted: (conversationId: string) => boolean;
  toggleMute: (conversationId: string) => Promise<void>;
}

const PrefsContext = createContext<PrefsValue | null>(null);

export function usePrefs(): PrefsValue {
  const v = useContext(PrefsContext);
  if (!v) throw new Error("usePrefs must be used inside <PrefsProvider>");
  return v;
}

/**
 * Notification/sound preferences. localStorage gives them instantly on load;
 * users/{uid}.notificationPrefs keeps them in sync across devices (server copy wins).
 */
export function PrefsProvider({ uid, profile, children }: { uid: string; profile: AppUser | null; children: React.ReactNode }) {
  const [prefs, setState] = useState<NotificationPrefs>(() => cleanPrefs(typeof window === "undefined" ? {} : readLocalPrefs()));
  const latest = useRef(prefs);
  const toast = useToast();

  const remote = profile?.notificationPrefs;
  const remoteKey = remote ? JSON.stringify(remote) : "";
  useEffect(() => {
    if (!profile) return;
    if (!remote) {
      const defaults = cleanPrefs({});
      latest.current = defaults;
      setState(defaults);
      writeLocalPrefs(defaults);
      void updateDoc(doc(db(), "users", uid), { notificationPrefs: defaults }).catch(console.error);
      return;
    }
    const p = cleanPrefs(remote);
    latest.current = p;
    setState(p);
    writeLocalPrefs(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteKey, uid, !!profile]);

  useEffect(() => setSoundPrefs(prefs), [prefs]);

  const setPrefs = useCallback(
    async (patch: Partial<NotificationPrefs>) => {
      const next = cleanPrefs({ ...latest.current, ...patch });
      latest.current = next;
      setState(next);
      writeLocalPrefs(next);
      try {
        await updateDoc(doc(db(), "users", uid), { notificationPrefs: next });
      } catch (err) {
        console.error(err); // still saved on this device
        toast("Preferences saved on this device, but couldn’t sync to your account. Try again when connected.", "error");
      }
    },
    [uid, toast],
  );

  const isMuted = useCallback((cid: string) => prefs.muted.includes(cid), [prefs.muted]);
  const toggleMute = useCallback(
    (cid: string) => {
      const m = latest.current.muted;
      return setPrefs({ muted: m.includes(cid) ? m.filter((x) => x !== cid) : [...m, cid] });
    },
    [setPrefs],
  );

  const value = useMemo(() => ({ prefs, setPrefs, isMuted, toggleMute }), [prefs, setPrefs, isMuted, toggleMute]);
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}
