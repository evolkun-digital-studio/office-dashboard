"use client";

import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import type { ProfileFields, Role } from "@/types";

/** Keep in sync with firestore.rules (validProfile). */
export const LIMITS = {
  bio: 300,
  headline: 80,
  pronouns: 30,
  location: 60,
  phone: 30,
  skills: 10,
  skill: 24,
  links: 3,
  link: 200,
  /** Rules cap the photo data URL at 60 KB; we aim well below it. */
  photoChars: 48_000,
  thumbChars: 12_000,
} as const;

export const PHOTO_SIZE = 256;
export const THUMB_SIZE = 64;

/** Which profile fields each role may edit on their own doc (mirrors the rules). */
export const EDITABLE: Record<Role, (keyof ProfileFields)[]> = {
  admin: ["photo", "photoThumb", "avatarTint", "bio", "headline", "pronouns", "location", "phone", "skills", "links"],
  employee: ["photo", "photoThumb", "avatarTint", "bio", "headline", "pronouns", "location", "phone", "skills", "links"],
  client: ["photo", "photoThumb", "avatarTint", "bio", "headline", "links"],
};

export function cleanLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^[a-z]+:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
    const s = u.toString();
    return s.length <= LIMITS.link ? s : null;
  } catch {
    return null;
  }
}

export function cleanSkill(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, LIMITS.skill);
}

const PHONE = /^[0-9+()\-.\s]{0,30}$/;

export interface ProfileDraft {
  bio: string;
  headline: string;
  pronouns: string;
  location: string;
  phone: string;
  skills: string[];
  links: string[];
}

/** Validates a draft and returns the patch to write, or an error message. */
export function draftToPatch(d: ProfileDraft, role: Role): { patch?: Partial<ProfileFields>; error?: string } {
  const one = (s: string) => s.trim().replace(/[ \t]+/g, " ");
  const bio = d.bio.trim();
  if (bio.length > LIMITS.bio) return { error: `Bio: up to ${LIMITS.bio} characters.` };
  const headline = one(d.headline);
  if (headline.length > LIMITS.headline) return { error: `Headline: up to ${LIMITS.headline} characters.` };

  const links: string[] = [];
  for (const raw of d.links) {
    if (!raw.trim()) continue;
    const l = cleanLink(raw);
    if (!l) return { error: `“${raw.trim()}” isn’t a valid https:// link.` };
    links.push(l);
  }
  if (links.length > (role === "client" ? 1 : LIMITS.links)) return { error: "Too many links." };

  if (role === "client") return { patch: { bio, headline, links } };

  const pronouns = one(d.pronouns);
  const location = one(d.location);
  const phone = one(d.phone);
  if (pronouns.length > LIMITS.pronouns) return { error: `Pronouns: up to ${LIMITS.pronouns} characters.` };
  if (location.length > LIMITS.location) return { error: `Location: up to ${LIMITS.location} characters.` };
  if (!PHONE.test(phone)) return { error: "Phone: digits, spaces and + ( ) - only." };
  const skills = [...new Set(d.skills.map(cleanSkill).filter(Boolean))].slice(0, LIMITS.skills);
  return { patch: { bio, headline, pronouns, location, phone, skills, links } };
}

export async function saveProfile(uid: string, patch: Partial<ProfileFields>) {
  await updateDoc(doc(db(), "users", uid), patch);
}

/* ---------------- image processing (no Storage needed) ---------------- */

export function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("Choose an image file."));
    if (file.size > 15 * 1024 * 1024) return reject(new Error("That image is over 15 MB."));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image format isn’t supported by your browser. Try a JPG or PNG."));
    };
    img.src = url;
  });
}

/** Encodes as WebP (JPEG where the browser can't encode WebP), stepping quality down to fit. */
function encode(canvas: HTMLCanvasElement, maxChars: number): string {
  for (const q of [0.86, 0.78, 0.7, 0.6, 0.5, 0.4]) {
    let url = canvas.toDataURL("image/webp", q);
    if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= maxChars) return url;
  }
  throw new Error("Couldn’t make this photo small enough. Try another one.");
}

export interface Crop {
  /** Source square in image pixels. */
  sx: number;
  sy: number;
  size: number;
}

/** Crops to a square and resizes to 256×256 (+ a 64×64 thumbnail for chat rooms). */
export function renderAvatar(img: HTMLImageElement, crop: Crop): { photo: string; thumb: string } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PHOTO_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can’t process images.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  ctx.drawImage(img, crop.sx, crop.sy, crop.size, crop.size, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  const photo = encode(canvas, LIMITS.photoChars);

  const small = document.createElement("canvas");
  small.width = small.height = THUMB_SIZE;
  const sctx = small.getContext("2d")!;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(canvas, 0, 0, THUMB_SIZE, THUMB_SIZE);
  const thumb = encode(small, LIMITS.thumbChars);
  return { photo, thumb };
}
