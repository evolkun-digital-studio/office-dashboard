export const LOGIN_DOMAIN = "office.local";
export const SESSION_COOKIE = "__session";
/** Session cookie lifetime: 5 days (Firebase allows 5 min – 14 days). */
export const SESSION_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;
export const HEARTBEAT_MS = 60_000;
/** A user counts as online if their last heartbeat is newer than this. */
export const ONLINE_WINDOW_MS = 150_000;

export const DEFAULT_JOB_ROLES = [
  "Full Stack Developer",
  "Frontend Developer",
  "Backend Developer",
  "SEO Specialist",
  "Graphic Designer",
  "Video Editor",
  "Content Writer",
  "Social Media Manager",
  "UI/UX Designer",
];

export const LOGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function loginIdToEmail(loginId: string): string {
  const id = loginId.trim().toLowerCase();
  return id.includes("@") ? id : `${id}@${LOGIN_DOMAIN}`;
}
