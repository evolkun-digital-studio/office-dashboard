"use client";

import { AnimatePresence, domMax, LazyMotion, m as motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { downloadAttachment } from "@/lib/attachments";
import { useAttachmentUrl, type ViewAttachment } from "./Attachments";

/** Full-screen viewer: zoom, swipe / arrow keys between images, download, Esc to close. */
export function Lightbox({ items, index, onClose }: { items: ViewAttachment[]; index: number | null; onClose: () => void }) {
  const [i, setI] = useState(index ?? 0);
  const [zoom, setZoom] = useState(1);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (index !== null) {
      setI(index);
      setZoom(1);
    }
  }, [index]);

  const go = useCallback(
    (d: number) => {
      setZoom(1);
      setI((x) => Math.min(items.length - 1, Math.max(0, x + d)));
    },
    [items.length],
  );

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, z + 0.5));
      else if (e.key === "-") setZoom((z) => Math.max(1, z - 0.5));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, onClose, go]);

  const a = items[i];
  return (
    <LazyMotion features={domMax}><AnimatePresence>
      {index !== null && a && (
        <motion.div
          className="fixed inset-0 z-[70] flex flex-col bg-black/90"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
        >
          <div className="flex shrink-0 items-center gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white">
            <p className="min-w-0 flex-1 truncate text-[13.5px] text-white/80">
              {a.name} {items.length > 1 && <span className="text-white/50">· {i + 1} of {items.length}</span>}
            </p>
            <LbButton label={zoom > 1 ? "Zoom out" : "Zoom in"} onClick={() => setZoom((z) => (z > 1 ? 1 : 2))}>
              {zoom > 1 ? "−" : "+"}
            </LbButton>
            {a.path && (
              <LbButton label="Download" onClick={() => downloadAttachment({ path: a.path!, name: a.name }).catch(() => toast("Couldn’t download", "error"))}>
                ↓
              </LbButton>
            )}
            <LbButton label="Close" onClick={onClose}>
              ×
            </LbButton>
          </div>

          <div
            className="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden"
            onClick={(e) => e.target === e.currentTarget && onClose()}
            onWheel={(e) => setZoom((z) => Math.min(4, Math.max(1, z - e.deltaY * 0.003)))}
            onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
            onPointerUp={(e) => {
              const s = swipe.current;
              swipe.current = null;
              if (!s || zoom > 1) return;
              const dx = e.clientX - s.x;
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - s.y)) go(dx < 0 ? 1 : -1);
            }}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={a.key}
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="flex h-full w-full items-center justify-center p-4"
                onClick={(e) => e.target === e.currentTarget && onClose()}
              >
                <LbImage a={a} zoom={zoom} onToggleZoom={() => setZoom((z) => (z > 1 ? 1 : 2))} />
              </motion.div>
            </AnimatePresence>
            {i > 0 && (
              <button className="absolute left-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:flex" onClick={() => go(-1)} aria-label="Previous photo">
                ‹
              </button>
            )}
            {i < items.length - 1 && (
              <button className="absolute right-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 sm:flex" onClick={() => go(1)} aria-label="Next photo">
                ›
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence></LazyMotion>
  );
}

function LbImage({ a, zoom, onToggleZoom }: { a: ViewAttachment; zoom: number; onToggleZoom: () => void }) {
  const { url, error, refresh } = useAttachmentUrl(a.path, a.local);
  return (
    <motion.div
      drag={zoom > 1}
      dragMomentum={false}
      animate={{ scale: zoom, ...(zoom === 1 ? { x: 0, y: 0 } : {}) }}
      transition={{ duration: 0.2 }}
      className="relative max-h-full max-w-full"
      onDoubleClick={onToggleZoom}
    >
      {error && <p className="text-sm text-white/80">Can’t load this photo.</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img loading="lazy" decoding="async"
        src={url ?? a.blur ?? undefined}
        onError={refresh}
        alt={a.name}
        draggable={false}
        className={`max-h-[calc(100dvh-7rem)] max-w-[calc(100vw-2rem)] select-none object-contain ${url ? "" : "blur-lg"} ${zoom > 1 ? "cursor-grab" : "cursor-zoom-in"}`}
        onClick={zoom === 1 ? onToggleZoom : undefined}
      />
    </motion.div>
  );
}

function LbButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[18px] text-white/85 transition-colors duration-200 hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}
