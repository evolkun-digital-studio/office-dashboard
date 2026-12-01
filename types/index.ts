import type { Timestamp } from "firebase/firestore";

export type Role = "admin" | "employee" | "client";
export type ConversationType = "group" | "direct" | "client";
export type UserStatus = "active" | "banned" | "removed";
export type TaskStatus = "pending" | "in_progress" | "done";
export type TaskPriority = "low" | "medium" | "high";
export type CallStatus = "waiting" | "acknowledged" | "cancelled";

export interface AppUser {
  id: string;
  name: string;
  loginId: string;
  role: Role;
  jobRole: string;
  status: UserStatus;
  online: boolean;
  lastSeen: Timestamp | null;
  sessionVersion: number;
  createdAt: Timestamp | null;
  // ----- self-editable profile fields -----
  /** 256×256 WebP data URL. */
  photo?: string | null;
  /** 64×64 WebP data URL, mirrored into chat rooms (keeps conversation docs small). */
  photoThumb?: string | null;
  avatarTint?: number | null;
  bio?: string;
  headline?: string;
  pronouns?: string;
  location?: string;
  phone?: string;
  skills?: string[];
  links?: string[];
  /** Sound/alert settings (also cached in localStorage). */
  notificationPrefs?: NotificationPrefs;
  /** ms timestamps of recent self-service password changes (rate limit; written by the server only). */
  passwordChanges?: number[];
  /** Content-calendar teams set by an admin (overrides the job role's team). Server-written. */
  teams?: ("creative" | "development")[];
}

export interface NotificationPrefs {
  /** Master volume 0–1. */
  volume: number;
  cabin: boolean;
  update: boolean;
  messages: boolean;
  directMessages: boolean;
  groupMessages: boolean;
  tasks: boolean;
  calendar: boolean;
  mentions: boolean;
  /** Muted conversation ids (no message sounds; @mentions still alert). */
  muted: string[];
}

/** The profile fields a person may edit on their own users doc. */
export type ProfileFields = Pick<
  AppUser,
  | "photo"
  | "photoThumb"
  | "avatarTint"
  | "bio"
  | "headline"
  | "pronouns"
  | "location"
  | "phone"
  | "skills"
  | "links"
  | "notificationPrefs"
>;

export interface Task {
  id: string;
  projectId?: string;
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string; // YYYY-MM-DD
  assignedTo: string;
  assignedBy: string;
  status: TaskStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  /** Set when status becomes "done", cleared when moved back. */
  completedAt?: Timestamp | null;
}

export interface DailyUpdate {
  id: string;
  projectId?: string;
  employeeId: string;
  date: string; // YYYY-MM-DD (employee's local date)
  content: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Call {
  id: string;
  employeeId: string;
  calledBy: string;
  calledAt: Timestamp | null;
  status: CallStatus;
  acknowledgedAt: Timestamp | null;
}

export type UpdateRequestStatus = "waiting" | "answered" | "cancelled";

/** "Ask for update": an admin (or the hourly auto mode) asks an employee what they're on. */
export interface UpdateRequest {
  id: string;
  employeeId: string;
  /** Admin uid, or "auto" for the hourly job. */
  requestedBy: string;
  requestedAt: Timestamp | null;
  status: UpdateRequestStatus;
  response: string;
  answeredAt: Timestamp | null;
  source: "manual" | "auto";
  /** Admin cleared the replied row from the cabin board. */
  dismissedAt?: Timestamp | null;
}

/** settings/updateRequests — the hourly auto mode. */
export interface UpdateSettings {
  enabled: boolean;
  /** Working hours in `timezone`: asks at startHour, startHour+1, … , endHour-1. */
  startHour: number;
  endHour: number;
  /** 0 = Sunday … 6 = Saturday. */
  days: number[];
  timezone: string;
  onlyOnline: boolean;
}

export interface JobRole {
  id: string;
  name: string;
  /** Content-calendar team for people with this role. */
  team?: "creative" | "development" | "other";
}

export interface Client {
  id: string; // same as the client's auth uid
  name: string;
  company: string;
  loginId: string;
  projectName: string;
  brief: string;
  assignees: string[]; // team members working on the project
  chatMembers: string[]; // team members allowed to chat with the client
  status: UserStatus;
  createdAt: Timestamp | null;
}

export interface MemberInfo {
  name: string;
  role: Role;
  status?: UserStatus;
  createdAt?: Timestamp | null;
  photo?: string | null;
  avatarTint?: number | null;
}

export interface Conversation {
  id: string;
  name?: string;
  description?: string;
  avatar?: string;
  groupAdmins?: string[];
  createdBy?: string;
  createdAt?: Timestamp | null;
  joinedAt?: Record<string, Timestamp>;
  projectId?: string;
  archived?: boolean;
  type: ConversationType;
  members: string[];
  memberInfo?: Record<string, MemberInfo>;
  title?: string;
  clientId?: string;
  lastMessage?: string;
  lastMessageAt?: Timestamp | null;
  /** Local snapshot metadata only; never persisted. */
  lastMessagePending?: boolean;
  lastSenderId?: string;
  lastRead?: Record<string, Timestamp>;
  lastDelivered?: Record<string, Timestamp>;
  /** uid (or "everyone") → when they were last @mentioned. */
  mentionedAt?: Record<string, Timestamp>;
  /** uid (or "everyone" in Team) → the latest @mention of them, for the "Priya mentioned you" pop-up. */
  lastMention?: Record<string, LastMention>;
  /** Id of the newest message that carried @mentions (lets the rules check lastMention against it). */
  lastMentionId?: string;
  /** uid → last keystroke heartbeat (stale after 6 s). */
  typing?: Record<string, Timestamp>;
  /** uid → "Clear chat" time. That person only sees messages after it. */
  clearedAt?: Record<string, Timestamp>;
  /** 1:1 chats removed from these people's sidebars ("Delete chat") until a new message. */
  hiddenFor?: string[];
}

/** conversations/{id}.lastMention.{uid}: written with the message, checked by the rules. */
export interface LastMention {
  /** Sender uid (== request.auth.uid). */
  by: string;
  byName: string;
  /** First 120 characters of the message. */
  text: string;
  messageId: string;
  at: Timestamp | null;
}

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: Role;
  text: string;
  createdAt: Timestamp | null;
  mentions?: string[];
  replyTo?: ReplyRef | null;
  /** "Delete for me": hidden for these uids only. */
  hiddenFor?: string[];
  /** "Delete for everyone" tombstone. */
  deleted?: boolean;
  deletedAt?: Timestamp | null;
  deletedBy?: string;
  /** A note written by the server (e.g. "Chat cleared by an admin"). */
  system?: boolean;
  /** Photos / documents (files live in Firebase Storage; `text` is the optional caption). */
  attachments?: Attachment[];
  /** Set when there are attachments, so "Shared media" can query them. */
  hasAttachments?: boolean;
}

export interface Attachment {
  kind: "image" | "file";
  /** Private Supabase Storage path chat/{conversationId}/{senderUid}/{messageId}/{fileName}. Never a download URL. */
  path: string;
  name: string;
  size: number;
  mime: string;
  width?: number;
  height?: number;
  /** ~24px base64 placeholder for images. */
  blur?: string;
  /** Compressed ≤240px inline preview, at most 10,000 characters; full image stays in Storage. */
  thumbnail?: string;
  /** PDFs, when cheap to count. */
  pages?: number;
}

export interface ReplyRef {
  id: string;
  senderName: string;
  text: string; // ≤ 140 chars
}

/** Per person, per local day. Doc id "{uid}_{YYYY-MM-DD}". */
export interface Activity {
  id: string;
  uid: string;
  date: string;
  activeMinutes?: number;
  messagesSent?: number;
  firstSeenAt?: Timestamp | null;
  lastSeenAt?: Timestamp | null;
}

/** Just enough about a person to draw an avatar / mention chip. */
export interface PersonLite {
  id: string;
  name: string;
  role: Role;
  photo?: string | null;
  avatarTint?: number | null;
  jobRole?: string;
}

export interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}
