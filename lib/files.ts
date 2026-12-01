import type { Role } from "@/types";

export const MAX_FILES = 10;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_DOC_BYTES = 25 * 1024 * 1024;
export const SIGNED_URL_SECONDS = 600;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const DOC_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", zip: "application/zip",
};
export const FILE_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const MESSAGE_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const CONVERSATION_ID = /^(team|dm_[A-Za-z0-9]+_[A-Za-z0-9]+|client_[A-Za-z0-9]+|group_[A-Za-z0-9]+)$/;

export class FileRequestError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

/** Session must already be verified against Firebase, including active account status. */
export function canAccessFiles(session: { uid: string; role: Role }, cid: string, members: readonly string[] = []) {
  if (!CONVERSATION_ID.test(cid)) return false;
  const staff = session.role === "admin" || session.role === "employee";
  if (cid === "team") return staff;
  if (cid.startsWith("dm_")) return staff && cid.split("_").slice(1).includes(session.uid);
  if (cid.startsWith("group_")) return members.includes(session.uid);
  return session.role === "admin" || members.includes(session.uid);
}

export function safeStorageFileName(name: string) {
  const base = name.split(/[\\/]/).pop() || "file";
  const clean = base.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_").replace(/\.{2,}/g, ".").replace(/^\.+/, "").slice(-90);
  return clean && !/^\.+$/.test(clean) ? clean : "file";
}

export function validateUpload(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FileRequestError("Invalid upload request.");
  const { conversationId, projectId, calendarItemId, fileName, mime, size, messageId } = input as Record<string, unknown>;
  if (calendarItemId !== undefined) {
    if (typeof calendarItemId !== "string" || !MESSAGE_ID.test(calendarItemId) || conversationId !== undefined || projectId !== undefined) throw new FileRequestError("Invalid calendar item.");
  } else if (projectId !== undefined ? (typeof projectId !== "string" || !MESSAGE_ID.test(projectId) || conversationId !== undefined) : (typeof conversationId !== "string" || !CONVERSATION_ID.test(conversationId))) throw new FileRequestError("Invalid conversation or project.");
  if (typeof fileName !== "string" || !fileName.trim() || fileName.length > 200) throw new FileRequestError("Invalid file name.");
  if (typeof mime !== "string" || ![...IMAGE_TYPES, ...Object.values(DOC_TYPES)].includes(mime)) throw new FileRequestError("Unsupported file type.");
  const image = (IMAGE_TYPES as readonly string[]).includes(mime);
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > (image ? MAX_IMAGE_BYTES : MAX_DOC_BYTES)) {
    throw new FileRequestError(image ? "Images must be at most 10 MB after compression." : "Documents must be at most 25 MB.");
  }
  if (messageId !== undefined && (typeof messageId !== "string" || !MESSAGE_ID.test(messageId))) throw new FileRequestError("Invalid message id.");
  return {
    conversationId: conversationId as string | undefined, projectId: projectId as string | undefined, fileName, mime, size, messageId: messageId as string | undefined,
    ...(calendarItemId !== undefined ? { calendarItemId: calendarItemId as string } : {}),
  };
}

/** Parse raw paths only; reject URLs, encoded separators, traversal, and other namespaces. */
export function parseFilePath(path: unknown) {
  if (typeof path !== "string" || path.length > 400) throw new FileRequestError("Invalid file path.");
  const parts = path.split("/");
  if (parts.length !== 5 || (parts[0] !== "chat" && parts[0] !== "projects" && parts[0] !== "calendar") || !(parts[0] === "chat" ? CONVERSATION_ID.test(parts[1]) : MESSAGE_ID.test(parts[1])) || !FILE_ID.test(parts[2])
      || !MESSAGE_ID.test(parts[3]) || !/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/.test(parts[4]) || parts[4].includes("..")) {
    throw new FileRequestError("Invalid file path.");
  }
  if (parts[0] === "projects") return { path, projectId: parts[1], conversationId: "", uid: parts[2], messageId: parts[3], fileName: parts[4] };
  if (parts[0] === "calendar") return { path, projectId: undefined, calendarId: parts[1], conversationId: "", uid: parts[2], messageId: parts[3], fileName: parts[4] };
  return { path, projectId: undefined, conversationId: parts[1], uid: parts[2], messageId: parts[3], fileName: parts[4] };
}
/** Mirrors the attachment rule: bounded inline photo previews, never arbitrary URLs or SVG. */
export function validImageThumbnail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 10000 && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value);
}
