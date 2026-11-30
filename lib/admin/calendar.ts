"use server";

import { FieldValue, Timestamp, type Transaction } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSession, requireAdmin, type Session } from "./session";
import { fail } from "./shared";
import {
  addCalendarLog,
  assertCanEdit,
  calendarActor,
  ledProjects,
  sendCalendarNotifications,
  staffNames,
  writeClientView,
  type NotifyInput,
} from "./calendar-store";
import {
  addDaysTo,
  CALENDAR_TEAMS,
  canChangeStatus,
  canCreateFor,
  canDeleteItem,
  defaultStatus,
  diffDays,
  draftOf,
  isDate,
  statusDef,
  TIMEZONE,
  validateCalendarDraft,
  type CalActor,
  type CalendarDraft,
  type CalendarItem,
  type CalendarSettings,
  type CalendarTeam,
  type Holiday,
} from "@/lib/calendar";
import { parseFilePath, validateUpload } from "@/lib/files";
import { requireFileSession } from "@/lib/files/server";
import { chatStorage, removeStoragePrefix } from "@/lib/supabase/server";
import type { ActionResult, Attachment } from "@/types";

export type EditScope = "one" | "following" | "all";
interface ScopeOpts { scope?: EditScope; occurrence?: string }

const db = () => adminDb();
const itemRef = (id: string) => db().doc(`calendarItems/${id}`);
const ID = /^[A-Za-z0-9_-]{1,128}$/;

async function staffActor(): Promise<{ session: Session; actor: CalActor }> {
  const session = await getSession();
  if (!session || session.role === "client") throw new Error("Not authorised");
  return { session, actor: await calendarActor(session) };
}

function asItem(snap: FirebaseFirestore.DocumentSnapshot): CalendarItem {
  if (!snap.exists) throw new Error("Calendar item not found.");
  return { id: snap.id, ...(snap.data() as Omit<CalendarItem, "id">) };
}

/**
 * Checks references (people, client, project) and returns the full doc to store.
 * Employees may only link clients they work with (or the linked project's client).
 */
async function buildDoc(tx: Transaction, actor: CalActor, draft: CalendarDraft, old: CalendarItem | null) {
  const people = [...new Set([draft.ownerId, ...draft.assignees.map((a) => a.uid)])];
  const snaps = await tx.getAll(...people.map((u) => db().doc(`users/${u}`)));
  const bad = snaps.find((s) => !s.exists || s.get("status") !== "active" || !["admin", "employee"].includes(s.get("role")));
  if (bad && !(old && bad.id === old.ownerId && bad.id === draft.ownerId)) throw new Error("Choose active team members only.");
  const names = new Map(snaps.map((s) => [s.id, (s.get("name") as string) ?? ""]));

  let projectName = "", projectClient = "";
  if (draft.projectId) {
    const p = await tx.get(db().doc(`projects/${draft.projectId}`));
    if (!p.exists || p.get("deleting")) throw new Error("Project not found.");
    projectName = p.get("name") ?? "";
    projectClient = p.get("clientId") ?? "";
    if (actor.role === "employee" && draft.projectId !== old?.projectId && !((p.get("accessIds") as string[]) ?? []).includes(actor.uid)) {
      throw new Error("You can only link projects you're part of.");
    }
  }
  let clientName = "";
  if (draft.clientId) {
    const c = await tx.get(db().doc(`clients/${draft.clientId}`));
    if (!c.exists || c.get("status") === "removed") throw new Error("Client not found.");
    clientName = (c.get("name") as string) ?? "";
    const company = (c.get("company") as string) ?? "";
    if (company) clientName = `${clientName}${clientName && company !== clientName ? ` · ${company}` : company}`.slice(0, 120);
    if (actor.role === "employee" && draft.clientId !== old?.clientId) {
      const mine = [...((c.get("assignees") as string[]) ?? []), ...((c.get("chatMembers") as string[]) ?? [])].includes(actor.uid);
      if (!mine && projectClient !== draft.clientId) throw new Error("You can only link clients you work with.");
    }
  }

  // Attachments can be removed or reordered here; new files come through attachCalendarFiles.
  const byPath = new Map((old?.attachments ?? []).map((a) => [a.path, a]));
  const attachments = draft.attachments.map((a) => byPath.get(a?.path)).filter((a): a is Attachment => !!a);

  const doc: Omit<CalendarItem, "id"> = {
    ...draft,
    attachments,
    timezone: TIMEZONE,
    assigneeIds: draft.assignees.map((a) => a.uid),
    clientName,
    projectName,
    recurring: !!draft.recurrence,
    approval: old?.approval ? { ...old.approval, required: draft.approvalRequired } : { required: draft.approvalRequired, status: "none" },
    exdates: old?.exdates ?? [],
    ...(old?.seriesId ? { seriesId: old.seriesId } : {}),
    createdBy: old?.createdBy ?? actor.uid,
    createdAt: (old?.createdAt ?? FieldValue.serverTimestamp()) as never,
    updatedAt: FieldValue.serverTimestamp() as never,
  };
  return { doc, names };
}

function describeChange(old: CalendarItem | null, next: CalendarDraft) {
  if (!old) return "created this item";
  if (old.status !== next.status) return `moved this to ${statusDef(next.team, next.status).label}`;
  if (old.date !== next.date || old.time !== next.time) return `rescheduled this to ${next.date}${next.time ? ` ${next.time}` : ""}`;
  if (old.endTime !== next.endTime || old.endDate !== next.endDate) return "changed the duration";
  if (JSON.stringify(old.assignees) !== JSON.stringify(next.assignees)) return "updated the assignees";
  return "updated the details";
}

function assignmentNotices(itemId: string, title: string, before: string[], after: CalendarDraft, by: Session): NotifyInput[] {
  return after.assignees
    .filter((a) => !before.includes(a.uid))
    .map((a) => ({ uid: a.uid, event: "assigned" as const, title: `${by.name.split(" ")[0] || "Someone"} assigned you`, body: `${title} · ${after.date}`, itemId, key: `assigned_${itemId}`, by: { uid: by.uid, name: by.name } }));
}

/* ---------------- create ---------------- */

export async function createCalendarItem(input: CalendarDraft): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, actor } = await staffActor();
    const draft = validateCalendarDraft({ ...input, attachments: [] });
    if (!canCreateFor(actor, draft.team)) throw new Error("You can add items to your own team's calendar only.");
    if (actor.role !== "admin") draft.ownerId = actor.uid;
    const ref = db().collection("calendarItems").doc();
    await db().runTransaction(async (tx) => {
      const { doc, names } = await buildDoc(tx, actor, draft, null);
      tx.set(ref, doc);
      writeClientView(tx, ref.id, doc, names);
      addCalendarLog(tx, ref.id, { uid: session.uid, name: session.name }, `${session.name} created this item`);
    });
    await sendCalendarNotifications(assignmentNotices(ref.id, draft.title, [], draft, session));
    return { ok: true, data: { id: ref.id } };
  } catch (e) { return fail(e); }
}

/* ---------------- update (with recurring scopes) ---------------- */

/**
 * Applies `patch` to an item. For a recurring series opened at `occurrence`:
 *  - "one": the occurrence becomes its own item and is excluded from the series;
 *  - "following": the series ends the day before and a new series starts at the occurrence;
 *  - "all": the series changes (date moves are applied relative to the occurrence).
 */
export async function updateCalendarItem(id: string, patch: Partial<CalendarDraft>, opts: ScopeOpts = {}): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, actor } = await staffActor();
    if (!ID.test(id) || !patch || typeof patch !== "object") throw new Error("Invalid request.");
    if (opts.occurrence !== undefined && !isDate(opts.occurrence)) throw new Error("Invalid occurrence.");
    let resultId = id;
    let notices: NotifyInput[] = [];
    await db().runTransaction(async (tx) => {
      const old = asItem(await tx.get(itemRef(id)));
      await assertCanEdit(actor, old, tx);
      const base = draftOf(old);
      const occ = opts.occurrence;
      const scope: EditScope = !old.recurrence || !occ ? "all" : occ === old.date && opts.scope === "following" ? "all" : opts.scope ?? "all";

      const shiftFrom = (d: CalendarDraft, offset: number): CalendarDraft => ({
        ...d, date: addDaysTo(d.date, offset), endDate: d.endDate ? addDaysTo(d.endDate, offset) : "", dueDate: d.dueDate ? addDaysTo(d.dueDate, offset) : "",
      });
      const guard = (next: CalendarDraft) => {
        if (next.team !== old.team && !canCreateFor(actor, next.team)) throw new Error("You can move items to your own team only.");
        if (next.ownerId !== old.ownerId && actor.role !== "admin" && actor.uid !== old.ownerId) next.ownerId = old.ownerId;
        return next;
      };

      if (scope === "all") {
        let p = { ...patch };
        if (old.recurrence && occ && occ !== old.date) {
          // Dates in the patch are relative to the occurrence: move the series by the same amount.
          const offset = diffDays(old.date, occ);
          p = { ...p, ...(p.date ? { date: addDaysTo(p.date, -offset) } : {}), ...(p.endDate ? { endDate: addDaysTo(p.endDate, -offset) } : {}), ...(p.dueDate ? { dueDate: addDaysTo(p.dueDate, -offset) } : {}) };
        }
        const next = guard(validateCalendarDraft({ ...base, ...p }));
        const { doc, names } = await buildDoc(tx, actor, next, old);
        tx.set(itemRef(id), doc);
        writeClientView(tx, id, doc, names);
        addCalendarLog(tx, id, { uid: session.uid, name: session.name }, `${session.name} ${describeChange(old, next)}`);
        notices = assignmentNotices(id, next.title, old.assigneeIds, next, session);
        return;
      }

      // Split off a new doc for "one" / "following".
      const at = shiftFrom(base, diffDays(old.date, occ!));
      const next = guard(validateCalendarDraft({ ...at, ...patch, recurrence: scope === "one" ? null : patch.recurrence ?? old.recurrence, attachments: at.attachments }));
      const ref = db().collection("calendarItems").doc();
      // Transactions read everything before the first write.
      const { doc, names } = await buildDoc(tx, actor, next, { ...old, exdates: [], approval: { required: next.approvalRequired, status: "none" } });
      const oldNames = await staffNames(old.assigneeIds, tx);
      tx.set(ref, { ...doc, seriesId: old.seriesId ?? id, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp(), exdates: [] });
      writeClientView(tx, ref.id, doc, names);
      addCalendarLog(tx, ref.id, { uid: session.uid, name: session.name }, `${session.name} ${scope === "one" ? "changed this occurrence" : "changed this and following occurrences"}`);
      const updated: Omit<CalendarItem, "id"> = scope === "one"
        ? { ...old, exdates: [...new Set([...(old.exdates ?? []), occ!])] }
        : { ...old, recurrence: { ...old.recurrence!, until: addDaysTo(occ!, -1) } };
      tx.update(itemRef(id), scope === "one" ? { exdates: updated.exdates, updatedAt: FieldValue.serverTimestamp() } : { recurrence: updated.recurrence, updatedAt: FieldValue.serverTimestamp() });
      writeClientView(tx, id, updated, oldNames);
      resultId = ref.id;
      notices = assignmentNotices(ref.id, next.title, old.assigneeIds, next, session);
    });
    await sendCalendarNotifications(notices);
    return { ok: true, data: { id: resultId } };
  } catch (e) { return fail(e); }
}

/** Status changes (board drag, status menu). Applies to the whole series for recurring items. */
export async function setCalendarStatus(id: string, status: string): Promise<ActionResult> {
  try {
    const { session, actor } = await staffActor();
    if (!ID.test(id) || typeof status !== "string") throw new Error("Invalid request.");
    await db().runTransaction(async (tx) => {
      const old = asItem(await tx.get(itemRef(id)));
      const leads = actor.role === "employee" && old.projectId ? await ledProjects(actor.uid, [old.projectId], tx) : new Set<string>();
      if (!canChangeStatus(actor, old, leads)) throw new Error("You can't change the status of this item.");
      if (old.status === status) return;
      const next = validateCalendarDraft({ ...draftOf(old), status });
      const names = await staffNames(old.assigneeIds, tx);
      const doc = { ...old, status: next.status };
      tx.update(itemRef(id), { status: next.status, updatedAt: FieldValue.serverTimestamp() });
      writeClientView(tx, id, doc, names);
      addCalendarLog(tx, id, { uid: session.uid, name: session.name }, `${session.name} moved this to ${statusDef(old.team, status).label}`, "system", !!old.clientVisible);
    });
    return { ok: true };
  } catch (e) { return fail(e); }
}

/* ---------------- delete / duplicate ---------------- */

export async function deleteCalendarItem(id: string, opts: ScopeOpts = {}): Promise<ActionResult> {
  try {
    const { session, actor } = await staffActor();
    if (!ID.test(id)) throw new Error("Invalid request.");
    if (opts.occurrence !== undefined && !isDate(opts.occurrence)) throw new Error("Invalid occurrence.");
    const old = asItem(await itemRef(id).get());
    if (!canDeleteItem(actor, old)) throw new Error("Only the owner or an admin can delete this item.");
    const occ = opts.occurrence;
    if (old.recurrence && occ && opts.scope && opts.scope !== "all" && !(opts.scope === "following" && occ <= old.date)) {
      const names = await staffNames(old.assigneeIds);
      const batch = db().batch();
      if (opts.scope === "one") {
        const exdates = [...new Set([...(old.exdates ?? []), occ])];
        batch.update(itemRef(id), { exdates, updatedAt: FieldValue.serverTimestamp() });
        writeClientView(batch, id, { ...old, exdates }, names);
        addCalendarLog(batch, id, { uid: session.uid, name: session.name }, `${session.name} removed the ${occ} occurrence`);
      } else {
        const recurrence = { ...old.recurrence, until: addDaysTo(occ, -1) };
        batch.update(itemRef(id), { recurrence, updatedAt: FieldValue.serverTimestamp() });
        writeClientView(batch, id, { ...old, recurrence }, names);
        addCalendarLog(batch, id, { uid: session.uid, name: session.name }, `${session.name} ended the series before ${occ}`);
      }
      await batch.commit();
      return { ok: true };
    }
    await db().doc(`clientCalendar/${id}`).delete();
    await removeStoragePrefix(`calendar/${id}`).catch(() => {});
    await db().recursiveDelete(itemRef(id));
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function duplicateCalendarItem(id: string, date?: string): Promise<ActionResult<{ id: string }>> {
  try {
    await staffActor();
    const old = asItem(await itemRef(id).get());
    const d = draftOf(old);
    return createCalendarItem({
      ...d, title: `${d.title.slice(0, 132)} (copy)`, status: defaultStatus(d.team), attachments: [],
      ...(date && isDate(date) ? { date, endDate: d.endDate ? addDaysTo(d.endDate, diffDays(d.date, date)) : "", dueDate: d.dueDate ? addDaysTo(d.dueDate, diffDays(d.date, date)) : "" } : {}),
    });
  } catch (e) { return fail(e); }
}

/* ---------------- approvals ---------------- */

/** Staff: ask the linked client to approve. Makes the item client-visible. */
export async function requestClientApproval(id: string, note = ""): Promise<ActionResult> {
  try {
    const { session, actor } = await staffActor();
    if (typeof note !== "string" || note.length > 1000) throw new Error("Note: up to 1000 characters.");
    let clientId = "", title = "";
    await db().runTransaction(async (tx) => {
      const old = asItem(await tx.get(itemRef(id)));
      await assertCanEdit(actor, old, tx);
      if (!old.clientId) throw new Error("Link a client first.");
      const approval = { required: true, status: "pending" as const, byId: session.uid, byName: session.name, at: Timestamp.now() as never, note: note.trim() };
      const status = old.team === "creative" ? "client_approval" : old.status;
      const names = await staffNames(old.assigneeIds, tx);
      const doc = { ...old, approval, status, clientVisible: true, approvalRequired: true };
      tx.update(itemRef(id), { approval, status, clientVisible: true, approvalRequired: true, updatedAt: FieldValue.serverTimestamp() });
      writeClientView(tx, id, doc, names);
      addCalendarLog(tx, id, { uid: session.uid, name: session.name }, `${session.name} requested client approval${note.trim() ? `: ${note.trim()}` : ""}`, "approval", true);
      clientId = old.clientId; title = old.title;
    });
    await sendCalendarNotifications([{ uid: clientId, event: "approval_requested", title: "Waiting for your approval", body: title, itemId: id, key: `approval_${id}_${Date.now()}`, by: { uid: session.uid, name: session.name } }]);
    return { ok: true };
  } catch (e) { return fail(e); }
}

/** Client: approve or request changes on a pending item of theirs. */
export async function respondToApproval(id: string, decision: "approved" | "changes_requested", note = ""): Promise<ActionResult> {
  try {
    const session = await getSession();
    if (!session || session.role !== "client") throw new Error("Not authorised");
    if (!ID.test(id) || !["approved", "changes_requested"].includes(decision)) throw new Error("Invalid request.");
    if (typeof note !== "string" || note.length > 1000) throw new Error("Note: up to 1000 characters.");
    if (decision === "changes_requested" && !note.trim()) throw new Error("Tell the team what to change.");
    let ownerId = "", title = "";
    await db().runTransaction(async (tx) => {
      const old = asItem(await tx.get(itemRef(id)));
      if (old.clientId !== session.uid || !old.clientVisible) throw new Error("Calendar item not found.");
      if (old.approval?.status !== "pending") throw new Error("This item isn't waiting for your approval.");
      const approval = { required: true, status: decision, byId: session.uid, byName: session.name, at: Timestamp.now() as never, note: note.trim() };
      const status = old.team === "creative" ? (decision === "approved" ? "scheduled" : "in_production") : old.status;
      const names = await staffNames(old.assigneeIds, tx);
      tx.update(itemRef(id), { approval, status, updatedAt: FieldValue.serverTimestamp() });
      writeClientView(tx, id, { ...old, approval, status }, names);
      addCalendarLog(tx, id, { uid: session.uid, name: session.name },
        decision === "approved" ? `${session.name} approved this${note.trim() ? `: ${note.trim()}` : ""}` : `${session.name} requested changes: ${note.trim()}`, "approval", true);
      ownerId = old.ownerId; title = old.title;
    });
    await sendCalendarNotifications([{
      uid: ownerId, event: decision, title: decision === "approved" ? `${session.name} approved` : `${session.name} requested changes`,
      body: note.trim() ? `${title} · “${note.trim().slice(0, 120)}”` : title, itemId: id, key: `decision_${id}_${Date.now()}`, by: { uid: session.uid, name: session.name },
    }]);
    return { ok: true };
  } catch (e) { return fail(e); }
}

/* ---------------- files ---------------- */

export async function attachCalendarFiles(id: string, files: Attachment[]): Promise<ActionResult> {
  try {
    const session = await requireFileSession();
    if (session.role === "client") throw new Error("Not authorised");
    const actor = await calendarActor(session);
    if (!Array.isArray(files) || !files.length || files.length > 10) throw new Error("Choose up to ten files.");
    const records: Attachment[] = [];
    for (const file of files) {
      const path = parseFilePath(file.path);
      if (path.calendarId !== id || path.uid !== session.uid) throw new Error("Invalid file owner.");
      validateUpload({ calendarItemId: id, fileName: file.name, mime: file.mime, size: file.size });
      const { data, error } = await chatStorage().info(file.path);
      if (error || !data || data.size !== file.size || data.contentType !== file.mime) throw new Error("Uploaded file does not match its metadata.");
      const rec: Attachment = { kind: file.mime.startsWith("image/") ? "image" : "file", path: file.path, name: file.name.slice(0, 200), size: file.size, mime: file.mime };
      for (const key of ["width", "height", "pages"] as const) if (file[key] !== undefined) {
        if (!Number.isSafeInteger(file[key]) || file[key]! < 0) throw new Error("Invalid file dimensions.");
        rec[key] = file[key];
      }
      if (file.blur && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(file.blur) && file.blur.length <= 4000) rec.blur = file.blur;
      records.push(rec);
    }
    await db().runTransaction(async (tx) => {
      const old = asItem(await tx.get(itemRef(id)));
      await assertCanEdit(actor, old, tx);
      const attachments = [...(old.attachments ?? []), ...records];
      if (attachments.length > 30) throw new Error("Up to 30 files per item.");
      const names = await staffNames(old.assigneeIds, tx);
      tx.update(itemRef(id), { attachments, updatedAt: FieldValue.serverTimestamp() });
      writeClientView(tx, id, { ...old, attachments }, names);
      addCalendarLog(tx, id, { uid: session.uid, name: session.name }, `${session.name} added ${records.length} file${records.length === 1 ? "" : "s"}`);
    });
    return { ok: true };
  } catch (e) { return fail(e); }
}

/* ---------------- comments → notifications ---------------- */

/**
 * Comments are written by the browser (rules check author, size and time). Afterwards the
 * author calls this so @mentioned people — and, for client comments, the owner and
 * assignees — get a notification. Re-calling it never duplicates a notification.
 */
export async function notifyCalendarComment(itemId: string, commentId: string): Promise<ActionResult<{ sent: number }>> {
  try {
    const session = await getSession();
    if (!session) throw new Error("Not authorised");
    if (!ID.test(itemId) || !ID.test(commentId)) throw new Error("Invalid request.");
    const [itemSnap, c] = await Promise.all([itemRef(itemId).get(), db().doc(`calendarItems/${itemId}/comments/${commentId}`).get()]);
    const item = asItem(itemSnap);
    if (!c.exists || c.get("byId") !== session.uid || c.get("kind") !== "comment") throw new Error("Comment not found.");
    if (Date.now() - ((c.get("at") as Timestamp | undefined)?.toMillis() ?? 0) > 10 * 60_000) return { ok: true, data: { sent: 0 } };
    const text = String(c.get("text") ?? "");
    const by = { uid: session.uid, name: session.name };
    const list: NotifyInput[] = [];
    if (session.role === "client") {
      if (item.clientId !== session.uid || !item.clientVisible) throw new Error("Not authorised");
      for (const uid of new Set([item.ownerId, ...item.assigneeIds])) {
        list.push({ uid, event: "comment", title: `${session.name} commented`, body: `${item.title}: ${text.slice(0, 140)}`, itemId, key: `comment_${commentId}`, by });
      }
    } else {
      const mentions = ((c.get("mentions") as string[] | undefined) ?? []).filter((u) => ID.test(u)).slice(0, 20);
      const staff = mentions.length ? await db().getAll(...mentions.map((u) => db().doc(`users/${u}`))) : [];
      for (const s of staff) {
        if (s.exists && ["admin", "employee"].includes(s.get("role"))) {
          list.push({ uid: s.id, event: "mention", title: `${session.name.split(" ")[0]} mentioned you`, body: `${item.title}: ${text.slice(0, 140)}`, itemId, key: `mention_${commentId}`, by });
        }
      }
      if (c.get("clientVisible") === true && item.clientId && item.clientVisible) {
        list.push({ uid: item.clientId, event: "comment", title: `${session.name.split(" ")[0]} replied`, body: `${item.title}: ${text.slice(0, 140)}`, itemId, key: `comment_${commentId}`, by });
      }
    }
    const sent = await sendCalendarNotifications(list, { onlyNew: true });
    return { ok: true, data: { sent } };
  } catch (e) { return fail(e); }
}

/* ---------------- admin settings ---------------- */

/** Give a person one or both calendar teams (empty = follow their job role). */
export async function setUserTeams(uid: string, teams: CalendarTeam[]): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!ID.test(uid) || !Array.isArray(teams) || teams.some((t) => !(CALENDAR_TEAMS as readonly string[]).includes(t))) throw new Error("Invalid teams.");
    const ref = db().doc(`users/${uid}`);
    const snap = await ref.get();
    if (!snap.exists || snap.get("role") === "client") throw new Error("Team member not found.");
    await ref.update({ teams: teams.length ? [...new Set(teams)] : FieldValue.delete() });
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function saveCalendarSettings(input: CalendarSettings): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!input || typeof input.showPublicHolidays !== "boolean" || !Array.isArray(input.holidays) || input.holidays.length > 200) throw new Error("Invalid settings.");
    const holidays: Holiday[] = input.holidays.map((h) => {
      const name = typeof h?.name === "string" ? h.name.trim() : "";
      if (!isDate(h?.date) || !name || name.length > 80) throw new Error("Each holiday needs a date and a name (up to 80 characters).");
      return { date: h.date, name };
    }).sort((a, b) => a.date.localeCompare(b.date));
    await db().doc("settings/calendar").set({ holidays, showPublicHolidays: input.showPublicHolidays });
    return { ok: true };
  } catch (e) { return fail(e); }
}

