"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { attachmentUrl, downloadAttachment, ext, formatBytes, openAttachment } from "@/lib/attachments";

/** An image/file as shown in a bubble: from Storage (path) or still local (object URL) while uploading. */
export interface ViewAttachment {
  key: string;
  kind: "image" | "file";
  name: string;
  size: number;
  mime?: string;
  path?: string;
  local?: string;
  width?: number;
  height?: number;
  blur?: string;
  pages?: number;
  /** 0–1 while uploading. */
  progress?: number;
  failed?: boolean;
}

export function useAttachmentUrl(path?: string, local?: string) {
  const [url, setUrl] = useState<string | null>(local ?? null);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const retried = useRef(false);
  const load = useCallback((refresh = false) => {
    if (!path || local) return;
    const current = ++generation.current;
    setError(false);
    attachmentUrl(path, refresh)
      .then((u) => { if (generation.current === current) setUrl(u); })
      .catch(() => { if (generation.current === current) setError(true); });
  }, [path, local]);
  useEffect(() => {
    setUrl(local ?? null);
    setError(false);
    retried.current = false;
    if (!local) load();
    return () => { generation.current += 1; };
  }, [path, local, load]);
  const refresh = useCallback(() => {
    if (retried.current || local) { setError(true); return; }
    retried.current = true;
    load(true); // An expired signed URL is refreshed once, without an image-error loop.
  }, [load, local]);
  return { url, error, refresh };
}

/* ---------------- images ---------------- */

/** 1 image = one tile, 2–4 = grid, more = 2×2 grid with "+N". */
export function ImageGrid({ items, onOpen }: { items: ViewAttachment[]; onOpen: (index: number) => void }) {
  if (items.length === 1) {
    const a = items[0];
    const ratio = a.width && a.height ? Math.min(2, Math.max(0.55, a.width / a.height)) : 4 / 3;
    return (
      <div className="w-[min(280px,62vw)]" style={{ aspectRatio: String(ratio) }}>
        <Tile a={a} onClick={() => onOpen(0)} />
      </div>
    );
  }
  const shown = items.slice(0, 4);
  const more = items.length - 4;
  return (
    <div className="grid w-[min(280px,62vw)] grid-cols-2 gap-1">
      {shown.map((a, i) => (
        <div
          key={a.key}
          className={`relative ${items.length === 3 && i === 0 ? "col-span-2 aspect-[2/1]" : "aspect-square"}`}
        >
          <Tile a={a} onClick={() => onOpen(i)} />
          {i === 3 && more > 0 && (
            <button
              onClick={() => onOpen(3)}
              className="absolute inset-0 flex cursor-pointer items-center justify-center rounded-[9px] bg-black/45 text-[20px] text-white"
              aria-label={`${more} more photos`}
            >
              +{more}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Tile({ a, onClick }: { a: ViewAttachment; onClick: () => void }) {
  const { url, error, refresh } = useAttachmentUrl(a.path, a.local);
  const [loaded, setLoaded] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative block h-full w-full cursor-zoom-in overflow-hidden rounded-[9px] bg-hover"
      aria-label={`Open ${a.name}`}
    >
      {a.blur && !loaded && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={a.blur} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover blur-md" />
      )}
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={a.name}
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={refresh}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
        />
      )}
      {error && <span className="absolute inset-0 flex items-center justify-center text-[12px] text-muted">Can’t load</span>}
      {a.progress !== undefined && <UploadOverlay progress={a.progress} failed={a.failed} />}
    </button>
  );
}

function UploadOverlay({ progress, failed }: { progress: number; failed?: boolean }) {
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-black/25">
      {failed ? (
        <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11.5px] text-white">Failed</span>
      ) : (
        <ProgressRing value={progress} light />
      )}
    </span>
  );
}

export function ProgressRing({ value, size = 40, light }: { value: number; size?: number; light?: boolean }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label={`Uploading ${Math.round(value * 100)}%`} role="img">
      <circle cx={size / 2} cy={size / 2} r={r} fill={light ? "rgba(0,0,0,.45)" : "none"} stroke={light ? "rgba(255,255,255,.35)" : "var(--line)"} strokeWidth="2.5" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={light ? "#fff" : "var(--accent-fg)"}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.03, value))}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset 200ms ease-out" }}
      />
    </svg>
  );
}

/* ---------------- documents ---------------- */

export function DocIcon({ name, className = "h-10 w-8" }: { name: string; className?: string }) {
  const e = ext(name).slice(0, 4).toUpperCase() || "FILE";
  return (
    <svg viewBox="0 0 32 40" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M3 1.5h18l8 8V37a1.5 1.5 0 0 1-1.5 1.5h-24A1.5 1.5 0 0 1 2 37V3a1.5 1.5 0 0 1 1-1.5Z" fill="var(--surface)" stroke="var(--line)" />
      <path d="M21 1.5V8a1.5 1.5 0 0 0 1.5 1.5H29" fill="none" stroke="var(--line)" />
      <rect x="4.5" y="22" width="23" height="11" rx="2" fill="var(--accent-bg)" />
      <text x="16" y="30.3" textAnchor="middle" fontSize="7.5" fill="var(--accent-fg)" fontFamily="inherit" fontWeight="500">
        {e}
      </text>
    </svg>
  );
}

export function DocCard({ a, onCancel, onRetry }: { a: ViewAttachment; onCancel?: () => void; onRetry?: () => void }) {
  const toast = useToast();
  const uploading = a.progress !== undefined;
  const meta = [formatBytes(a.size), a.pages ? `${a.pages} page${a.pages === 1 ? "" : "s"}` : null, ext(a.name).toUpperCase()]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex w-[min(300px,66vw)] items-center gap-3 rounded-[9px] border border-line bg-surface/70 p-2.5">
      <DocIcon name={a.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px]" title={a.name}>
          {a.name}
        </p>
        <p className="text-[11.5px] text-muted">{a.failed ? "Upload failed" : uploading ? `Uploading · ${Math.round((a.progress ?? 0) * 100)}%` : meta}</p>
        {a.path && !uploading && (
          <div className="mt-1.5 flex gap-1.5">
            <button
              type="button"
              className="btn btn-sm h-7 px-2 text-[12px]"
              onClick={() => openAttachment({ path: a.path! }).catch(() => toast("Couldn’t open the file", "error"))}
            >
              Open
            </button>
            <button
              type="button"
              className="btn btn-sm h-7 px-2 text-[12px]"
              onClick={() => downloadAttachment({ path: a.path!, name: a.name }).catch(() => toast("Couldn’t download", "error"))}
            >
              Download
            </button>
          </div>
        )}
      </div>
      {uploading && !a.failed && (
        <span className="relative flex shrink-0 items-center justify-center">
          <ProgressRing value={a.progress ?? 0} size={34} />
          {onCancel && (
            <button type="button" onClick={onCancel} className="absolute inset-0 cursor-pointer text-[13px] text-muted hover:text-fg" aria-label="Cancel upload">
              ×
            </button>
          )}
        </span>
      )}
      {a.failed && onRetry && (
        <button type="button" className="btn btn-sm shrink-0" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/* ---------------- lightbox ---------------- */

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
    <AnimatePresence>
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
    </AnimatePresence>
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
      <img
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
