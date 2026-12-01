"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Avatar, TINT_COUNT } from "@/components/chat/People";
import { Modal } from "@/components/ui/Modal";
import { loadImage, renderAvatar, type Crop } from "@/lib/profile";

const VIEW = 240; // crop viewport, px

export interface AvatarChange {
  photo: string | null;
  photoThumb: string | null;
  avatarTint: number | null;
}

/**
 * Upload a photo, pan/zoom it inside a square, and save it as a 256×256 WebP data URL.
 * Or skip the photo and use initials on one of six calm tints.
 */
export function AvatarEditor({
  open,
  name,
  current,
  onClose,
  onSave,
}: {
  open: boolean;
  name: string;
  current: AvatarChange;
  onClose: () => void;
  onSave: (v: AvatarChange) => void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [tint, setTint] = useState<number>(current.avatarTint ?? 0);
  const [mode, setMode] = useState<"photo" | "initials">(current.photo ? "photo" : "initials");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setImg(null);
    setZoom(1);
    setError(null);
    setTint(current.avatarTint ?? 0);
    setMode(current.photo ? "photo" : "initials");
  }, [open, current.avatarTint, current.photo]);

  useEffect(() => () => {
    if (img?.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
  }, [img]);

  // Geometry: the image covers the viewport at zoom 1.
  const base = img ? VIEW / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const scale = base * zoom;
  const w = img ? img.naturalWidth * scale : VIEW;
  const h = img ? img.naturalHeight * scale : VIEW;
  const clamp = (p: { x: number; y: number }) => ({
    x: Math.min(0, Math.max(VIEW - w, p.x)),
    y: Math.min(0, Math.max(VIEW - h, p.y)),
  });

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const i = await loadImage(file);
      const s = VIEW / Math.min(i.naturalWidth, i.naturalHeight);
      setImg(i);
      setZoom(1);
      setPos({ x: (VIEW - i.naturalWidth * s) / 2, y: (VIEW - i.naturalHeight * s) / 2 });
      setMode("photo");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t open that image.");
    }
  };

  const onZoom = (z: number) => {
    // Zoom around the centre of the viewport.
    const c = VIEW / 2;
    const k = z / zoom;
    setZoom(z);
    setPos((p) => {
      const nw = (img?.naturalWidth ?? 0) * base * z;
      const nh = (img?.naturalHeight ?? 0) * base * z;
      const x = c - (c - p.x) * k;
      const y = c - (c - p.y) * k;
      return { x: Math.min(0, Math.max(VIEW - nw, x)), y: Math.min(0, Math.max(VIEW - nh, y)) };
    });
  };

  const save = () => {
    setError(null);
    if (mode === "initials") {
      onSave({ photo: null, photoThumb: null, avatarTint: tint });
      return;
    }
    if (!img) {
      // Keeping the current photo, maybe with a new fallback tint.
      onSave({ ...current, avatarTint: tint });
      return;
    }
    setBusy(true);
    try {
      const crop: Crop = { sx: -pos.x / scale, sy: -pos.y / scale, size: VIEW / scale };
      const { photo, thumb } = renderAvatar(img, crop);
      onSave({ photo, photoThumb: thumb, avatarTint: tint });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t process that photo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Profile photo" description="A square photo, or your initials on a tint.">
      <div role="tablist" aria-label="Avatar type" className="mb-5 inline-flex rounded-lg border border-line p-0.5">
        {(["photo", "initials"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`h-7 cursor-pointer rounded-md px-3 text-[12.5px] transition-colors duration-200 ${
              mode === m ? "bg-accent-bg text-accent" : "text-muted hover:text-fg"
            }`}
          >
            {m === "photo" ? "Photo" : "Initials"}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {mode === "photo" ? (
          <motion.div
            key="photo"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
          >
            <div className="flex flex-col items-center">
              {img ? (
                <div
                  className="relative cursor-grab touch-none select-none overflow-hidden rounded-lg border border-line bg-hover active:cursor-grabbing"
                  style={{ width: VIEW, height: VIEW }}
                  onPointerDown={(e) => {
                    (e.target as HTMLElement).setPointerCapture(e.pointerId);
                    drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (!d) return;
                    setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }));
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onPointerCancel={() => (drag.current = null)}
                  onWheel={(e) => onZoom(Math.min(3, Math.max(1, zoom - e.deltaY * 0.002)))}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img loading="lazy" decoding="async"
                    src={img.src}
                    alt="Crop preview"
                    draggable={false}
                    className="pointer-events-none absolute left-0 top-0 max-w-none"
                    style={{ width: w, height: h, transform: `translate(${pos.x}px, ${pos.y}px)` }}
                  />
                  {/* circular guide */}
                  <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-white/70 [box-shadow:0_0_0_999px_rgba(0,0,0,0.28)]" />
                </div>
              ) : (
                <button
                  className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line text-muted transition-colors duration-200 hover:bg-hover"
                  style={{ width: VIEW, height: VIEW }}
                  onClick={() => fileRef.current?.click()}
                >
                  {current.photo ? (
                    <Avatar name={name} photo={current.photo} size={120} />
                  ) : (
                    <span className="text-[28px] leading-none text-faint">+</span>
                  )}
                  <span className="text-[13px]">{current.photo ? "Choose a new photo" : "Upload a photo"}</span>
                </button>
              )}

              {img && (
                <label className="mt-4 flex w-full max-w-[240px] items-center gap-3">
                  <span className="label">Zoom</span>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.01}
                    value={zoom}
                    onChange={(e) => onZoom(Number(e.target.value))}
                    className="flex-1 accent-[var(--accent-fg)]"
                  />
                </label>
              )}
              <p className="meta mt-3 text-center">
                {img ? "Drag to position. Saved as a small 256 × 256 image." : "JPG, PNG or WebP."}
              </p>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {img && (
                <button className="btn btn-ghost btn-sm mt-1 text-muted" onClick={() => fileRef.current?.click()}>
                  Choose another
                </button>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="initials"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col items-center"
          >
            <Avatar name={name} tint={tint} size={120} />
            <div role="radiogroup" aria-label="Tint" className="mt-6 flex gap-2.5">
              {Array.from({ length: TINT_COUNT }, (_, i) => (
                <button
                  key={i}
                  role="radio"
                  aria-checked={tint === i}
                  aria-label={`Tint ${i + 1}`}
                  onClick={() => setTint(i)}
                  className={`tint-${i} h-8 w-8 cursor-pointer rounded-full border transition-[box-shadow,border-color] duration-200 ${
                    tint === i ? "border-current ring-1 ring-current ring-offset-2 ring-offset-surface" : "border-transparent"
                  }`}
                />
              ))}
            </div>
            {current.photo && <p className="meta mt-4">Saving removes your current photo.</p>}
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <p role="alert" className="meta mt-4 text-danger">
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy || (mode === "photo" && !img && !current.photo)}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </Modal>
  );
}
