import "server-only";
import { FieldValue, type Transaction, type WriteBatch } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { sendPush } from "@/lib/admin/push-core";
import type { Session } from "@/lib/admin/session";
import {
  calendarHref,
  canEditItem,
  effectiveTeams,
  firstName,
  type CalActor,
  type CalendarItem,
  type CalendarNotification,
  type TeamTag,
} from "@/lib/calendar";
import type { Role } from "@/types";

/** The signed-in person as the calendar sees them: role + effective teams. */
export async function calendarActor(session: Session): Promise<CalActor> {
  if (session.role !== "employee") return { uid: session.uid, role: session.role, teams: session.role === "admin" ? ["creative", "development"] : [] };
  const db = adminDb();
  const user = await db.doc(`users/${session.uid}`).get();
  const jobRole = (user.get("jobRole") as string | undefined) ?? "";
  const roles = jobRole ? (await db.collection("jobRoles").where("name", "==", jobRole).limit(1).get()).docs.map((d) => ({ name: d.get("name") as string, team: d.get("team") as TeamTag | undefined })) : [];
  return { uid: session.uid, role: session.role, teams: effectiveTeams({ teams: user.get("teams"), jobRole }, roles) };
}

/** Project ids (from this set) that `uid` leads. */
export async function ledProjects(uid: string, projectIds: (string | undefined)[], tx?: Transaction): Promise<Set<string>> {
  const ids = [...new Set(projectIds.filter((x): x is string => !!x))];
  if (!ids.length) return new Set();
  const refs = ids.map((id) => adminDb().doc(`projects/${id}`));
  const snaps = tx ? await tx.getAll(...refs) : await adminDb().getAll(...refs);
  return new Set(snaps.filter((s) => s.exists && ((s.get("leadIds") as string[] | undefined) ?? []).includes(uid)).map((s) => s.id));
}

export async function assertCanEdit(actor: CalActor, item: CalendarItem, tx?: Transaction) {
  const leads = actor.role === "employee" && item.projectId ? await ledProjects(actor.uid, [item.projectId], tx) : new Set<string>();
  if (!canEditItem(actor, item, leads)) throw new Error("Only the owner, assignees, project leads or admins can edit this item.");
}

/** clientCalendar/{id}: the safe subset for the client (no assignee details, checklists or repo links). */
export function clientView(item: Omit<CalendarItem, "id">, names: Map<string, string>) {
  return {
    clientId: item.clientId, clientVisible: item.clientVisible, team: item.team, type: item.type, title: item.title,
    date: item.date, time: item.time ?? "", endDate: item.endDate ?? "", allDay: item.allDay, status: item.status,
    platforms: item.platforms ?? [], format: item.format ?? "", caption: item.caption ?? "", hashtags: item.hashtags ?? [],
    // Only images are previews; documents stay internal.
    attachments: (item.attachments ?? []).filter((a) => a.kind === "image"),
    approval: { required: !!item.approval?.required, status: item.approval?.status ?? "none", byName: item.approval?.byName ?? "", note: item.approval?.note ?? "", at: item.approval?.at ?? null },
    team_names: [...new Set(item.assignees.map((a) => firstName(names.get(a.uid) ?? "")).filter(Boolean))].slice(0, 8),
    projectName: item.projectName ?? "",
    recurrence: item.recurrence ?? null, exdates: item.exdates ?? [],
    updatedAt: FieldValue.serverTimestamp(),
  };
}

type Writer = Transaction | WriteBatch;

/** Keeps the client projection in step with the item (removed when no longer client-visible). */
export function writeClientView(w: Writer, id: string, item: Omit<CalendarItem, "id"> | null, names: Map<string, string>) {
  const ref = adminDb().doc(`clientCalendar/${id}`);
  if (item && item.clientId && item.clientVisible) (w as Transaction).set(ref, clientView(item, names));
  else (w as Transaction).delete(ref);
}

export async function staffNames(uids: string[], tx?: Transaction) {
  const ids = [...new Set(uids)].filter(Boolean);
  if (!ids.length) return new Map<string, string>();
  const refs = ids.map((id) => adminDb().doc(`users/${id}`));
  const snaps = tx ? await tx.getAll(...refs) : await adminDb().getAll(...refs);
  return new Map(snaps.filter((s) => s.exists).map((s) => [s.id, (s.get("name") as string) ?? ""]));
}

export function addCalendarLog(w: Writer, itemId: string, actor: { uid: string; name: string }, text: string, kind: "system" | "approval" = "system", clientVisible = false) {
  (w as Transaction).set(adminDb().collection(`calendarItems/${itemId}/comments`).doc(), {
    byId: actor.uid, byName: actor.name, text: text.slice(0, 2000), kind, clientVisible, at: FieldValue.serverTimestamp(),
  });
}

export interface NotifyInput {
  uid: string;
  event: CalendarNotification["event"];
  title: string;
  body: string;
  itemId: string;
  /** Dedupe key: one notification per (uid, key). */
  key: string;
  by?: { uid: string; name: string };
}

/**
 * Writes notifications/{uid}_{key} (read by the Activity feed, with its sound) and sends a
 * best-effort web push. Skips inactive people. With `onlyNew`, existing notifications are kept.
 */
export async function sendCalendarNotifications(list: NotifyInput[], opts: { onlyNew?: boolean; push?: boolean } = {}) {
  const db = adminDb();
  const wanted = list.filter((n) => n.uid && n.uid !== n.by?.uid);
  if (!wanted.length) return 0;
  const users = await db.getAll(...[...new Set(wanted.map((n) => n.uid))].map((u) => db.doc(`users/${u}`)));
  const roleOf = new Map(users.filter((s) => s.exists && s.get("status") === "active").map((s) => [s.id, s.get("role") as Role]));
  let todo = wanted.filter((n) => roleOf.has(n.uid));
  const idOf = (n: NotifyInput) => `${n.uid}_${n.key}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 300);
  if (opts.onlyNew && todo.length) {
    const existing = await db.getAll(...todo.map((n) => db.doc(`notifications/${idOf(n)}`)));
    const have = new Set(existing.filter((s) => s.exists).map((s) => s.id));
    todo = todo.filter((n) => !have.has(idOf(n)));
  }
  for (let i = 0; i < todo.length; i += 400) {
    const batch = db.batch();
    todo.slice(i, i + 400).forEach((n) =>
      batch.set(db.doc(`notifications/${idOf(n)}`), {
        uid: n.uid, kind: "calendar", event: n.event, title: n.title.slice(0, 200), body: n.body.slice(0, 300),
        href: calendarHref(roleOf.get(n.uid)!, n.itemId), itemId: n.itemId,
        ...(n.by ? { byId: n.by.uid, byName: n.by.name } : {}), at: FieldValue.serverTimestamp(),
      }),
    );
    await batch.commit();
  }
  if (opts.push !== false) {
    // Group identical messages so each person gets one push per event.
    const groups = new Map<string, NotifyInput[]>();
    todo.forEach((n) => {
      const key = JSON.stringify([n.title, n.body, n.itemId, n.key, roleOf.get(n.uid)]);
      groups.set(key, [...(groups.get(key) ?? []), n]);
    });
    for (const g of groups.values()) {
      await sendPush(g.map((n) => n.uid), { kind: "calendar", title: g[0].title, body: g[0].body, id: g[0].itemId, tag: `calendar:${g[0].key}`, url: calendarHref(roleOf.get(g[0].uid)!, g[0].itemId) });
    }
  }
  return todo.length;
}

/** Active admins (for overdue alerts). */
export async function activeAdminIds() {
  const snap = await adminDb().collection("users").where("role", "==", "admin").get();
  return snap.docs.filter((d) => d.get("status") === "active").map((d) => d.id);
}
