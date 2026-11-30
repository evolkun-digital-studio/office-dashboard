/*
 * Content calendar: shared types, constants, validation, recurrence and export helpers.
 * Pure module (no Firebase imports at runtime) so it runs in the browser, in server actions
 * and in unit tests.
 */
import type { Timestamp } from "firebase/firestore";
import type { Attachment, Role } from "@/types";

/* ---------------- teams ---------------- */

export const CALENDAR_TEAMS = ["creative", "development"] as const;
export type CalendarTeam = (typeof CALENDAR_TEAMS)[number];
export type TeamTag = CalendarTeam | "other";
export const TEAM_LABEL: Record<TeamTag, string> = { creative: "Creative", development: "Development", other: "Other" };

/** Default team for the built-in job roles (used when a jobRoles doc has no `team` yet). */
export const DEFAULT_ROLE_TEAMS: Record<string, TeamTag> = {
  "Full Stack Developer": "development",
  "Frontend Developer": "development",
  "Backend Developer": "development",
  "SEO Specialist": "creative",
  "Graphic Designer": "creative",
  "Video Editor": "creative",
  "Content Writer": "creative",
  "Social Media Manager": "creative",
  "UI/UX Designer": "creative",
};

export function teamOfJobRole(jobRole: string | undefined, roles: { name: string; team?: TeamTag }[]): TeamTag {
  if (!jobRole) return "other";
  const hit = roles.find((r) => r.name.toLowerCase() === jobRole.toLowerCase());
  return hit?.team ?? DEFAULT_ROLE_TEAMS[jobRole] ?? "other";
}

/** users/{uid}.teams (admin-set) wins; otherwise the team of the person's job role. */
export function effectiveTeams(user: { teams?: string[]; jobRole?: string } | null | undefined, roles: { name: string; team?: TeamTag }[]): CalendarTeam[] {
  const explicit = (user?.teams ?? []).filter((t): t is CalendarTeam => (CALENDAR_TEAMS as readonly string[]).includes(t));
  if (explicit.length) return [...new Set(explicit)];
  const t = teamOfJobRole(user?.jobRole, roles);
  return t === "other" ? [] : [t];
}

/* ---------------- types ---------------- */

export type CalendarIcon =
  | "post" | "carousel" | "reel" | "story" | "video" | "article" | "mail" | "megaphone" | "case" | "package" | "camera"
  | "rocket" | "upload" | "sparkle" | "globe" | "play" | "review" | "snow" | "bug-check" | "wrench" | "bug";

export interface TypeDef { id: string; team: CalendarTeam; label: string; icon: CalendarIcon; color: string }

export const CALENDAR_TYPES: TypeDef[] = [
  { id: "social_post", team: "creative", label: "Social post", icon: "post", color: "#3d86c6" },
  { id: "carousel", team: "creative", label: "Carousel", icon: "carousel", color: "#6a7bd1" },
  { id: "reel", team: "creative", label: "Reel / Short", icon: "reel", color: "#c0608f" },
  { id: "story", team: "creative", label: "Story", icon: "story", color: "#cf7d4b" },
  { id: "youtube", team: "creative", label: "YouTube video", icon: "video", color: "#c45652" },
  { id: "blog", team: "creative", label: "Blog / SEO article", icon: "article", color: "#3e9878" },
  { id: "newsletter", team: "creative", label: "Newsletter", icon: "mail", color: "#8a70c6" },
  { id: "ad_campaign", team: "creative", label: "Ad campaign", icon: "megaphone", color: "#c2962f" },
  { id: "case_study", team: "creative", label: "Case study", icon: "case", color: "#4a8ea2" },
  { id: "client_deliverable", team: "creative", label: "Client deliverable", icon: "package", color: "#2f8fbd" },
  { id: "shoot_day", team: "creative", label: "Shoot day", icon: "camera", color: "#a2734d" },
  { id: "release", team: "development", label: "Release", icon: "rocket", color: "#2f8c5b" },
  { id: "deployment", team: "development", label: "Deployment", icon: "upload", color: "#3b7ad0" },
  { id: "feature_launch", team: "development", label: "Feature launch", icon: "sparkle", color: "#7a5dc4" },
  { id: "go_live", team: "development", label: "Website go-live", icon: "globe", color: "#1f9c89" },
  { id: "sprint_start", team: "development", label: "Sprint start", icon: "play", color: "#5d7ea2" },
  { id: "sprint_review", team: "development", label: "Sprint review", icon: "review", color: "#8b6db3" },
  { id: "code_freeze", team: "development", label: "Code freeze", icon: "snow", color: "#4b89b6" },
  { id: "qa", team: "development", label: "QA / Testing", icon: "bug-check", color: "#bd8a2c" },
  { id: "maintenance", team: "development", label: "Maintenance window", icon: "wrench", color: "#788593" },
  { id: "bugfix_day", team: "development", label: "Bug-fix day", icon: "bug", color: "#c25e5e" },
];
export const TYPE_BY_ID = new Map(CALENDAR_TYPES.map((t) => [t.id, t]));
export const typeDef = (id: string): TypeDef => TYPE_BY_ID.get(id) ?? { id, team: "creative", label: id, icon: "post", color: "#7b8794" };

/* ---------------- statuses ---------------- */

export interface StatusDef { id: string; label: string; tone: "idle" | "work" | "review" | "done" | "warn" | "stop" }

export const CREATIVE_STATUSES: StatusDef[] = [
  { id: "idea", label: "Idea", tone: "idle" },
  { id: "brief", label: "Brief", tone: "idle" },
  { id: "in_production", label: "In production", tone: "work" },
  { id: "internal_review", label: "Internal review", tone: "review" },
  { id: "client_approval", label: "Client approval", tone: "review" },
  { id: "scheduled", label: "Scheduled", tone: "work" },
  { id: "published", label: "Published", tone: "done" },
  { id: "on_hold", label: "On hold", tone: "warn" },
  { id: "cancelled", label: "Cancelled", tone: "stop" },
];
export const DEV_STATUSES: StatusDef[] = [
  { id: "planned", label: "Planned", tone: "idle" },
  { id: "in_progress", label: "In progress", tone: "work" },
  { id: "code_review", label: "Code review", tone: "review" },
  { id: "qa", label: "QA", tone: "review" },
  { id: "ready", label: "Ready", tone: "work" },
  { id: "deployed", label: "Deployed", tone: "done" },
  { id: "released", label: "Released", tone: "done" },
  { id: "blocked", label: "Blocked", tone: "warn" },
  { id: "rolled_back", label: "Rolled back", tone: "stop" },
  { id: "cancelled", label: "Cancelled", tone: "stop" },
];
export const statusesFor = (team: CalendarTeam) => (team === "creative" ? CREATIVE_STATUSES : DEV_STATUSES);
export const statusDef = (team: CalendarTeam, id: string): StatusDef =>
  statusesFor(team).find((s) => s.id === id) ?? { id, label: id.replaceAll("_", " "), tone: "idle" };
export const defaultStatus = (team: CalendarTeam) => (team === "creative" ? "idea" : "planned");
/** Finished (or abandoned): never "overdue". */
export const CLOSED_STATUSES = ["published", "deployed", "released", "cancelled"];
/** Statuses where someone is waiting for a reviewer. */
export const REVIEW_STATUSES = ["internal_review", "code_review", "qa"];

/* ---------------- creative / dev fields ---------------- */

export const PLATFORMS = [
  { id: "instagram", label: "Instagram", limit: 2200 },
  { id: "facebook", label: "Facebook", limit: 63206 },
  { id: "linkedin", label: "LinkedIn", limit: 3000 },
  { id: "x", label: "X", limit: 280 },
  { id: "youtube", label: "YouTube", limit: 5000 },
  { id: "blog", label: "Blog", limit: 0 },
  { id: "newsletter", label: "Newsletter", limit: 0 },
  { id: "website", label: "Website", limit: 0 },
  { id: "google_business", label: "Google Business", limit: 1500 },
  { id: "other", label: "Other", limit: 0 },
] as const;
export type Platform = (typeof PLATFORMS)[number]["id"];
export const platformLabel = (id: string) => PLATFORMS.find((p) => p.id === id)?.label ?? id;

export const FORMATS = [
  { id: "post", label: "Post", frame: "square" },
  { id: "carousel", label: "Carousel", frame: "square" },
  { id: "reel", label: "Reel", frame: "vertical" },
  { id: "story", label: "Story", frame: "vertical" },
  { id: "video", label: "Video", frame: "wide" },
  { id: "blog", label: "Blog", frame: "article" },
  { id: "newsletter", label: "Newsletter", frame: "article" },
  { id: "ad", label: "Ad", frame: "square" },
  { id: "case_study", label: "Case study", frame: "article" },
] as const;
export type Format = (typeof FORMATS)[number]["id"];
export type PreviewFrame = "square" | "vertical" | "wide" | "article";
export function previewFrame(format: string | undefined, type: string): PreviewFrame {
  const f = FORMATS.find((x) => x.id === format);
  if (f) return f.frame;
  if (type === "reel" || type === "story") return "vertical";
  if (type === "youtube") return "wide";
  if (type === "blog" || type === "newsletter" || type === "case_study") return "article";
  return "square";
}

export const ASSIGNEE_ROLES = ["writer", "designer", "editor", "developer", "reviewer", "other"] as const;
export type AssigneeRole = (typeof ASSIGNEE_ROLES)[number];
export const PRIORITIES = ["low", "medium", "high"] as const;
export type CalPriority = (typeof PRIORITIES)[number];
export type ApprovalStatus = "none" | "pending" | "approved" | "changes_requested";

export interface Assignee { uid: string; role: AssigneeRole }
export interface ChecklistItem { id: string; text: string; done: boolean }
export interface CalLink { label: string; url: string }
export interface Recurrence { freq: "weekly" | "monthly"; interval: number; byWeekday?: number[]; until?: string }
export interface Approval {
  required: boolean;
  status: ApprovalStatus;
  byId?: string;
  byName?: string;
  at?: Timestamp | null;
  note?: string;
}

/** The fields people edit. Everything else on the doc is maintained by the server. */
export interface CalendarDraft {
  team: CalendarTeam;
  type: string;
  title: string;
  description: string;
  projectId: string;
  clientId: string;
  color: string;
  date: string;
  time: string;
  endDate: string;
  endTime: string;
  allDay: boolean;
  dueDate: string;
  ownerId: string;
  assignees: Assignee[];
  status: string;
  priority: CalPriority;
  approvalRequired: boolean;
  clientVisible: boolean;
  platforms: Platform[];
  format: Format | "";
  caption: string;
  hashtags: string[];
  targetKeyword: string;
  cta: string;
  publishedUrl: string;
  environment: "staging" | "production" | "";
  version: string;
  repoUrl: string;
  prUrl: string;
  deployUrl: string;
  releaseNotes: string;
  checklist: ChecklistItem[];
  links: CalLink[];
  /** Paths of existing attachments to keep (new files are added with attachCalendarFiles). */
  attachments: Attachment[];
  recurrence: Recurrence | null;
}

export interface CalendarItem extends CalendarDraft {
  id: string;
  timezone: string;
  assigneeIds: string[];
  clientName?: string;
  projectName?: string;
  approval: Approval;
  /** Recurring series: occurrence dates that were deleted or detached. */
  exdates?: string[];
  /** A detached occurrence points at its series. */
  seriesId?: string;
  /** Set when the doc carries a recurrence (lets queries fetch every series). */
  recurring: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/** clientCalendar/{id}: what a client may see. Written by the server only. */
export interface ClientCalendarItem {
  id: string;
  clientId: string;
  clientVisible: boolean;
  team: CalendarTeam;
  type: string;
  title: string;
  date: string;
  time: string;
  endDate: string;
  allDay: boolean;
  status: string;
  platforms: Platform[];
  format: string;
  caption: string;
  hashtags: string[];
  attachments: Attachment[];
  approval: Approval;
  /** First names only. */
  team_names: string[];
  projectName?: string;
  recurrence: Recurrence | null;
  exdates?: string[];
  updatedAt: Timestamp | null;
}

export interface CalendarComment {
  id: string;
  byId: string;
  byName: string;
  text: string;
  at: Timestamp | null;
  kind: "comment" | "system" | "approval";
  mentions?: string[];
  clientVisible: boolean;
}

export interface CalendarNotification {
  id: string;
  uid: string;
  kind: "calendar";
  event: "assigned" | "approval_requested" | "approved" | "changes_requested" | "mention" | "comment" | "due_soon" | "publish_today" | "overdue";
  title: string;
  body: string;
  href: string;
  itemId: string;
  byId?: string;
  byName?: string;
  at: Timestamp | null;
}

export interface Holiday { date: string; name: string }
export interface CalendarSettings { holidays: Holiday[]; showPublicHolidays: boolean }
export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = { holidays: [], showPublicHolidays: true };

/** Fixed-date national holidays (India). Movable festivals vary each year: add them as office holidays. */
export function publicHolidays(year: number): Holiday[] {
  return [
    { date: `${year}-01-26`, name: "Republic Day" },
    { date: `${year}-08-15`, name: "Independence Day" },
    { date: `${year}-10-02`, name: "Gandhi Jayanti" },
    { date: `${year}-12-25`, name: "Christmas" },
  ];
}

export const TIMEZONE = "Asia/Kolkata";
export const MAX_SPAN_DAYS = 62;

export function emptyDraft(team: CalendarTeam, ownerId: string, date: string): CalendarDraft {
  return {
    team, type: team === "creative" ? "social_post" : "release", title: "", description: "", projectId: "", clientId: "", color: "",
    date, time: "", endDate: "", endTime: "", allDay: true, dueDate: "", ownerId, assignees: [], status: defaultStatus(team), priority: "medium",
    approvalRequired: false, clientVisible: false, platforms: [], format: "", caption: "", hashtags: [], targetKeyword: "", cta: "", publishedUrl: "",
    environment: "", version: "", repoUrl: "", prUrl: "", deployUrl: "", releaseNotes: "", checklist: [], links: [], attachments: [], recurrence: null,
  };
}

export function draftOf(i: CalendarItem): CalendarDraft {
  const d = emptyDraft(i.team, i.ownerId, i.date);
  const out = { ...d } as Record<string, unknown>;
  for (const k of Object.keys(d)) {
    const v = (i as unknown as Record<string, unknown>)[k];
    if (v !== undefined && v !== null) out[k] = v;
  }
  out.recurrence = i.recurrence ?? null;
  out.approvalRequired = i.approval?.required ?? i.approvalRequired ?? false;
  return structuredClone(out) as unknown as CalendarDraft;
}

/* ---------------- validation (server) ---------------- */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

function text(v: unknown, max: number, label: string, required = false) {
  if (v === undefined || v === null) v = "";
  if (typeof v !== "string") throw new Error(`${label}: invalid text.`);
  const s = v.trim();
  if (s.length > max) throw new Error(`${label}: up to ${max} characters.`);
  if (required && !s) throw new Error(`${label} is required.`);
  return s;
}
function optDate(v: unknown, label: string) {
  if (v === "" || v === undefined || v === null) return "";
  if (!isDate(v)) throw new Error(`${label}: invalid date.`);
  return v;
}
function optTime(v: unknown, label: string) {
  if (v === "" || v === undefined || v === null) return "";
  if (typeof v !== "string" || !TIME_RE.test(v)) throw new Error(`${label}: invalid time.`);
  return v;
}
function optUrl(v: unknown, label: string) {
  const s = text(v, 1000, label);
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) throw new Error(`${label}: links must start with http:// or https://`);
  try { new URL(s); } catch { throw new Error(`${label}: invalid link.`); }
  return s;
}

/** Checks shape and limits. Permissions are checked by the server action. */
export function validateCalendarDraft(input: CalendarDraft): CalendarDraft {
  if (!input || typeof input !== "object") throw new Error("Invalid item.");
  if (!(CALENDAR_TEAMS as readonly string[]).includes(input.team)) throw new Error("Choose a team.");
  const t = TYPE_BY_ID.get(input.type);
  if (!t || t.team !== input.team) throw new Error("Choose a type for this team.");
  if (!statusesFor(input.team).some((s) => s.id === input.status)) throw new Error("Invalid status.");
  if (!(PRIORITIES as readonly string[]).includes(input.priority)) throw new Error("Invalid priority.");
  if (typeof input.allDay !== "boolean" || typeof input.clientVisible !== "boolean" || typeof input.approvalRequired !== "boolean") throw new Error("Invalid options.");
  if (!isDate(input.date)) throw new Error("Choose a date.");
  const time = input.allDay ? "" : optTime(input.time, "Time");
  if (!input.allDay && !time) throw new Error("Choose a time, or mark the item as all-day.");
  const endDate = optDate(input.endDate, "End date");
  if (endDate && endDate < input.date) throw new Error("The end date must be on or after the start date.");
  if (endDate && diffDays(input.date, endDate) > MAX_SPAN_DAYS) throw new Error(`Items can span up to ${MAX_SPAN_DAYS} days.`);
  let endTime = input.allDay ? "" : optTime(input.endTime, "End time");
  if (endTime && (!endDate || endDate === input.date) && endTime <= time) endTime = "";
  const dueDate = optDate(input.dueDate, "Due date");
  const ids = (v: unknown) => typeof v === "string" && ID_RE.test(v);
  if (input.projectId && !ids(input.projectId)) throw new Error("Invalid project.");
  if (input.clientId && !ids(input.clientId)) throw new Error("Invalid client.");
  if (!ids(input.ownerId)) throw new Error("Invalid owner.");
  if (input.color && !/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new Error("Invalid colour.");
  if (!Array.isArray(input.assignees) || input.assignees.length > 20) throw new Error("Up to 20 assignees.");
  const seen = new Set<string>();
  const assignees = input.assignees.map((a) => {
    if (!a || !ids(a.uid) || !(ASSIGNEE_ROLES as readonly string[]).includes(a.role)) throw new Error("Invalid assignee.");
    return { uid: a.uid, role: a.role };
  }).filter((a) => !seen.has(a.uid) && !!seen.add(a.uid));
  const creative = input.team === "creative";
  if (!Array.isArray(input.platforms) || input.platforms.length > PLATFORMS.length || input.platforms.some((p) => !PLATFORMS.some((x) => x.id === p))) throw new Error("Invalid platforms.");
  if (input.format && !FORMATS.some((f) => f.id === input.format)) throw new Error("Invalid format.");
  if (!Array.isArray(input.hashtags) || input.hashtags.length > 30) throw new Error("Up to 30 hashtags.");
  const hashtags = [...new Set(input.hashtags.map((h) => text(h, 60, "Hashtag").replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean))];
  if (input.environment && !["staging", "production"].includes(input.environment)) throw new Error("Invalid environment.");
  if (!Array.isArray(input.checklist) || input.checklist.length > 50) throw new Error("Up to 50 checklist items.");
  const checklist = input.checklist.map((c) => {
    if (!c || typeof c.done !== "boolean" || !/^[A-Za-z0-9_-]{1,40}$/.test(c.id)) throw new Error("Invalid checklist item.");
    return { id: c.id, text: text(c.text, 200, "Checklist item", true), done: c.done };
  });
  if (!Array.isArray(input.links) || input.links.length > 10) throw new Error("Up to 10 links.");
  const links = input.links.map((l) => ({ label: text(l?.label, 80, "Link label", true), url: optUrl(l?.url, "Link") })).filter((l) => l.url);
  if (!Array.isArray(input.attachments) || input.attachments.length > 30) throw new Error("Up to 30 files.");
  let recurrence: Recurrence | null = null;
  if (input.recurrence) {
    const r = input.recurrence;
    if (!["weekly", "monthly"].includes(r.freq) || !Number.isInteger(r.interval) || r.interval < 1 || r.interval > 12) throw new Error("Invalid repeat rule.");
    const byWeekday = r.freq === "weekly" ? [...new Set(r.byWeekday ?? [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : undefined;
    const until = optDate(r.until, "Repeat until");
    if (until && until < input.date) throw new Error("“Repeat until” must be after the start date.");
    recurrence = { freq: r.freq, interval: r.interval, ...(byWeekday?.length ? { byWeekday } : {}), ...(until ? { until } : {}) };
  }
  return {
    team: input.team, type: input.type, title: text(input.title, 140, "Title", true), description: text(input.description, 5000, "Description"),
    projectId: input.projectId || "", clientId: input.clientId || "", color: input.color || "",
    date: input.date, time, endDate: endDate === input.date && !endTime ? "" : endDate, endTime, allDay: input.allDay, dueDate,
    ownerId: input.ownerId, assignees, status: input.status, priority: input.priority,
    approvalRequired: input.approvalRequired, clientVisible: input.clientId ? input.clientVisible : false,
    platforms: creative ? [...new Set(input.platforms)] : [], format: creative ? input.format || "" : "",
    caption: creative ? text(input.caption, 10000, "Caption") : "", hashtags: creative ? hashtags : [],
    targetKeyword: creative ? text(input.targetKeyword, 120, "Target keyword") : "", cta: creative ? text(input.cta, 200, "CTA") : "",
    publishedUrl: creative ? optUrl(input.publishedUrl, "Published URL") : "",
    environment: creative ? "" : input.environment || "", version: creative ? "" : text(input.version, 40, "Version"),
    repoUrl: creative ? "" : optUrl(input.repoUrl, "Repo URL"), prUrl: creative ? "" : optUrl(input.prUrl, "PR URL"),
    deployUrl: creative ? "" : optUrl(input.deployUrl, "Deploy URL"), releaseNotes: creative ? "" : text(input.releaseNotes, 10000, "Release notes"),
    checklist: creative ? [] : checklist, links, attachments: input.attachments, recurrence,
  };
}

/* ---------------- permissions (UI + server) ---------------- */

export interface CalActor { uid: string; role: Role; teams: CalendarTeam[] }
type ItemAccess = Pick<CalendarItem, "team" | "ownerId" | "assigneeIds" | "projectId">;

export const canCreateFor = (a: CalActor, team: CalendarTeam) => a.role === "admin" || (a.role === "employee" && a.teams.includes(team));
export function canEditItem(a: CalActor, item: ItemAccess, leadProjectIds: ReadonlySet<string>) {
  if (a.role === "admin") return true;
  if (a.role !== "employee") return false;
  return item.ownerId === a.uid || item.assigneeIds.includes(a.uid) || (!!item.projectId && leadProjectIds.has(item.projectId));
}
/** People on the item's team can move it along the workflow, as can its editors. */
export const canChangeStatus = (a: CalActor, item: ItemAccess, leads: ReadonlySet<string>) =>
  canEditItem(a, item, leads) || (a.role === "employee" && a.teams.includes(item.team));
export const canDeleteItem = (a: CalActor, item: ItemAccess) => a.role === "admin" || (a.role === "employee" && item.ownerId === a.uid);

/* ---------------- dates (timezone-free, YYYY-MM-DD) ---------------- */

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDaysTo = (d: string, n: number) => fmt(ms(d) + n * 86_400_000);
export const diffDays = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000);
/** 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (d: string) => new Date(ms(d)).getUTCDay();
/** Monday of the week that contains `d`. */
export const weekStart = (d: string) => addDaysTo(d, -((weekdayOf(d) + 6) % 7));
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
export function addMonths(d: string, n: number) {
  const [y, m] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return fmt(dt.getTime());
}
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Today's date in India (the office timezone). */
export function istToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/* ---------------- recurrence ---------------- */

export interface Occurrence<T extends { id: string } = CalendarItem> {
  /** Unique per occurrence: id, or id@date for recurring ones. */
  key: string;
  item: T;
  date: string;
  endDate: string;
  recurring: boolean;
}

type Expandable = { id: string; date: string; endDate?: string; recurrence?: Recurrence | null; exdates?: string[] };

/** Every occurrence of `item` that overlaps [from, to] (inclusive). */
export function expand<T extends Expandable>(item: T, from: string, to: string): Occurrence<T>[] {
  const span = item.endDate && item.endDate > item.date ? diffDays(item.date, item.endDate) : 0;
  const make = (date: string, recurring: boolean): Occurrence<T> => ({
    key: recurring ? `${item.id}@${date}` : item.id, item, date, endDate: span ? addDaysTo(date, span) : date, recurring,
  });
  const overlaps = (date: string) => date <= to && addDaysTo(date, span) >= from;
  const r = item.recurrence;
  if (!r) return overlaps(item.date) ? [make(item.date, false)] : [];
  const ex = new Set(item.exdates ?? []);
  const until = r.until && r.until < to ? r.until : to;
  const out: Occurrence<T>[] = [];
  const push = (d: string) => {
    if (d >= item.date && d <= until && !ex.has(d) && overlaps(d)) out.push(make(d, true));
  };
  const interval = Math.max(1, r.interval || 1);
  if (r.freq === "weekly") {
    const days = r.byWeekday?.length ? r.byWeekday : [weekdayOf(item.date)];
    const first = weekStart(item.date);
    // Jump close to the visible range instead of walking from the series start.
    const skip = Math.max(0, Math.floor(diffDays(first, addDaysTo(from, -span)) / 7 / interval) - 1);
    for (let w = addDaysTo(first, skip * interval * 7), i = 0; w <= until && i < 600; w = addDaysTo(w, interval * 7), i++) {
      for (const wd of days) push(addDaysTo(w, (wd + 6) % 7));
    }
  } else {
    const [y0, m0, d0] = item.date.split("-").map(Number);
    const total = (y: string) => Number(y.slice(0, 4)) * 12 + Number(y.slice(5, 7)) - 1;
    const startIdx = y0 * 12 + m0 - 1;
    const skip = Math.max(0, Math.floor((total(addDaysTo(from, -span)) - startIdx) / interval) - 1);
    for (let k = skip, i = 0; i < 400; k++, i++) {
      const idx = startIdx + k * interval;
      const y = Math.floor(idx / 12), m = (idx % 12) + 1;
      const first = `${y}-${String(m).padStart(2, "0")}-01`;
      if (first > until) break;
      if (d0 > daysInMonth(y, m)) continue;
      push(`${first.slice(0, 8)}${String(d0).padStart(2, "0")}`);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function expandAll<T extends Expandable>(items: T[], from: string, to: string) {
  return items.flatMap((i) => expand(i, from, to));
}

export function recurrenceLabel(r: Recurrence | null | undefined) {
  if (!r) return "Does not repeat";
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const every = r.interval > 1 ? `Every ${r.interval} ${r.freq === "weekly" ? "weeks" : "months"}` : r.freq === "weekly" ? "Weekly" : "Monthly";
  const on = r.freq === "weekly" && r.byWeekday?.length ? ` on ${r.byWeekday.map((d) => names[d]).join(", ")}` : "";
  return `${every}${on}${r.until ? ` until ${r.until}` : ""}`;
}

/* ---------------- due / overdue ---------------- */

export const isClosed = (status: string) => CLOSED_STATUSES.includes(status);
export const isOverdue = (i: { dueDate?: string; status: string }, today: string) => !!i.dueDate && i.dueDate < today && !isClosed(i.status);
export const dueAfterPublish = (i: { dueDate?: string; date: string }) => !!i.dueDate && i.dueDate > i.date;

/* ---------------- captions ---------------- */

export function captionWarnings(caption: string, hashtags: string[], platforms: string[]) {
  const full = [caption.trim(), hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n");
  const len = [...full].length;
  return platforms.flatMap((p) => {
    const def = PLATFORMS.find((x) => x.id === p);
    return def && def.limit ? [{ id: p, label: def.label, limit: def.limit, length: len, over: len > def.limit }] : [];
  });
}

/* ---------------- export ---------------- */

type Exportable = Occurrence<Pick<CalendarItem, "id" | "title" | "type" | "team" | "status" | "priority" | "time" | "endTime" | "allDay" | "description" | "dueDate" | "platforms"> & {
  clientName?: string; projectName?: string; assignees?: Assignee[]; date: string; endDate?: string; recurrence?: Recurrence | null; exdates?: string[]; caption?: string;
}>;

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ` ${rest.slice(74)}`; }
  out.push(rest);
  return out.join("\r\n");
}
const compact = (d: string) => d.replaceAll("-", "");

/** A standalone .ics (no subscription): one VEVENT per occurrence, times in Asia/Kolkata. */
export function toIcs(occs: Exportable[], opts: { name: string; stamp?: Date } = { name: "Content calendar" }) {
  const stamp = (opts.stamp ?? new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Office//Content Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(opts.name)}`, `X-WR-TIMEZONE:${TIMEZONE}`,
    "BEGIN:VTIMEZONE", `TZID:${TIMEZONE}`, "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0530", "TZOFFSETTO:+0530", "TZNAME:IST", "END:STANDARD", "END:VTIMEZONE",
  ];
  for (const o of occs) {
    const i = o.item;
    const t = typeDef(i.type);
    lines.push("BEGIN:VEVENT", `UID:${o.key.replace(/[^A-Za-z0-9@_-]/g, "")}@office-calendar`, `DTSTAMP:${stamp}`);
    if (i.allDay || !i.time) {
      lines.push(`DTSTART;VALUE=DATE:${compact(o.date)}`, `DTEND;VALUE=DATE:${compact(addDaysTo(o.endDate || o.date, 1))}`);
    } else {
      const start = `${compact(o.date)}T${i.time.replace(":", "")}00`;
      const endT = i.endTime || addMinutes(i.time, 60);
      const endD = o.endDate && o.endDate !== o.date ? o.endDate : endT <= i.time ? addDaysTo(o.date, 1) : o.date;
      lines.push(`DTSTART;TZID=${TIMEZONE}:${start}`, `DTEND;TZID=${TIMEZONE}:${compact(endD)}T${endT.replace(":", "")}00`);
    }
    const desc = [
      `${t.label} · ${TEAM_LABEL[i.team]} · ${statusDef(i.team, i.status).label}`,
      i.clientName ? `Client: ${i.clientName}` : "", i.projectName ? `Project: ${i.projectName}` : "",
      i.dueDate ? `Due: ${i.dueDate}` : "", i.description ?? "",
    ].filter(Boolean).join("\n");
    lines.push(`SUMMARY:${icsEscape(i.title)}`, `DESCRIPTION:${icsEscape(desc)}`, `CATEGORIES:${icsEscape(t.label)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"` : v);

export function toCsv(occs: Exportable[], nameOf: (uid: string) => string) {
  const head = ["Date", "Time", "End date", "Team", "Type", "Title", "Status", "Priority", "Client", "Project", "Platforms", "Assignees", "Due date"];
  const rows = occs.map((o) => {
    const i = o.item;
    return [
      o.date, i.allDay ? "All day" : `${i.time}${i.endTime ? `–${i.endTime}` : ""}`, o.endDate !== o.date ? o.endDate : "", TEAM_LABEL[i.team], typeDef(i.type).label, i.title,
      statusDef(i.team, i.status).label, i.priority, i.clientName ?? "", i.projectName ?? "", (i.platforms ?? []).map(platformLabel).join("; "),
      (i.assignees ?? []).map((a) => `${nameOf(a.uid)} (${a.role})`).join("; "), i.dueDate ?? "",
    ];
  });
  return [head, ...rows].map((r) => r.map((c) => csvCell(String(c ?? ""))).join(",")).join("\r\n") + "\r\n";
}

export function addMinutes(time: string, mins: number) {
  const [h, m] = time.split(":").map(Number);
  const t = Math.max(0, Math.min(23 * 60 + 59, h * 60 + m + mins));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
export const minutesOf = (time: string) => { const [h, m] = time.split(":").map(Number); return h * 60 + m; };

/** "Kunal" from "Kunal Sharma". */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** Href of the calendar for a role, optionally opening an item. */
export function calendarHref(role: Role, itemId?: string) {
  const base = role === "admin" ? "/admin/calendar" : role === "client" ? "/client/calendar" : "/dashboard/calendar";
  return itemId ? `${base}?item=${encodeURIComponent(itemId)}` : base;
}
