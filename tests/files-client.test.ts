import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { signedAttachmentUrl, signedDownloadUrl, startFileUpload } from "../lib/files-client";

const originalFetch = globalThis.fetch;
const originalXhr = globalThis.XMLHttpRequest;
const originalNow = Date.now;
const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

class FakeXhr {
  static instances: FakeXhr[] = [];
  static complete = true;
  static status = 200;
  headers: Record<string, string> = {};
  method = ""; url = ""; timeout = 0; status = FakeXhr.status; aborted = false;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  upload = { onprogress: null as ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  constructor() { FakeXhr.instances.push(this); }
  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader(key: string, value: string) { this.headers[key] = value; }
  send() { if (FakeXhr.complete) queueMicrotask(() => { this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 }); this.onload?.(); }); }
  abort() { this.aborted = true; this.onabort?.(); }
}

beforeEach(() => {
  FakeXhr.instances = []; FakeXhr.complete = true; FakeXhr.status = 200;
  globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://storage.example";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-anon";
});
afterEach(() => {
  globalThis.fetch = originalFetch; globalThis.XMLHttpRequest = originalXhr; Date.now = originalNow;
  if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
  if (originalAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
});

const input = { conversationId: "team", messageId: "m1", fileName: "file.pdf" };
const signed = () => Response.json({ path: "chat/team/alice/m1/file.pdf", token: "signed-token", signedUrl: "https://storage.example/storage/v1/object/upload/sign/chat-files/chat/team/alice/m1/file.pdf?token=signed-token" });

test("signed upload uses Firebase-cookie signing, anon-only PUT headers and real byte progress", async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/api/files/upload-url"); assert.equal(init?.credentials, "same-origin");
    assert.deepEqual(JSON.parse(init!.body as string), { ...input, mime: "application/pdf", size: 10 });
    return signed();
  };
  const progress: number[] = [];
  const upload = startFileUpload(input, new Blob(["1234567890"]), "application/pdf", (p) => progress.push(p));
  assert.equal((await upload.result).path, "chat/team/alice/m1/file.pdf");
  assert.equal(FakeXhr.instances[0].method, "PUT");
  assert.equal(FakeXhr.instances[0].headers.Authorization, "Bearer public-anon");
  assert.equal(FakeXhr.instances[0].headers["Content-Type"], "application/pdf");
  assert.equal(FakeXhr.instances[0].headers["x-upsert"], "false");
  assert.deepEqual(progress, [.5, 1]);
});
test("cancel aborts signing before transfer", async () => {
  globalThis.fetch = async (_, init) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError"))));
  const upload = startFileUpload(input, new Blob(["x"]), "application/pdf", () => {});
  upload.cancel();
  await assert.rejects(upload.result, { name: "AbortError" });
  assert.equal(FakeXhr.instances.length, 0);
});
test("cancel aborts a transfer and transfer errors reject for retry", async () => {
  globalThis.fetch = async () => signed(); FakeXhr.complete = false;
  const upload = startFileUpload(input, new Blob(["x"]), "application/pdf", () => {});
  await new Promise(setImmediate);
  upload.cancel();
  await assert.rejects(upload.result, { name: "AbortError" });
  assert.equal(FakeXhr.instances[0].aborted, true);
  FakeXhr.complete = true; FakeXhr.status = 500;
  await assert.rejects(startFileUpload(input, new Blob(["x"]), "application/pdf", () => {}).result, /Upload failed/);
});
test("URL cache coalesces a render, reuses valid URLs and refreshes before expiry", async () => {
  let calls = 0, now = 1000;
  Date.now = () => now;
  globalThis.fetch = async (_, init) => {
    calls += 1;
    const { paths } = JSON.parse(init!.body as string);
    return Response.json({ urls: paths.map((path: string) => ({ path, url: `https://storage.example/${path}?version=${calls}` })), expiresAt: now + 600_000 });
  };
  const path = "chat/team/alice/cache/file.pdf";
  const first = signedAttachmentUrl(path), duplicate = signedAttachmentUrl(path), other = signedAttachmentUrl("chat/team/alice/cache/other.pdf");
  assert.equal(first, duplicate);
  await Promise.all([first, duplicate, other]);
  assert.equal(calls, 1);
  assert.equal(await signedAttachmentUrl(path), await first);
  assert.equal(calls, 1);
  now += 540_001;
  assert.notEqual(await signedAttachmentUrl(path), await first);
  assert.equal(calls, 2);
});
test("URL batching caps requests at 100, and download requests carry the original name", async () => {
  const sizes: number[] = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method !== "POST") {
      const query = new URL(String(url), "http://localhost");
      assert.equal(query.searchParams.get("download"), "Résumé final.pdf");
      return Response.json({ url: "https://storage.example/download" });
    }
    const { paths } = JSON.parse(init.body as string); sizes.push(paths.length);
    return Response.json({ urls: paths.map((path: string) => ({ path, url: `https://storage.example/${path}` })), expiresAt: Date.now() + 600_000 });
  };
  await Promise.all(Array.from({ length: 101 }, (_, i) => signedAttachmentUrl(`chat/team/alice/batch/file${i}.pdf`)));
  assert.deepEqual(sizes, [100, 1]);
  assert.equal(await signedDownloadUrl("chat/team/alice/batch/file.pdf", "Résumé final.pdf"), "https://storage.example/download");
});
test("a failed URL request is evicted so a later attempt can succeed", async () => {
  globalThis.fetch = async () => Response.json({ error: "Sign in again" }, { status: 401 });
  const path = "chat/team/alice/failure/file.pdf";
  await assert.rejects(signedAttachmentUrl(path), /Sign in again/);
  globalThis.fetch = async () => Response.json({ urls: [{ path, url: "https://storage.example/retried" }], expiresAt: Date.now() + 600_000 });
  assert.equal(await signedAttachmentUrl(path), "https://storage.example/retried");
});

test("a missing object in a batch does not prevent other objects loading", async () => {
  const good = "chat/team/alice/mixed/good.pdf", missing = "chat/team/alice/mixed/missing.pdf";
  globalThis.fetch = async () => Response.json({ urls: [{ path: good, url: "https://storage.example/good" }], expiresAt: Date.now() + 600_000 });
  const results = await Promise.allSettled([signedAttachmentUrl(good), signedAttachmentUrl(missing)]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
});
