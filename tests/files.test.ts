import { test } from "node:test";
import assert from "node:assert/strict";
import { canAccessFiles, DOC_TYPES, MAX_DOC_BYTES, MAX_IMAGE_BYTES, parseFilePath, safeStorageFileName, validateUpload } from "../lib/files";
import { removeFilePrefix, type CleanupStorage } from "../lib/files-cleanup";

test("file authorization mirrors Team, private DM and client membership", () => {
  const boss = { uid: "boss", role: "admin" as const }, alice = { uid: "alice", role: "employee" as const }, acme = { uid: "acme", role: "client" as const };
  assert.equal(canAccessFiles(boss, "team"), true);
  assert.equal(canAccessFiles(alice, "team"), true);
  assert.equal(canAccessFiles(acme, "team"), false);
  assert.equal(canAccessFiles(alice, "dm_alice_bob"), true); // first-message upload also works
  assert.equal(canAccessFiles(boss, "dm_alice_bob"), false);
  assert.equal(canAccessFiles(acme, "dm_acme_bob"), false);
  assert.equal(canAccessFiles(boss, "client_acme"), true);
  assert.equal(canAccessFiles(acme, "client_acme", ["acme", "alice"]), true);
  assert.equal(canAccessFiles(alice, "client_acme", ["acme"]), false);
  assert.equal(canAccessFiles(acme, "client_other", ["other"]), false);
  for (const bad of ["dm_alice_bob_extra", "client_acme/../other", "../team", "team/", "dm_alice_"]) assert.equal(canAccessFiles(alice, bad, ["alice"]), false);
});

test("upload request validates MIME, positive integer size, compressed image and document limits", () => {
  const input = { conversationId: "team", messageId: "message1", fileName: "report.pdf", mime: "application/pdf", size: MAX_DOC_BYTES };
  assert.equal(validateUpload(input).size, MAX_DOC_BYTES);
  for (const mime of Object.values(DOC_TYPES)) assert.equal(validateUpload({ ...input, mime }).mime, mime);
  assert.equal(validateUpload({ ...input, mime: "image/webp", size: MAX_IMAGE_BYTES }).size, MAX_IMAGE_BYTES);
  for (const patch of [
    { size: 0 }, { size: -1 }, { size: 1.5 }, { size: "10" }, { size: MAX_DOC_BYTES + 1 },
    { mime: "image/webp", size: MAX_IMAGE_BYTES + 1 }, { mime: "image/svg+xml" }, { mime: "text/html" },
    { conversationId: "team/../other" }, { messageId: "../message" }, { fileName: "" }, { fileName: "a".repeat(201) },
  ]) assert.throws(() => validateUpload({ ...input, ...patch }));
  assert.throws(() => validateUpload(null));
});

test("names are sanitized and only raw chat paths with exact boundaries are accepted", () => {
  assert.equal(safeStorageFileName("../../Résumé final.pdf"), "Resume_final.pdf");
  assert.equal(safeStorageFileName("..."), "file");
  const path = "chat/client_acme/acme/message1/12-safe.pdf";
  assert.deepEqual(parseFilePath(path), { path, projectId: undefined, conversationId: "client_acme", uid: "acme", messageId: "message1", fileName: "12-safe.pdf" });
  for (const bad of [
    "https://example.com/chat/team/bob/m1/file.pdf", "chat/team/bob/m1/../file.pdf", "chat/team/bob/m1/..",
    "chat/team/bob/m1/%2fsecret", "chat/team/bob/m1/x%252fsecret", "chat/team/bob/m1/a\\b", "chat/team/bob/m1/file.pdf/extra",
    "other/team/bob/m1/file.pdf", "chat/team/bob//file.pdf",
  ]) assert.throws(() => parseFilePath(bad));
});

test("recursive cleanup handles more than 100 files and nested folders without crossing a room boundary", async () => {
  const paths = new Set<string>([
    ...Array.from({ length: 235 }, (_, i) => `chat/team/bob/m1/file${i}.pdf`),
    "chat/team/alice/m2/photo.webp", "chat/team/bob/m3/a.pdf", "chat/teamother/bob/m1/keep.pdf",
  ]);
  const removed: string[][] = [];
  const storage: CleanupStorage = {
    async list(prefix, options) {
      assert.equal(options.offset, 0);
      const entries = new Map<string, { name: string; id: string | null }>();
      for (const path of paths) {
        if (!path.startsWith(`${prefix}/`)) continue;
        const suffix = path.slice(prefix.length + 1), [name] = suffix.split("/");
        entries.set(name, { name, id: suffix.includes("/") ? null : path });
      }
      return { data: [...entries.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, options.limit), error: null };
    },
    async remove(batch) { assert.ok(batch.length <= 100); removed.push(batch); batch.forEach((p) => paths.delete(p)); return { error: null }; },
  };
  await removeFilePrefix(storage, "chat/team");
  assert.equal(removed.flat().length, 237);
  assert.deepEqual([...paths], ["chat/teamother/bob/m1/keep.pdf"]);
});

test("cleanup stops on storage errors rather than silently claiming success", async () => {
  const error = new Error("storage unavailable");
  await assert.rejects(removeFilePrefix({ list: async () => ({ data: null, error }), remove: async () => ({ error: null }) }, "chat/team"), error);
  await assert.rejects(removeFilePrefix({ list: async () => ({ data: [{ name: "file.pdf", id: "id" }], error: null }), remove: async () => ({ error }) }, "chat/team"), error);
});
