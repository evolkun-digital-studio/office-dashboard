"use client";

export interface FileUpload {
  result: Promise<{ path: string }>;
  cancel: () => void;
}

async function responseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: { error?: string };
  // An HTML page here means the request never reached the API route (404, proxy, protection page).
  try { data = JSON.parse(text); } catch { throw new Error(`File service unavailable (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(data.error || "File request failed.");
  return data as T;
}

/** Supabase signed-upload PUT, matching storage-js with a raw body, plus XHR progress/cancel. */
export function startFileUpload(input: { conversationId?: string; projectId?: string; calendarItemId?: string; messageId: string; fileName: string }, blob: Blob, mime: string,
  progress: (fraction: number) => void): FileUpload {
  const controller = new AbortController();
  let xhr: XMLHttpRequest | undefined;
  const result = (async () => {
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!anon || !base) throw new Error("Missing Supabase upload configuration.");
    const signed = await fetch("/api/files/upload-url", {
      method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, mime, size: blob.size }),
    }).then(responseJson<{ path: string; signedUrl: string; token: string }>);
    if (controller.signal.aborted) throw new DOMException("Upload cancelled", "AbortError");
    const url = new URL(signed.signedUrl);
    if (url.origin !== new URL(base).origin || !url.pathname.includes("/storage/v1/object/upload/sign/") || !url.searchParams.get("token")) {
      throw new Error("Invalid signed upload URL.");
    }
    await new Promise<void>((resolve, reject) => {
      xhr = new XMLHttpRequest();
      xhr.open("PUT", url.href);
      xhr.setRequestHeader("apikey", anon);
      xhr.setRequestHeader("Authorization", `Bearer ${anon}`);
      xhr.setRequestHeader("x-upsert", "false");
      xhr.setRequestHeader("Content-Type", mime);
      xhr.setRequestHeader("cache-control", "max-age=600");
      xhr.timeout = 5 * 60_000;
      xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress(Math.min(.99, event.loaded / event.total)); };
      xhr.onload = () => xhr!.status >= 200 && xhr!.status < 300 ? resolve() : reject(new Error("Upload failed. Please retry."));
      xhr.onerror = () => reject(new Error("Upload connection failed."));
      xhr.ontimeout = () => reject(new Error("Upload timed out."));
      xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
      xhr.send(blob);
    });
    progress(1);
    return { path: signed.path };
  })();
  return { result, cancel: () => { controller.abort(); xhr?.abort(); } };
}

interface CachedUrl { url: string; expiresAt: number }
const urls = new Map<string, CachedUrl>();
const pending = new Map<string, Promise<string>>();
const queue = new Map<string, { resolve: (url: string) => void; reject: (error: unknown) => void }>();
let scheduled = false;

async function flushUrls() {
  scheduled = false;
  const batch = [...queue.entries()];
  queue.clear();
  for (let offset = 0; offset < batch.length; offset += 100) {
    const chunk = batch.slice(offset, offset + 100);
    try {
      const data = await fetch("/api/files/url", {
        method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths: chunk.map(([path]) => path) }),
      }).then(responseJson<{ urls: { path: string; url: string }[]; expiresAt: number }>);
      const signed = new Map(data.urls.map((item) => [item.path, item.url]));
      for (const [path, callbacks] of chunk) {
        const url = signed.get(path);
        if (!url) { callbacks.reject(new Error("Missing file URL.")); continue; }
        urls.set(path, { url, expiresAt: data.expiresAt });
        callbacks.resolve(url);
      }
      // Bound a long-lived tab's memory (a page can contain many historic attachments).
      while (urls.size > 1000) urls.delete(urls.keys().next().value!);
    } catch (error) { chunk.forEach(([, callbacks]) => callbacks.reject(error)); }
  }
}

/** Coalesces a render's image requests; expires entries a minute before the signed URL. */
export function signedAttachmentUrl(path: string, refresh = false): Promise<string> {
  const cached = urls.get(path);
  if (!refresh && cached && cached.expiresAt > Date.now() + 60_000) return Promise.resolve(cached.url);
  urls.delete(path);
  const existing = pending.get(path);
  if (existing) return existing;
  const promise = new Promise<string>((resolve, reject) => queue.set(path, { resolve, reject })).finally(() => pending.delete(path));
  pending.set(path, promise);
  if (!scheduled) { scheduled = true; queueMicrotask(() => void flushUrls()); }
  return promise;
}

export function signedDownloadUrl(path: string, name: string) {
  const params = new URLSearchParams({ path, download: name });
  return fetch(`/api/files/url?${params}`, { credentials: "same-origin", cache: "no-store" })
    .then(responseJson<{ url: string }>).then((data) => data.url);
}
