import { test } from "node:test";
import assert from "node:assert/strict";
import { nextGroupAdmins, validateGroup } from "../lib/groups";
import { canAccessFiles, parseFilePath } from "../lib/files";

test("group names and membership are bounded, deduplicated and sanitized", () => {
  assert.deepEqual(validateGroup({ name: " Design ", description: " Work ", avatar: "👥", members: ["alice", "alice", "bob"] }), { name: "Design", description: "Work", avatar: "👥", members: ["alice", "bob"] });
  for (const patch of [{ name: " " }, { name: "x".repeat(51) }, { description: "x".repeat(201) }, { members: ["../alice"] }]) assert.throws(() => validateGroup({ name: "Design", description: "", avatar: "👥", members: [], ...patch }));
});
test("last group admin leaving promotes the longest-standing remaining member", () => {
  const joined = { alice: { toMillis: () => 30 }, bob: { toMillis: () => 10 }, boss: { toMillis: () => 20 } };
  assert.deepEqual(nextGroupAdmins(["alice", "bob", "boss"], [], joined), ["bob"]);
  assert.deepEqual(nextGroupAdmins(["alice", "bob", "boss"], ["boss"], joined), ["boss"]);
  assert.deepEqual(nextGroupAdmins([], [], joined), []);
});
test("app admins cannot bypass custom-group file privacy; project paths retain scope", () => {
  assert.equal(canAccessFiles({ uid: "boss", role: "admin" }, "group_design", ["alice", "bob"]), false);
  assert.equal(canAccessFiles({ uid: "alice", role: "employee" }, "group_design", ["alice", "bob"]), true);
  const parsed = parseFilePath("projects/p1/alice/m1/file.pdf");
  assert.equal(parsed.projectId, "p1"); assert.equal(parsed.conversationId, "");
});
