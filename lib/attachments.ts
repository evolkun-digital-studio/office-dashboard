"use client";

import { signedAttachmentUrl, signedDownloadUrl, startFileUpload } from "@/lib/files-client";
import { DOC_TYPES, MAX_FILES, MAX_IMAGE_BYTES, MAX_DOC_BYTES, safeStorageFileName } from "@/lib/files";
import type { Attachment } from "@/types";

export { DOC_TYPES, MAX_FILES, MAX_IMAGE_BYTES, MAX_DOC_BYTES } from "@/lib/files";
export { startFileUpload as startUpload };
export type { FileUpload } from "@/lib/files-client";
export const IMAGE_MAX_EDGE = 1600;

/** Inline previews need no extra storage object or cleanup, and never sign the full image. */
export function imagePreviewSource(a: { path?: string; local?: string; thumbnail?: string }) {
  const local = a.local ?? a.thumbnail;
  return { path: local ? undefined : a.path, local };
}

export const DOC_ACCEPT = Object.keys(DOC_TYPES).map((e) => `.${e}`).join(",");
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

export const ext = (name: string) => (name.split(".").pop() ?? "").toLowerCase();

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export type StagedKind = "image" | "file";

export interface Staged {
  key: string;
  file: File;
  kind: StagedKind;
  /** Object URL for image thumbnails in the preview screen. */
  preview?: string;
}

/** Sorts files into images/documents and rejects what we can't send. */
export function stageFiles(files: File[], already: number): { staged: Staged[]; errors: string[] } {
  const staged: Staged[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (already + staged.length >= MAX_FILES) {
      errors.push(`Up to ${MAX_FILES} files per message.`);
      break;
    }
    const isImage = /^image\/(jpeg|png|webp|gif)$/.test(file.type);
    if (isImage) {
      if (file.size > MAX_DOC_BYTES || (file.type === "image/gif" && file.size > MAX_IMAGE_BYTES)) errors.push(`${file.name}: photos must fit within 10 MB after compression (source up to 25 MB).`);
      else staged.push({ key: crypto.randomUUID(), file, kind: "image", preview: URL.createObjectURL(file) });
      continue;
    }
    if (file.type.startsWith("image/")) {
      errors.push(`${file.name}: this image format isn’t supported. Use JPG, PNG, WebP or GIF.`);
      continue;
    }
    if (!DOC_TYPES[ext(file.name)]) {
      errors.push(`${file.name}: only PDF, Word, Excel, PowerPoint, TXT, CSV and ZIP files.`);
      continue;
    }
    if (file.size > MAX_DOC_BYTES) errors.push(`${file.name}: documents can be up to 25 MB.`);
    else staged.push({ key: crypto.randomUUID(), file, kind: "file" });
  }
  return { staged, errors: [...new Set(errors)] };
}

/* ---------------- images ---------------- */

async function decode(file: Blob): Promise<{ source: CanvasImageSource; w: number; h: number; close: () => void }> {
  if ("createImageBitmap" in window) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {}
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { source: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

function toBlob(canvas: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((r) => canvas.toBlob(r, type, q));
}

export interface PreparedImage {
  blob: Blob;
  mime: string;
  width: number;
  height: number;
  blur: string;
  thumbnail: string;
}

/** Bound each preview to 10KB of document text (at most 100KB for ten images). */
function thumbnailOf(source: CanvasImageSource, w: number, h: number) {
  for (const edge of [240, 160, 96, 64, 32, 16]) {
    const scale = Math.min(1, edge / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn’t prepare this photo’s preview.");
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    let preview = canvas.toDataURL("image/webp", 0.62);
    if (!preview.startsWith("data:image/webp;base64,")) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      preview = canvas.toDataURL("image/jpeg", 0.62);
    }
    if (preview.length <= 10000 && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(preview)) return preview;
  }
  throw new Error("Couldn’t compress this photo’s preview. Try another photo.");
}

/**
 * Resizes to ≤ 1600 px on the long edge and re-encodes as WebP (JPEG where WebP encoding
 * isn't available) at ~0.8. Re-encoding through a canvas strips EXIF (location etc.).
 * Animated GIFs are kept as they are. Also makes a ~24 px blurred placeholder.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const { source, w, h, close } = await decode(file);
  try {
    const thumbnail = thumbnailOf(source, w, h);
    const blur = (() => {
      const s = 24 / Math.max(w, h);
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      const ctx = c.getContext("2d")!;
      ctx.drawImage(source, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.5);
    })();

    if (file.type === "image/gif") return { blob: file, mime: "image/gif", width: w, height: h, blur, thumbnail };

    const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, cw, ch);
    let blob = await toBlob(canvas, "image/webp", 0.8);
    let mime = "image/webp";
    if (!blob || blob.type !== "image/webp") {
      // JPEG has no alpha: paint white under transparent PNGs.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cw, ch);
      blob = await toBlob(canvas, "image/jpeg", 0.8);
      mime = "image/jpeg";
    }
    if (!blob) throw new Error("Couldn’t process this photo.");
    return { blob, mime, width: cw, height: ch, blur, thumbnail };
  } finally {
    close();
  }
}

/** Page count for PDFs when it's cheap (uncompressed page tree). Undefined otherwise. */
export async function pdfPageCount(file: File): Promise<number | undefined> {
  if (ext(file.name) !== "pdf" || file.size > MAX_DOC_BYTES) return undefined;
  try {
    const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
    let max = 0;
    for (const m of text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/g)) max = Math.max(max, Number(m[1]));
    if (!max) max = (text.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
    return max > 0 && max < 100_000 ? max : undefined;
  } catch {
    return undefined;
  }
}

/* ---------------- upload ---------------- */

export function safeFileName(name: string, index: number) {
  return `${index}-${safeStorageFileName(name)}`;
}

/* ---------------- reading ---------------- */

/** Ten-minute URLs, cached in memory with an expiry margin. Never persisted to Firestore. */
export const attachmentUrl = signedAttachmentUrl;

/** Supabase supplies Content-Disposition with the original filename. */
export async function downloadAttachment(a: Pick<Attachment, "path" | "name">) {
  const link = document.createElement("a");
  link.href = await signedDownloadUrl(a.path, a.name);
  link.download = a.name;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function openAttachment(a: Pick<Attachment, "path">) {
  // Open the tab synchronously (popup blockers), then point it at the file.
  const w = window.open("", "_blank");
  try {
    const url = await attachmentUrl(a.path);
    if (w) {
      w.opener = null;
      w.location.href = url;
    } else window.open(url, "_blank", "noopener,noreferrer");
  } catch (e) {
    w?.close();
    throw e;
  }
}

/** Sidebar preview: "📷 Photo", "📷 3 photos", "📄 report.pdf", "📎 4 files" (+ caption). */
export function attachmentPreview(atts: Pick<Attachment, "kind" | "name">[], caption: string) {
  const images = atts.filter((a) => a.kind === "image").length;
  const files = atts.length - images;
  const icon = files === 0 ? "📷" : images === 0 ? "📄" : "📎";
  if (caption.trim()) return `${icon} ${caption.trim()}`;
  if (files === 0) return images === 1 ? "📷 Photo" : `📷 ${images} photos`;
  if (images === 0) return files === 1 ? `📄 ${atts[0].name}` : `📄 ${files} documents`;
  return `📎 ${atts.length} files`;
}
