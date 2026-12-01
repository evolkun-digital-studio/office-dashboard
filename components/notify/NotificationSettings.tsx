"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { Switch } from "@/components/chat/ChatInfoPanel";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { NotificationHelp, useDevicePush } from "@/components/notify/NotificationEnrollment";
import { useToast } from "@/components/ui/Toast";
import { notificationPermission } from "@/lib/notify";
import { disablePush, enablePush, pushConfigured, sendTestPush } from "@/lib/push";
import { audioStatus, playSound, unlockAudio, type SoundKind } from "@/lib/sounds";
import type { NotificationPrefs } from "@/types";

const TYPES: { pref: keyof NotificationPrefs; label: string; sound?: SoundKind; employee?: boolean }[] = [
  { pref: "cabin", label: "Cabin calls", sound: "cabin", employee: true },
  { pref: "update", label: "Update requests", sound: "update", employee: true },
  { pref: "messages", label: "All new messages", sound: "message" },
  { pref: "directMessages", label: "Direct messages" },
  { pref: "groupMessages", label: "Group and client messages" },
  { pref: "mentions", label: "@mentions", sound: "mention" },
  { pref: "tasks", label: "Task assignments", sound: "task" },
  { pref: "calendar", label: "Calendar approvals and reminders", sound: "calendar" },
];
interface Device { token: string; platform: string; userAgent: string; lastSeenAt: number | null; }

export function NotificationSettings() {
  const { uid, role } = useSession();
  const { prefs, setPrefs } = usePrefs();
  const toast = useToast();
  const push = useDevicePush();
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [busy, setBusy] = useState(false);
  const [vol, setVol] = useState(prefs.volume);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const response = await fetch("/api/notifications", { signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Couldn’t load devices.");
      if (!signal?.aborted) setDevices(data.devices);
    } catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : "Couldn’t load devices."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, uid, push]);
  useEffect(() => {
    const refresh = () => setPerm(notificationPermission());
    refresh(); window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [push]);
  useEffect(() => setVol(prefs.volume), [prefs.volume]);

  const perform = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn’t update notifications. Try again."); }
    finally { setBusy(false); }
  };
  const testSound = async (kind: SoundKind) => {
    if (audioStatus() !== "running") await unlockAudio();
    if (!playSound(kind, { test: true })) toast("Tap anywhere on the page to turn on sound, then try again.", "error");
  };

  return <section aria-labelledby="notif-h" className="border-t border-line pt-6">
    <h2 id="notif-h" className="label">Notifications</h2>
    <div className="mt-4 max-w-xl">
      <label className="block"><span className="flex justify-between text-sm"><span>Sound volume</span><span>{Math.round(vol * 100)}%</span></span>
        <input aria-label="Alert volume" type="range" min={0} max={1} step={0.05} value={vol} onChange={e => setVol(Number(e.target.value))} onPointerUp={() => void setPrefs({ volume: vol })} onKeyUp={() => void setPrefs({ volume: vol })} onBlur={() => vol !== prefs.volume && void setPrefs({ volume: vol })} className="mt-2 w-full accent-[var(--accent-fg)]" />
      </label>
      <ul className="list mt-5">{TYPES.filter(t => !t.employee || role === "employee").map(t => <li key={t.pref} className="list-row flex items-center gap-3 py-3">
        <span className="min-w-0 flex-1 text-sm">{t.label}</span>
        {t.sound && <button className="btn btn-ghost btn-sm" onClick={() => void testSound(t.sound!)}>Test sound</button>}
        <Switch checked={!!prefs[t.pref]} onChange={() => void setPrefs({ [t.pref]: !prefs[t.pref] })} label={`Notifications for ${t.label.toLowerCase()}`} />
      </li>)}</ul>
      <p className="meta mt-3">These preferences apply to all your devices. Mentions can alert you in muted conversations.</p>
      <div className="mt-6 border-t border-line pt-5">
        <p className="text-sm font-medium">This device</p>
        <p className="meta mt-1">Permission: {perm}. Push notifications: {push ? "on" : "off"}.</p>
        <NotificationHelp key={perm} />
        {!pushConfigured() && <p className="mt-2 text-sm text-warning">Push notifications haven’t been configured for this app yet.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={busy} onClick={() => void perform(async () => {
            if (push) { await disablePush(uid, true); toast("Notifications off on this device"); }
            else { await enablePush(uid); await sendTestPush(); toast("Notifications are on ✓"); }
          })}>{push ? "Turn off on this device" : "Turn on"}</button>
          <button className="btn" disabled={busy} onClick={() => void perform(async () => { const sent = await sendTestPush(); toast(`Test sent to ${sent} device${sent === 1 ? "" : "s"}`); })}>Send test notification</button>
        </div>
        <p className="meta mt-3">Android: if notifications arrive late, turn off battery optimisation for Chrome or the installed Office app in your phone’s settings.</p>
      </div>
      <div className="mt-6 border-t border-line pt-5">
        <h3 className="text-sm font-medium">My devices</h3>
        {loading ? <p role="status" className="meta mt-2">Loading devices…</p> : devices.length === 0 ? <p className="meta mt-2">No devices yet. Turn on notifications to add this device.</p> : <ul className="list mt-2">{devices.map(device => <li key={device.token} className="list-row flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1"><p className="text-sm capitalize">{device.platform}</p><p className="meta truncate text-xs" title={device.userAgent}>{device.userAgent}</p><p className="meta text-xs">{device.lastSeenAt ? `Last seen ${new Date(device.lastSeenAt).toLocaleString()}` : "Last seen unavailable"}</p></div>
          <button className="btn btn-sm shrink-0" disabled={busy} onClick={() => void perform(async () => {
            const response = await fetch("/api/notifications", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: device.token }) });
            if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Couldn’t remove device."); }
            if (localStorage.getItem("fcmToken") === device.token) await disablePush(uid, true);
            setDevices(items => items.filter(item => item.token !== device.token));
            toast("Device removed");
          })}>Remove</button>
        </li>)}</ul>}
        <button className="btn btn-ghost btn-sm mt-2" disabled={loading || busy} onClick={() => void load()}>Refresh devices</button>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      {busy && <p role="status" className="meta mt-2">Updating notifications…</p>}
    </div>
  </section>;
}
