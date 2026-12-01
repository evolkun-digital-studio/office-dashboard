"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useActivity } from "@/components/activity/ActivityProvider";
import { useSession } from "@/components/auth/SessionProvider";
import { useInboxData } from "@/components/chat/InboxProvider";
import { PersonAvatar } from "@/components/chat/People";
import { useNow } from "@/components/ui/bits";
import { IconBell, IconBriefcase, IconChat } from "@/components/ui/icons";
import { clearedTime, isUnread } from "@/lib/chat";
import { useDoc, useRoomMessagesRange } from "@/lib/firebase/hooks";
import { localDate, tsMillis } from "@/lib/utils";
import type { AppUser, Client, PersonLite } from "@/types";
import { ClientProjectCards } from "@/components/projects/ProjectExtras";
import { ClientApprovalCard } from "@/components/calendar/ClientCalendar";
import { HomeScaffold } from "./HomeScaffold";
import { clock, QuickBox, timePill, type AgendaItem } from "./HomeParts";

const NO_PEOPLE = new Map<string, AppUser>();

export function ClientHome() {
  const { uid, profile } = useSession();
  const { byId } = useInboxData();
  const { unreadCount: activity } = useActivity();
  const now = useNow(30_000);
  const cid = `client_${uid}`;
  const room = byId.get(cid);
  const { data: client } = useDoc<Client>(`clients/${uid}`);
  const [range] = useState(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 1);
    return { start, end: new Date(Date.now() + 86_400_000) };
  });
  const { data: msgs, loading } = useRoomMessagesRange(cid, range.start, range.end);

  const members = useMemo(
    () =>
      Object.entries(room?.memberInfo ?? {})
        .filter(([id]) => id !== uid)
        .map(([id, m]) => ({ id, ...m }))
        .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "employee" ? -1 : 1)),
    [room?.memberInfo, uid],
  );
  const candidates: PersonLite[] = members.map((m) => ({ id: m.id, name: m.name, role: m.role, photo: m.photo, avatarTint: m.avatarTint }));

  const today = localDate(new Date(now));
  const { todayItems, earlier } = useMemo(() => {
    const todayItems: AgendaItem[] = [];
    const earlier: AgendaItem[] = [];
    if (!room) return { todayItems, earlier };
    const cleared = clearedTime(room, uid);
    const lastRead = tsMillis(room.lastRead?.[uid]);
    const list = msgs
      .filter((m) => m.senderId !== uid && !m.deleted && !m.system && !m.hiddenFor?.includes(uid) && tsMillis(m.createdAt) > cleared)
      .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
    for (const m of list) {
      const at = tsMillis(m.createdAt);
      const info = room.memberInfo?.[m.senderId];
      const text = m.text || (m.attachments?.length ? `${m.attachments.length} attachment${m.attachments.length === 1 ? "" : "s"}` : "");
      const unread = at > lastRead;
      const item: AgendaItem = {
        id: `message:${m.id}`,
        kind: "message",
        conversation: room,
        messageId: m.id,
        text,
        title: text.replace(/\s+/g, " ").slice(0, 90) || "Message",
        at,
        group: localDate(new Date(at)) === today ? "today" : "earlier",
        when: `${(info?.name ?? m.senderName).split(" ")[0]} · ${clock(at)}`,
        pill: timePill(at, now) ?? (unread ? { label: "New", tone: "soon" } : undefined),
        bar: unread ? "brand" : "green",
        icon: <IconChat size={18} />,
        person: info ? { ...info, id: m.senderId } : { name: m.senderName, role: m.senderRole },
        from: "Project chat",
      };
      (item.group === "today" ? todayItems : earlier).push(item);
    }
    return { todayItems, earlier };
  }, [msgs, room, uid, today, now]);

  const unread = room && isUnread(room, uid) ? 1 : 0;
  const unreadMsgs = todayItems.concat(earlier).filter((i) => i.pill?.label === "New" || i.pill?.tone === "now").length;

  return (
    <>
    <ClientApprovalCard />
    <HomeScaffold
      name={profile?.name}
      left={loading ? null : unreadMsgs}
      quickBox={<QuickBox candidates={candidates} roomId={cid} roomLabel={client?.projectName ?? "your project team"} />}
      suggested={[
        {
          key: "msg",
          icon: <IconChat size={20} />,
          label: "Messages",
          detail: unread ? `${unreadMsgs || 1} unread from your team` : "You’re up to date",
          href: "/client/chat",
        },
        { key: "act", icon: <IconBell size={20} />, label: "Activity", detail: `${activity} unread ${activity === 1 ? "notification" : "notifications"}`, href: "/client/activity" },
      ]}
      groups={[
        { key: "today", label: "Today", items: todayItems },
        { key: "yesterday", label: "Yesterday", items: earlier, defaultOpen: todayItems.length === 0 },
      ]}
      upcoming={[]}
      agendaOpenHref="/client/chat"
      agendaEmpty="No new messages from your team today."
      people={NO_PEOPLE}
      tasks={[]}
      clients={client ? [client] : []}
      placeholder="Select a message to read it and reply here."
      extraLeft={
        <><ClientProjectCards /><section className="card mt-6 p-4 sm:p-5" aria-labelledby="project-h">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-strong">
              <IconBriefcase size={18} />
            </span>
            <h2 id="project-h" className="card-title flex-1 truncate">
              {client?.projectName ?? "Your project"}
            </h2>
            <Link href="/client/chat" className="btn btn-sm">
              Open chat
            </Link>
          </div>
          {client?.company && <p className="meta -mt-1 mb-3">{client.company}</p>}
          {client?.brief ? <p className="whitespace-pre-wrap text-[14px] text-muted">{client.brief}</p> : <p className="meta">No brief yet.</p>}
          <p className="mb-2 mt-4 text-[12.5px] font-medium text-muted">Your team</p>
          {members.length ? (
            <ul className="flex flex-wrap gap-2">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-2 rounded-full border border-line py-1 pl-1 pr-3 text-[13.5px]">
                  <PersonAvatar person={m} size={24} />
                  <span className="font-medium">{m.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">The office admin will reply in your chat.</p>
          )}
        </section></>
      }
    />
    </>
  );
}
