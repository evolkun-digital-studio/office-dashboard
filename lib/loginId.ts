/*
 * Automatic login IDs for new team members: "firstname.evolkun".
 * Plain module (no "use client" / "server-only"): the New team member form uses it for the
 * live preview, and createEmployee re-runs it on the server as the source of truth.
 */

import { LOGIN_ID_PATTERN } from "./constants";

export const LOGIN_ID_SUFFIX = ".evolkun";
/** LOGIN_ID_PATTERN allows 32 characters in all; ".evolkun" takes 8. */
export const MAX_NAME_PART = 32 - LOGIN_ID_SUFFIX.length;
/** A cleaned first name shorter than this falls back to "member1234". */
export const MIN_NAME_PART = 2;
/** firstname2 … firstname{MAX_NUMBER} before giving up on the name. */
export const MAX_NUMBER = 99;

/** Letters that NFKD doesn't split into "plain letter + accent". */
const SPECIAL: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ð: "d", ł: "l", þ: "th", ı: "i", ŋ: "n" };

/** Lowercase, accents → plain ASCII (é → e), then only a–z and 0–9. */
export function cleanNamePart(s: string): string {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[ßæœøđðłþıŋ]/g, (c) => SPECIAL[c] ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** First and last word of a full name, cleaned. */
export function nameParts(fullName: string): { first: string; last: string } {
  const words = String(fullName ?? "")
    .trim()
    .split(/\s+/)
    .map(cleanNamePart)
    .filter(Boolean);
  return { first: words[0] ?? "", last: words.length > 1 ? words[words.length - 1] : "" };
}

const withSuffix = (part: string) => `${part.slice(0, MAX_NAME_PART)}${LOGIN_ID_SUFFIX}`;

/** "rahul2.evolkun": trims the name so the number always fits. */
const numbered = (first: string, n: number) => withSuffix(first.slice(0, MAX_NAME_PART - String(n).length) + n);

/**
 * Candidates in order of preference, e.g. "Rahul Koli":
 *   rahul.evolkun, rahulk.evolkun, rahulkoli.evolkun, rahul2.evolkun, rahul3.evolkun, …
 * Empty when the first name is too short after cleaning (e.g. non-Latin names): use memberLoginId().
 */
export function loginIdCandidates(fullName: string, maxNumber = MAX_NUMBER): string[] {
  const { first, last } = nameParts(fullName);
  if (first.length < MIN_NAME_PART) return [];
  const out = [withSuffix(first)];
  if (last) {
    out.push(withSuffix(first + last[0]));
    out.push(withSuffix(first + last));
  }
  for (let n = 2; n <= maxNumber; n++) out.push(numbered(first, n));
  return [...new Set(out)].filter((id) => LOGIN_ID_PATTERN.test(id));
}

/** Fallback when the name gives us nothing usable: "member4821.evolkun". */
export function memberLoginId(random: () => number = Math.random): string {
  const digits = String(Math.floor(random() * 10_000)).padStart(4, "0");
  return `member${digits}${LOGIN_ID_SUFFIX}`;
}

/** An admin-typed override: must end with ".evolkun" and match LOGIN_ID_PATTERN. */
export function evolkunIdProblem(loginId: string): string | null {
  const id = String(loginId ?? "").trim().toLowerCase();
  if (!id.endsWith(LOGIN_ID_SUFFIX)) return `The login ID must end with “${LOGIN_ID_SUFFIX}”.`;
  const part = id.slice(0, -LOGIN_ID_SUFFIX.length);
  if (!part) return "Type a name before “.evolkun”.";
  if (!LOGIN_ID_PATTERN.test(id)) {
    return `Use up to ${MAX_NAME_PART} lowercase letters, numbers, dot, dash or underscore, starting with a letter or number.`;
  }
  return null;
}

export interface LoginIdPick {
  loginId: string;
  /** What we'd use if nothing were taken (the first candidate, or the fallback). */
  preferred: string;
  /** No usable first name: "member1234.evolkun". The admin may want to edit it. */
  fallback: boolean;
}

/**
 * The first free candidate. `isTaken` decides (server: Firebase Auth + Firestore users,
 * including removed members). Falls back to memberXXXX when the name is unusable or every
 * candidate is taken.
 */
export async function pickLoginId(
  fullName: string,
  isTaken: (id: string) => boolean | Promise<boolean>,
  opts: { random?: () => number; maxNumber?: number; maxFallbackTries?: number } = {},
): Promise<LoginIdPick> {
  const candidates = loginIdCandidates(fullName, opts.maxNumber);
  for (const id of candidates) {
    if (!(await isTaken(id))) return { loginId: id, preferred: candidates[0], fallback: false };
  }
  const tries = opts.maxFallbackTries ?? 20;
  for (let i = 0; i < tries; i++) {
    const id = memberLoginId(opts.random);
    if (!(await isTaken(id))) return { loginId: id, preferred: candidates[0] ?? id, fallback: candidates.length === 0 };
  }
  throw new Error("Couldn’t find a free login ID. Edit it by hand.");
}
