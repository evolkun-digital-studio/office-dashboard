"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useState } from "react";
import { IconX } from "@/components/ui/icons";
import { onAudioStatus, playSound, unlockAudio, unlockOnFirstGesture, type AudioStatus } from "@/lib/sounds";

/*
 * Browsers keep sound locked until the person interacts with the page. Instead of a banner over
 * the page we show:
 *  - <SoundButton/>: a speaker in the top bar (muted icon + amber dot while locked);
 *  - <SoundNudge/>: once per session, if still locked 5 s after load, a quiet bottom-left toast.
 * The first pointerdown/keydown anywhere unlocks audio (registered by <SoundNudge/>, mounted once).
 */

type State = { status: AudioStatus; blocked: boolean };

function useAudioState() {
  const [state, setState] = useState<State | null>(null);
  useEffect(() => onAudioStatus(setState), []);
  return state;
}

async function turnOn() {
  await unlockAudio();
  playSound("soft", { test: true });
}

export function SoundButton({ className = "" }: { className?: string }) {
  const state = useAudioState();
  if (!state || state.status === "unsupported") return null;
  const off = state.status !== "running";
  const label = off ? "Sound alerts are off. Click to turn on" : "Sound alerts on";
  return (
    <button
      type="button"
      onClick={() => void (off ? turnOn() : playSound("soft", { test: true }))}
      aria-label={label}
      title={label}
      className={`relative ${className}`}
    >
      {off ? (
        <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
          <path d="m16 9.5 5 5M21 9.5l-5 5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
          <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
        </svg>
      )}
      {off && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-warning ring-2 ring-surface" aria-hidden />}
    </button>
  );
}

const NUDGE_KEY = "soundNudgeShown";

export function SoundNudge() {
  const state = useAudioState();
  const [show, setShow] = useState(false);

  // Unlock on the first tap/key anywhere (the button above updates through onAudioStatus).
  useEffect(() => unlockOnFirstGesture(), []);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(NUDGE_KEY) === "1";
    } catch {}
    if (seen) return;
    const t = setTimeout(() => {
      if (document.querySelector("[data-sound-locked]")) {
        setShow(true);
        try {
          sessionStorage.setItem(NUDGE_KEY, "1");
        } catch {}
      }
    }, 5000);
    return () => clearTimeout(t);
  }, []);

  const locked = state?.status === "suspended";
  useEffect(() => {
    if (!locked) setShow(false);
  }, [locked]);

  return (
    <>
      {locked && <span data-sound-locked hidden />}
      <AnimatePresence>
        {show && locked && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-3 z-[85] flex items-center gap-2 rounded-xl border border-line bg-surface py-2 pl-3.5 pr-1.5 text-[13px] text-fg shadow-soft-lg md:bottom-4 md:left-[88px]"
          >
            <span>Click anywhere to turn on sound alerts</span>
            <button type="button" onClick={() => void turnOn()} className="btn btn-primary btn-sm h-7 px-2.5">
              Turn on
            </button>
            <button type="button" onClick={() => setShow(false)} aria-label="Dismiss" className="icon-btn h-7 w-7 max-md:h-9 max-md:w-9">
              <IconX size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
