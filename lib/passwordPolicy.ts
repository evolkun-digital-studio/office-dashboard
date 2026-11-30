/*
 * The password policy for people changing their OWN password.
 * Plain module (no "use client" / "server-only"): the profile form checks it as you type,
 * and the changeMyPassword server action re-checks it as the source of truth.
 */

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;
/** Self-service password changes allowed per person per hour (checked server-side). */
export const PASSWORD_CHANGES_PER_HOUR = 5;

/** null when the password is acceptable, else a short reason. */
export function newPasswordProblem(pw: string, loginId?: string | null): string | null {
  if (typeof pw !== "string" || pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (pw.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Use at least one letter and one number.";
  if (loginId && pw.trim().toLowerCase() === loginId.trim().toLowerCase()) return "Don’t use your login ID as your password.";
  return null;
}
