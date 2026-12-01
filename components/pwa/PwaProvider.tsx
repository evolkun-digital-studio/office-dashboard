"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { registerOfficeWorker } from "@/lib/service-worker";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallState {
  available: boolean;
  busy: boolean;
  ios: boolean;
  install: () => Promise<void>;
}

const InstallContext = createContext<InstallState>({ available: false, busy: false, ios: false, install: async () => {} });
const BANNER_KEY = "office-install-banner-dismissed";

export function useOfficeInstall() { return useContext(InstallContext); }

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const prompt = useRef<InstallEvent | null>(null);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ios, setIos] = useState(false);
  const [banner, setBanner] = useState(false);
  const [help, setHelp] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    let cancelled = false;
    let interacted = false;
    let offerPending = false;
    void registerOfficeWorker().then((reg) => {
      if (!cancelled) reg.active?.postMessage({ type: "REFRESH_OFFLINE" });
    }).catch((err) => console.error("Office offline support could not start", err));
    const media = window.matchMedia("(display-mode: standalone)");
    const isStandalone = () => media.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone;
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setIos(isIos);
    const offerBanner = () => {
      offerPending = true;
      // Keep automatic installation UI out of the first paint. Availability is
      // still tracked immediately for the account menu and explicit installs.
      if (!interacted) return;
      try { setBanner(localStorage.getItem(BANNER_KEY) !== "1"); } catch { setBanner(true); }
    };
    const firstInteraction = () => {
      if (interacted) return;
      interacted = true;
      if (offerPending && !isStandalone()) offerBanner();
    };
    if (isIos && !isStandalone()) { setAvailable(true); offerBanner(); }
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      if (isStandalone()) return;
      prompt.current = event as InstallEvent;
      setAvailable(true);
      offerBanner();
    };
    const installed = () => {
      offerPending = false;
      prompt.current = null;
      setAvailable(false);
      setBanner(false);
      setHelp(false);
    };
    const changed = () => { if (isStandalone()) installed(); };
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", installed);
    window.addEventListener("pointerdown", firstInteraction, { once: true, passive: true });
    window.addEventListener("keydown", firstInteraction, { once: true });
    media.addEventListener("change", changed);
    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", installed);
      window.removeEventListener("pointerdown", firstInteraction);
      window.removeEventListener("keydown", firstInteraction);
      media.removeEventListener("change", changed);
    };
  }, []);

  const dismiss = useCallback(() => {
    setBanner(false);
    setHelp(false);
    try { localStorage.setItem(BANNER_KEY, "1"); } catch { /* Session-only dismissal if storage is unavailable. */ }
  }, []);

  const install = useCallback(async () => {
    if (busy) return;
    setError("");
    if (ios) { setHelp(true); return; }
    const event = prompt.current;
    if (!event) return;
    setBusy(true);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") dismiss();
    } catch {
      setError("Installation could not start. Use your browser’s Install app menu to try again.");
      setHelp(true);
    } finally {
      prompt.current = null;
      setAvailable(false);
      setBanner(false);
      setBusy(false);
    }
  }, [busy, dismiss, ios]);

  return (
    <InstallContext.Provider value={{ available, busy, ios, install }}>
      {children}
      {((available && banner) || help) && (
        <aside aria-label="Install Office" className={`pwa-install-banner rounded-xl border border-line bg-surface p-4 text-fg shadow-soft-lg ${help ? "" : "md:hidden"}`}>
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img loading="lazy" decoding="async" src="/icons/icon-192.png" width="40" height="40" alt="" className="shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Office, one tap away</p>
              <p className="mt-1 text-xs leading-5 text-muted">
                {error || (ios ? "Tap Share → Add to Home Screen" : "Open Office from your home screen or desktop.")}
              </p>
              {!ios && available && <button type="button" className="btn btn-primary btn-sm mt-3" disabled={busy} onClick={() => void install()}>{busy ? "Opening…" : "Install Office app"}</button>}
            </div>
            <button type="button" className="icon-btn shrink-0" aria-label="Dismiss install banner" onClick={dismiss}>×</button>
          </div>
        </aside>
      )}
    </InstallContext.Provider>
  );
}
