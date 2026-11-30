/** Content calendar: recurrence, validation, permissions and export. `npm run test:unit` */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  canChangeStatus,
  canCreateFor,
  canDeleteItem,
  canEditItem,
  captionWarnings,
  effectiveTeams,
  emptyDraft,
  expand,
  istToday,
  toCsv,
  toIcs,
  validateCalendarDraft,
  weekStart,
  type CalActor,
  type CalendarItem,
} from "../lib/calendar";
import { parseFilePath, validateUpload } from "../lib/files";

const series = (over: Partial<CalendarItem> = {}) => ({ id: "s1", date: "2026-11-02", endDate: "", recurrence: null, exdates: [], ...over });

describe("recurrence", () => {
  test("weekly on the start weekday, within the range, honouring until and exdates", () => {
    const s = series({ recurrence: { freq: "weekly", interval: 1, until: "2026-11-30" }, exdates: ["2026-11-16"] });
    assert.deepEqual(expand(s, "2026-11-01", "2026-12-31").map((o) => o.date), ["2026-11-02", "2026-11-09", "2026-11-23", "2026-11-30"]);
    assert.equal(expand(s, "2026-11-01", "2026-12-31")[0].key, "s1@2026-11-02");
  });
  test("weekly on several weekdays every 2 weeks", () => {
    const s = series({ recurrence: { freq: "weekly", interval: 2, byWeekday: [1, 3] } }); // Mon + Wed
    assert.deepEqual(expand(s, "2026-11-01", "2026-11-30").map((o) => o.date), ["2026-11-02", "2026-11-04", "2026-11-16", "2026-11-18", "2026-11-30"]);
  });
  test("monthly skips months without that day", () => {
    const s = series({ date: "2026-01-31", recurrence: { freq: "monthly", interval: 1 } });
    assert.deepEqual(expand(s, "2026-01-01", "2026-05-31").map((o) => o.date), ["2026-01-31", "2026-03-31", "2026-05-31"]);
  });
  test("far-future ranges are reached without walking every week", () => {
    const s = series({ recurrence: { freq: "weekly", interval: 1 } });
    assert.deepEqual(expand(s, "2040-01-01", "2040-01-14").map((o) => o.date), ["2040-01-02", "2040-01-09"]);
  });
  test("multi-day items overlap the range they touch", () => {
    const one = series({ date: "2026-10-30", endDate: "2026-11-03" });
    assert.equal(expand(one, "2026-11-01", "2026-11-30").length, 1);
    assert.equal(expand(one, "2026-11-04", "2026-11-30").length, 0);
  });
  test("week starts on Monday", () => {
    assert.equal(weekStart("2026-11-30"), "2026-11-30");
    assert.equal(weekStart("2026-12-06"), "2026-11-30");
  });
  test("IST date", () => {
    assert.equal(istToday(new Date("2026-11-30T19:00:00Z")), "2026-12-01");
  });
});

describe("validation", () => {
  const base = () => ({ ...emptyDraft("creative", "u1", "2026-11-30"), title: "Launch post" });
  test("accepts a minimal creative item and strips dev-only fields", () => {
    const d = validateCalendarDraft({ ...base(), repoUrl: "https://github.com/x/y", checklist: [{ id: "a", text: "x", done: false }] });
    assert.equal(d.repoUrl, "");
    assert.deepEqual(d.checklist, []);
  });
  test("rejects a type from the other team, bad dates and unsafe links", () => {
    assert.throws(() => validateCalendarDraft({ ...base(), type: "release" }));
    assert.throws(() => validateCalendarDraft({ ...base(), date: "2026-02-30" }));
    assert.throws(() => validateCalendarDraft({ ...base(), endDate: "2026-11-01" }));
    assert.throws(() => validateCalendarDraft({ ...base(), publishedUrl: "javascript:alert(1)" }));
    assert.throws(() => validateCalendarDraft({ ...base(), title: " " }));
    assert.throws(() => validateCalendarDraft({ ...base(), allDay: false, time: "" }));
  });
  test("client visibility needs a client; hashtags are normalised", () => {
    const d = validateCalendarDraft({ ...base(), clientVisible: true, hashtags: ["#Launch", "launch ", "Big Day"] });
    assert.equal(d.clientVisible, false);
    assert.deepEqual(d.hashtags, ["Launch", "launch", "BigDay"]);
  });
  test("caption limits per platform", () => {
    const w = captionWarnings("x".repeat(300), [], ["x", "instagram", "blog"]);
    assert.deepEqual(w.map((x) => [x.id, x.over]), [["x", true], ["instagram", false]]);
  });
});

describe("permissions", () => {
  const item = { team: "creative" as const, ownerId: "own", assigneeIds: ["asg"], projectId: "p1" };
  const emp = (uid: string, teams: CalActor["teams"] = ["creative"]): CalActor => ({ uid, role: "employee", teams });
  test("teams come from users.teams, else the job role", () => {
    assert.deepEqual(effectiveTeams({ jobRole: "Video Editor" }, []), ["creative"]);
    assert.deepEqual(effectiveTeams({ jobRole: "QA" }, [{ name: "QA", team: "development" }]), ["development"]);
    assert.deepEqual(effectiveTeams({ jobRole: "Video Editor", teams: ["creative", "development"] }, []), ["creative", "development"]);
    assert.deepEqual(effectiveTeams({ jobRole: "Accountant" }, []), []);
  });
  test("owner, assignee, project lead and admin edit; team mates only change status", () => {
    assert.ok(canEditItem(emp("own"), item, new Set()));
    assert.ok(canEditItem(emp("asg"), item, new Set()));
    assert.ok(canEditItem(emp("lead", ["development"]), item, new Set(["p1"])));
    assert.ok(canEditItem({ uid: "a", role: "admin", teams: [] }, item, new Set()));
    assert.ok(!canEditItem(emp("mate"), item, new Set()));
    assert.ok(canChangeStatus(emp("mate"), item, new Set()));
    assert.ok(!canChangeStatus(emp("dev", ["development"]), item, new Set()));
    assert.ok(!canEditItem({ uid: "own", role: "client", teams: [] }, item, new Set()));
  });
  test("only owner or admin delete; create only for your team", () => {
    assert.ok(canDeleteItem(emp("own"), item));
    assert.ok(!canDeleteItem(emp("asg"), item));
    assert.ok(canCreateFor(emp("x"), "creative"));
    assert.ok(!canCreateFor(emp("x"), "development"));
  });
});

describe("export", () => {
  const occ = {
    key: "i1", date: "2026-11-30", endDate: "2026-11-30", recurring: false,
    item: { id: "i1", title: "Launch, day; one", type: "release", team: "development" as const, status: "planned", priority: "high" as const, time: "10:30", endTime: "", allDay: false, description: "", dueDate: "", platforms: [], assignees: [{ uid: "u1", role: "developer" as const }], date: "2026-11-30", clientName: "=Acme" },
  };
  test("ics escapes text and uses Asia/Kolkata", () => {
    const ics = toIcs([occ], { name: "Test", stamp: new Date("2026-11-30T00:00:00Z") });
    assert.match(ics, /DTSTART;TZID=Asia\/Kolkata:20261130T103000/);
    assert.match(ics, /DTEND;TZID=Asia\/Kolkata:20261130T113000/);
    assert.match(ics, /SUMMARY:Launch\\, day\\; one/);
    assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  });
  test("csv quotes and neutralises formula-like cells", () => {
    const csv = toCsv([occ], () => "Kunal");
    assert.match(csv, /"Launch, day; one"/);
    assert.match(csv, /"'=Acme"/);
    assert.match(csv, /Kunal \(developer\)/);
  });
});

describe("calendar files", () => {
  test("upload requests and paths for calendar items", () => {
    assert.equal(validateUpload({ calendarItemId: "item1", fileName: "a.pdf", mime: "application/pdf", size: 10 }).calendarItemId, "item1");
    assert.throws(() => validateUpload({ calendarItemId: "item1", projectId: "p1", fileName: "a.pdf", mime: "application/pdf", size: 10 }));
    const p = parseFilePath("calendar/item1/u1/batch1/abc-photo.webp");
    assert.equal(p.calendarId, "item1");
    assert.equal(p.uid, "u1");
    assert.throws(() => parseFilePath("calendar/item1/u1/batch1/../x"));
  });
});
