"use client";

import { m as motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { emojiCategories, TONES, withTone } from "@/lib/emoji-data";

const RECENT_KEY = "recentEmoji";
const TONE_KEY = "emojiTone";
const MAX_RECENT = 24;

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/**
 * Small self-built emoji picker (lazy-loaded): category tabs, search, skin tones and
 * "Recently used". A popover on desktop, a bottom sheet on phones.
 */
export default function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const cats = useMemo(() => emojiCategories(), []);
  const [q, setQ] = useState("");
  const [tone, setTone] = useState(0);
  const [toneOpen, setToneOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState("recent");
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRecent(readRecent());
    setTone(Number(localStorage.getItem(TONE_KEY) ?? 0) || 0);
    // Don't pop the keyboard up on phones.
    if (window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus();
  }, []);

  useEffect(() => {
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as HTMLElement;
      if (box.current && !box.current.contains(t) && !t.closest("[data-emoji-toggle]")) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      window.removeEventListener("keydown", key, true);
    };
  }, [onClose]);

  const pick = (raw: string, toned: boolean) => {
    const e = toned ? withTone(raw, TONES[tone]) : raw;
    onPick(e);
    const next = [e, ...recent.filter((x) => x !== e)].slice(0, MAX_RECENT);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  };

  const s = q.trim().toLowerCase();
  const results = useMemo(
    () => (s ? cats.flatMap((c) => c.emojis).filter((x) => x.words.includes(s) || x.e === s).slice(0, 120) : []),
    [s, cats],
  );

  const jump = (id: string) => {
    setActive(id);
    const el = scroller.current?.querySelector<HTMLElement>(`[data-cat="${id}"]`);
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 4, behavior: "smooth" });
  };

  const onScroll = () => {
    const sc = scroller.current;
    if (!sc) return;
    const heads = [...sc.querySelectorAll<HTMLElement>("[data-cat]")];
    let cur = heads[0]?.dataset.cat ?? "recent";
    for (const h of heads) if (h.offsetTop - sc.scrollTop <= 24) cur = h.dataset.cat!;
    setActive(cur);
  };

  return (
    <>
      <motion.div
        className="fixed inset-0 z-40 bg-black/20 sm:hidden dark:bg-black/50"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        ref={box}
        role="dialog"
        aria-label="Emoji"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 8 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="fixed inset-x-0 bottom-0 z-50 flex h-[min(60dvh,420px)] flex-col overflow-hidden rounded-t-xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:absolute sm:inset-x-auto sm:bottom-full sm:left-3 sm:mb-2 sm:h-[380px] sm:w-[340px] sm:rounded-lg sm:pb-0"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-line p-2">
          <input
            ref={searchRef}
            className="input h-8 text-[13.5px]"
            placeholder="Search emoji"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search emoji"
          />
          <div className="relative">
            <button
              type="button"
              className="btn btn-ghost btn-sm h-8 w-8 px-0 text-[18px]"
              onClick={() => setToneOpen((v) => !v)}
              aria-label="Skin tone"
              aria-expanded={toneOpen}
            >
              {withTone("👋", TONES[tone])}
            </button>
            {toneOpen && (
              <div className="absolute right-0 top-full z-10 mt-1 flex gap-0.5 rounded-lg border border-line bg-surface p-1">
                {TONES.map((t, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setTone(i);
                      setToneOpen(false);
                      try {
                        localStorage.setItem(TONE_KEY, String(i));
                      } catch {}
                    }}
                    aria-label={i === 0 ? "Default skin tone" : `Skin tone ${i}`}
                    aria-pressed={tone === i}
                    className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[18px] transition-colors duration-150 hover:bg-hover ${
                      tone === i ? "bg-accent-bg" : ""
                    }`}
                  >
                    {withTone("👋", t)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {!s && (
          <div role="tablist" aria-label="Emoji categories" className="no-scrollbar flex shrink-0 gap-0.5 overflow-x-auto border-b border-line px-1.5 py-1">
            {[{ id: "recent", label: "Recently used", icon: "🕘" }, ...cats].map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={active === c.id}
                aria-label={c.label}
                title={c.label}
                onClick={() => jump(c.id)}
                className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[17px] transition-colors duration-150 ${
                  active === c.id ? "bg-accent-bg" : "opacity-70 hover:bg-hover hover:opacity-100"
                }`}
              >
                {c.icon}
              </button>
            ))}
          </div>
        )}

        <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {s ? (
            results.length ? (
              <Grid items={results.map((x) => ({ e: x.e, tone: x.tone, label: x.words }))} tone={tone} onPick={pick} />
            ) : (
              <p className="meta px-2 py-6 text-center">No emoji found.</p>
            )
          ) : (
            <>
              <Head id="recent" label="Recently used" />
              {recent.length ? (
                <Grid items={recent.map((e) => ({ e, tone: false, label: e }))} tone={0} onPick={pick} />
              ) : (
                <p className="meta px-2 pb-2 text-[12.5px]">Emoji you use will show up here.</p>
              )}
              {cats.map((c) => (
                <div key={c.id}>
                  <Head id={c.id} label={c.label} />
                  <Grid items={c.emojis.map((x) => ({ e: x.e, tone: x.tone, label: x.words }))} tone={tone} onPick={pick} />
                </div>
              ))}
            </>
          )}
        </div>
      </motion.div>
    </>
  );
}

function Head({ id, label }: { id: string; label: string }) {
  return (
    <p data-cat={id} className="label sticky top-0 z-[1] bg-surface/95 px-1.5 pb-1 pt-2.5 text-[10px] backdrop-blur-sm">
      {label}
    </p>
  );
}

function Grid({
  items,
  tone,
  onPick,
}: {
  items: { e: string; tone: boolean; label: string }[];
  tone: number;
  onPick: (e: string, toned: boolean) => void;
}) {
  return (
    <div className="grid grid-cols-8 gap-0.5">
      {items.map((x) => {
        const shown = x.tone ? withTone(x.e, TONES[tone]) : x.e;
        return (
          <button
            key={x.e + x.label}
            type="button"
            title={x.label}
            aria-label={x.label}
            onMouseDown={(ev) => ev.preventDefault()} /* keep the caret in the composer */
            onClick={() => onPick(x.e, x.tone)}
            className="flex aspect-square cursor-pointer items-center justify-center rounded-md text-[22px] leading-none transition-colors duration-150 hover:bg-hover"
            style={{ fontFamily: '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif' }}
          >
            {shown}
          </button>
        );
      })}
    </div>
  );
}
