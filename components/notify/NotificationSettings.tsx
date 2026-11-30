"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { Switch } from "@/components/chat/ChatInfoPanel";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { useToast } from "@/components/ui/Toast";
import { notificationPermission } from "@/lib/notify";
import { disablePush, enablePush, pushConfigured, pushEnabledHere, pushSupported } from "@/lib/push";
import { audioStatus, playSound, unlockAudio, type SoundKind } from "@/lib/sounds";
import type { NotificationPrefs } from "@/types";

const TYPES: { kind: SoundKind; pref: keyof NotificationPrefs; label: string; hint: string; staff?: boolean; employee?: boolean }[] = [
  { kind: "cabin", pref: "cabin", label: "Cabin calls", hint: "Rings every few seconds until you tap “On my way”.", employee: true },
  { kind: "update", pref: "update", label: "Update requests", hint: "Repeats until you reply or minimise it.", employee: true },
  { kind: "message", pref: "messages", label: "New messages", hint: "A short double tone." },
  { kind: "mention", pref: "mentions", label: "@mentions", hint: "A stronger triple tone, even in muted chats." },
];

/** Sounds & notifications, on the profile page. Saved on this device and on your account. */
export function NotificationSettings() {
  const { uid, role } = useSession();
  const { prefs, setPrefs } = usePrefs();
  const toast = useToast();
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [push, setPush] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [vol, setVol] = useState(prefs.volume);

  useEffect(() => {
    setPerm(notificationPermission());
    setPush(pushEnabledHere(uid));
  }, [uid]);
  useEffect(() => setVol(prefs.volume), [prefs.volume]);

  const test = async (kind: SoundKind) => {
    if (audioStatus() !== "running") await unlockAudio();
    if (!playSound(kind, { test: true })) toast("Your browser is blocking sound. Tap anywhere on the page, then try again.", "error");
  };

  const types = TYPES.filter((t) => !t.employee || role === "employee");

  return (
    <section aria-labelledby="notif-h" className="border-t border-line pt-6">
      <h2 id="notif-h" className="label">
        Sounds &amp; notifications
      </h2>

      <div className="mt-4 max-w-xl">
        <label className="block">
          <span className="flex items-baseline justify-between">
            <span className="text-[14px]">Volume</span>
            <span className="meta">{Math.round(vol * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={vol}
            onChange={(e) => setVol(Number(e.target.value))}
            onPointerUp={() => void setPrefs({ volume: vol })}
            onKeyUp={() => void setPrefs({ volume: vol })}
            onBlur={() => vol !== prefs.volume && void setPrefs({ volume: vol })}
            className="mt-2 w-full accent-[var(--accent-fg)]"
            aria-label="Alert volume"
          />
        </label>

        <ul className="list mt-5">
          {types.map((t) => {
            const on = prefs[t.pref] as boolean;
            return (
              <li key={t.kind} className="list-row flex items-center gap-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px]">{t.label}</p>
                  <p className="meta text-[12.5px]">{t.hint}</p>
                </div>
                <button type="button" className="btn btn-ghost btn-sm shrink-0 text-muted" onClick={() => void test(t.kind)}>
                  Test sound
                </button>
                <Switch checked={on} onChange={() => void setPrefs({ [t.pref]: !on })} label={`Sound for ${t.label.toLowerCase()}`} />
              </li>
            );
          })}
        </ul>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[14px]">Browser notifications</p>
            <p className="meta text-[12.5px]">
              {perm === "granted"
                ? "On. Alerts also show as system notifications while a tab is open."
                : perm === "denied"
                  ? "Blocked. Allow notifications for this site in your browser settings."
                  : perm === "unsupported"
                    ? "Not supported in this browser."
                    : "Show alerts even when you’re in another tab or app."}
            </p>
          </div>
          {perm === "default" && (
            <button className="btn btn-sm shrink-0" onClick={async () => setPerm(await Notification.requestPermission())}>
              Turn on
            </button>
          )}
        </div>

        {pushConfigured() && pushSupported() && (
          <div className="mt-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-[14px]">Notify me when the tab is closed</p>
              <p className="meta text-[12.5px]">
                Messages, mentions, cabin calls and update requests on this device, using your alert preferences.
                On iPhone or iPad, install Office on your Home Screen first.
              </p>
            </div>
            <Switch
              checked={push}
              label="Push notifications on this device"
              onChange={async () => {
                if (pushBusy) return;
                setPushBusy(true);
                try {
                  if (push) {
                    await disablePush(uid);
                    setPush(false);
                    toast("Push notifications off on this device");
                  } else {
                    await enablePush(uid);
                    setPush(true);
                    setPerm(notificationPermission());
                    toast("Push notifications on for this device");
                  }
                } catch (e) {
                  toast(e instanceof Error ? e.message : "Couldn’t change push notifications", "error");
                } finally {
                  setPushBusy(false);
                }
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
