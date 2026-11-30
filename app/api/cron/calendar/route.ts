import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { activeAdminIds, sendCalendarNotifications, type NotifyInput } from "@/lib/admin/calendar-store";
import { adminDb } from "@/lib/firebase/admin";
import { addDaysTo, expand, isClosed, istToday, type CalendarItem } from "@/lib/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Vercel Cron sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set. */
function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Daily at 09:30 IST (04:00 UTC):
 *  - assignees: items due tomorrow, and items publishing / releasing today;
 *  - admins: items that became overdue (due date passed, not Published/Deployed/Released).
 * Each reminder has a fixed id, so re-running the job never duplicates one.
 */
async function run(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = adminDb();
  const today = istToday();
  const tomorrow = addDaysTo(today, 1);
  const col = db.collection("calendarItems");
  const [dueTomorrow, startingToday, recurring, overdue] = await Promise.all([
    col.where("dueDate", "==", tomorrow).get(),
    col.where("date", "==", today).get(),
    col.where("recurring", "==", true).get(),
    col.where("dueDate", ">=", addDaysTo(today, -30)).where("dueDate", "<", today).get(),
  ]);
  const item = (d: FirebaseFirestore.QueryDocumentSnapshot) => ({ id: d.id, ...(d.data() as Omit<CalendarItem, "id">) });
  const list: NotifyInput[] = [];

  for (const i of dueTomorrow.docs.map(item)) {
    if (isClosed(i.status)) continue;
    for (const uid of i.assigneeIds ?? []) {
      list.push({ uid, event: "due_soon", title: "Due tomorrow", body: `${i.title} · production deadline ${i.dueDate}`, itemId: i.id, key: `due_${i.id}_${i.dueDate}` });
    }
  }
  const todays = new Map<string, CalendarItem>();
  startingToday.docs.map(item).filter((i) => !i.recurrence).forEach((i) => todays.set(i.id, i));
  recurring.docs.map(item).forEach((i) => { if (expand(i, today, today).some((o) => o.date === today)) todays.set(i.id, i); });
  for (const i of todays.values()) {
    if (isClosed(i.status) && !i.recurrence) continue;
    const verb = i.team === "creative" ? "Publishing today" : "Releasing today";
    for (const uid of i.assigneeIds ?? []) {
      list.push({ uid, event: "publish_today", title: verb, body: `${i.title}${i.time ? ` · ${i.time}` : ""}`, itemId: i.id, key: `today_${i.id}_${today}` });
    }
  }
  const late = overdue.docs.map(item).filter((i) => !isClosed(i.status));
  if (late.length) {
    const admins = await activeAdminIds();
    for (const i of late) {
      for (const uid of admins) {
        list.push({ uid, event: "overdue", title: "Overdue", body: `${i.title} was due ${i.dueDate}`, itemId: i.id, key: `overdue_${i.id}_${i.dueDate}` });
      }
    }
  }
  const sent = await sendCalendarNotifications(list, { onlyNew: true });
  return NextResponse.json({ ok: true, today, candidates: list.length, sent });
}

export const GET = run;
export const POST = run;
