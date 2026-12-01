"use client";

/*
 * Alert sounds, synthesised with Web Audio (no audio files, nothing copyrighted).
 * Everything goes oscillator → envelope → master gain → DynamicsCompressor → speakers,
 * so alerts are loud without clipping.
 *
 * Browsers keep an AudioContext "suspended" until the person interacts with the page.
 * We never fail silently: subscribers (the top-bar sound button and the one-time "turn on sound alerts" toast) hear
 * about the state, and about every alert that couldn't play.
 */

import { DEFAULT_PREFS } from "@/lib/prefs";
import type { NotificationPrefs } from "@/types";

/** "soft" = a quiet ping for a mention in the chat you're already looking at (follows the mentions setting). */
export type SoundKind = "cabin" | "update" | "message" | "mention" | "soft" | "task" | "calendar";
export type AudioStatus = "running" | "suspended" | "unsupported";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let prefs: NotificationPrefs = DEFAULT_PREFS;
let blocked = false;
const listeners = new Set<(s: { status: AudioStatus; blocked: boolean }) => void>();

function emit() {
  const s = { status: audioStatus(), blocked };
  listeners.forEach((l) => l(s));
}

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 8;
  comp.ratio.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;
  master = ctx.createGain();
  master.gain.value = prefs.volume;
  master.connect(comp).connect(ctx.destination);
  ctx.onstatechange = () => {
    if (ctx?.state === "running") blocked = false;
    emit();
  };
  return ctx;
}

export function audioStatus(): AudioStatus {
  const c = getCtx();
  if (!c) return "unsupported";
  return c.state === "running" ? "running" : "suspended";
}

export function onAudioStatus(cb: (s: { status: AudioStatus; blocked: boolean }) => void) {
  listeners.add(cb);
  cb({ status: audioStatus(), blocked });
  return () => {
    listeners.delete(cb);
  };
}

/** Resume audio (must run inside a user gesture). Also plays a silent blip for iOS. */
export async function unlockAudio() {
  const c = getCtx();
  if (!c) return;
  try {
    await c.resume();
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(c.destination);
    s.start(0);
  } catch {}
  emit();
}

/** Unlocks on the first tap/key anywhere. Returns a cleanup function. */
export function unlockOnFirstGesture() {
  const go = () => void unlockAudio();
  const opts = { once: true, capture: true } as const;
  window.addEventListener("pointerdown", go, opts);
  window.addEventListener("keydown", go, opts);
  window.addEventListener("touchend", go, opts);
  return () => {
    window.removeEventListener("pointerdown", go, opts);
    window.removeEventListener("keydown", go, opts);
    window.removeEventListener("touchend", go, opts);
  };
}

export function setSoundPrefs(p: NotificationPrefs) {
  prefs = p;
  if (master && ctx) master.gain.setTargetAtTime(p.volume, ctx.currentTime, 0.02);
}

const enabled = (k: SoundKind) =>
  k === "task" ? prefs.tasks : k === "calendar" ? prefs.calendar : k === "cabin" ? prefs.cabin : k === "update" ? prefs.update : k === "message" ? prefs.messages : prefs.mentions; // mention + soft

/* ---------------- synthesis ---------------- */

function tone(c: AudioContext, out: AudioNode, f: number, at: number, dur: number, type: OscillatorType = "sine", peak = 1) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + 0.01);
  g.gain.setValueAtTime(peak, at + Math.max(0.01, dur - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + dur + 0.02);
}

/** Short, punchy double tone. */
function messagePattern(c: AudioContext, out: AudioNode, t: number) {
  tone(c, out, 880, t, 0.13, "triangle", 0.9);
  tone(c, out, 1318.5, t + 0.15, 0.18, "triangle", 0.9);
}

/** Stronger rising triple tone. */
function mentionPattern(c: AudioContext, out: AudioNode, t: number) {
  [987.8, 1318.5, 1760].forEach((f, i) => {
    tone(c, out, f, t + i * 0.13, 0.14, "square", 0.45);
    tone(c, out, f, t + i * 0.13, 0.16, "sine", 0.7);
  });
}

/** One gentle, quiet ping. */
function softPattern(c: AudioContext, out: AudioNode, t: number) {
  tone(c, out, 1318.5, t, 0.22, "sine", 0.3);
}

/** Telephone-style ring: two 0.8 s trills (two notes alternating 20×/s). ~1.9 s long. */
function cabinPattern(c: AudioContext, out: AudioNode, t: number) {
  for (const burst of [0, 1.05]) {
    for (let i = 0; i < 16; i++) {
      const f = i % 2 ? 1318.5 : 1046.5;
      tone(c, out, f, t + burst + i * 0.05, 0.055, "square", 0.35);
    }
  }
}

/** Marimba-ish descending three notes — clearly not the cabin ring. */
function updatePattern(c: AudioContext, out: AudioNode, t: number) {
  [783.99, 659.25, 523.25].forEach((f, i) => {
    tone(c, out, f, t + i * 0.22, 0.45, "sine", 1);
    tone(c, out, f * 2, t + i * 0.22, 0.12, "sine", 0.3);
  });
}

const PATTERNS: Record<SoundKind, (c: AudioContext, out: AudioNode, t: number) => void> = {
  message: messagePattern,
  task: messagePattern,
  calendar: messagePattern,
  mention: mentionPattern,
  soft: softPattern,
  cabin: cabinPattern,
  update: updatePattern,
};

/**
 * Plays one alert. Returns false when it couldn't be heard (audio locked or the kind is
 * switched off). A locked play flags `blocked`, so the unlock banner gets louder.
 */
export function playSound(kind: SoundKind, opts: { test?: boolean; volume?: number } = {}): boolean {
  if (!opts.test && !enabled(kind)) return false;
  const c = getCtx();
  if (!c || !master) return false;
  if (c.state !== "running") {
    c.resume().catch(() => {});
    if ((c.state as string) !== "running") {
      blocked = true;
      emit();
      return false;
    }
  }
  let out: AudioNode = master;
  if (opts.volume !== undefined) {
    const g = c.createGain();
    g.gain.value = prefs.volume ? opts.volume / prefs.volume : 0;
    g.connect(master);
    out = g;
  }
  PATTERNS[kind](c, out, c.currentTime + 0.02);
  return true;
}

/**
 * Repeats an alert until stopped: cabin calls every 2.5 s (max 60 s),
 * update requests every 3 s (max 30 s). Returns stop().
 */
export function startRepeating(kind: "cabin" | "update", opts: { everyMs?: number; maxMs?: number } = {}) {
  const every = opts.everyMs ?? (kind === "cabin" ? 2500 : 3000);
  const max = opts.maxMs ?? (kind === "cabin" ? 60_000 : 30_000);
  playSound(kind);
  const t = setInterval(() => playSound(kind), every);
  const end = setTimeout(() => clearInterval(t), max);
  return () => {
    clearInterval(t);
    clearTimeout(end);
  };
}

/** Light vibration on phones that support it. */
export function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
}
