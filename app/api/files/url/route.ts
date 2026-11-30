import type { NextRequest } from "next/server";
import { FileRequestError, parseFilePath, SIGNED_URL_SECONDS } from "@/lib/files";
import { assertCalendarFileAccess, assertFileAccess, assertProjectFileAccess, fileError, fileJson, requireFileSession } from "@/lib/files/server";
import { chatStorage } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const session = await requireFileSession();
    const parsed = parseFilePath(req.nextUrl.searchParams.get("path"));
    const { path, conversationId, projectId } = parsed;
    if (parsed.calendarId) await assertCalendarFileAccess(session, parsed.calendarId, { path });
    else if (projectId) await assertProjectFileAccess(session, projectId);
    else await assertFileAccess(session, conversationId);
    const download = req.nextUrl.searchParams.get("download");
    if (download !== null && (!download.trim() || download.length > 200 || /[\r\n\0]/.test(download))) throw new FileRequestError("Invalid download name.");
    const { data, error } = await chatStorage().createSignedUrl(path, SIGNED_URL_SECONDS,
      download ? { download: download.replace(/[\\/]/g, "_") } : undefined);
    if (error || !data) throw error ?? new Error("URL signing failed.");
    return fileJson({ url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_SECONDS * 1000 });
  } catch (error) { return fileError(error); }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireFileSession();
    let body: unknown;
    try { body = await req.json(); } catch { throw new FileRequestError("Invalid JSON."); }
    const paths = body && typeof body === "object" && "paths" in body ? body.paths : undefined;
    if (!Array.isArray(paths) || !paths.length || paths.length > 100) throw new FileRequestError("Request 1–100 file paths.");
    const parsed = [...new Set(paths)].map(parseFilePath);
    // Authorize every room before signing anything, including mixed-room batches.
    for (const p of parsed) if (p.calendarId) await assertCalendarFileAccess(session, p.calendarId, { path: p.path });
    for (const cid of new Set(parsed.filter((p) => !p.projectId && !p.calendarId).map((p) => p.conversationId))) await assertFileAccess(session, cid);
    for (const id of new Set(parsed.flatMap((p) => p.projectId ? [p.projectId] : []))) await assertProjectFileAccess(session, id);
    const { data, error } = await chatStorage().createSignedUrls(parsed.map((p) => p.path), SIGNED_URL_SECONDS);
    if (error || !data) throw error ?? new Error("URL signing failed.");
    return fileJson({ urls: data.filter((item) => !item.error && item.signedUrl).map((item) => ({ path: item.path, url: item.signedUrl })), expiresAt: Date.now() + SIGNED_URL_SECONDS * 1000 });
  } catch (error) { return fileError(error); }
}
