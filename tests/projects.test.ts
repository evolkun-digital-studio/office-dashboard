import { test } from "node:test";
import assert from "node:assert/strict";
import { dueLabel, projectDraft, projectProgress, validateProject } from "../lib/projects";

test("automatic progress includes tasks and milestones; zero work and manual mode", () => {
  const p = projectDraft();
  assert.equal(projectProgress(p, []).progress, 0);
  p.milestones = [{ id: "one", title: "Launch", dueDate: "", done: true }];
  assert.equal(projectProgress(p, [{ status: "done" }, { status: "pending" }]).progress, 67);
  assert.equal(projectProgress({ ...p, progressMode: "manual", manualProgress: 35 }, []).progress, 35);
});
test("project validation rejects invalid dates, unsafe links, excessive milestones and values", () => {
  const p = { ...projectDraft(), name: "Website", code: "WEB", leadIds: ["alice"] };
  assert.equal(validateProject(p).name, "Website");
  for (const patch of [{ dueDate: "2026-02-30" }, { startDate: "2026-12-01", dueDate: "2026-11-01" }, { manualProgress: 101 }, { links: [{ label: "Unsafe", url: "javascript:alert(1)" }] }, { milestones: Array(51).fill({ id: "a", title: "A", dueDate: "", done: false }) }]) assert.throws(() => validateProject({ ...p, ...patch }));
});
test("due labels distinguish open overdue projects and completed work", () => {
  assert.equal(dueLabel({ status: "active", dueDate: "2026-11-28" }, "2026-11-30"), "Overdue 2 days");
  assert.equal(dueLabel({ status: "active", dueDate: "2026-12-03" }, "2026-11-30"), "Due in 3 days");
  assert.ok(!dueLabel({ status: "completed", dueDate: "2026-11-28" }, "2026-11-30").includes("Overdue"));
});
