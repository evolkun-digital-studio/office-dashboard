"use client";

import { VirtualList } from "@/components/ui/VirtualList";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { ChatInfoPanel, PresenceLine, type InfoMember } from "@/components/chat/ChatInfoPanel";
import { useInbox, useInboxData } from "@/components/chat/InboxProvider";
import { ChatThread } from "@/components/chat/ChatThread";
import { MessageTicks } from "@/components/chat/MessageTicks";
import { messageReceipt } from "@/lib/chat-status";
import { PersonAvatar, ProfileCard } from "@/components/chat/People";
import { NewGroup } from "./NewGroup";
import { GroupAvatar, GroupSettings } from "./GroupSettings";
import { useCreateIntent } from "@/components/layout/nav";
import { SharedMedia } from "@/components/chat/SharedMedia";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { useNow } from "@/components/ui/bits";
import { dmId, dmPartner, hasUnreadMention, isClearedForMe, isUnread, mentionTime, TEAM_ID } from "@/lib/chat";
import { useStaff } from "@/lib/firebase/hooks";
import { isOnline, timeAgo, tsMillis } from "@/lib/utils";
import type { AppUser, Conversation, PersonLite } from "@/types";

const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

/** Team chat: the shared room, 1:1 chats with anyone, and client rooms. Full-window, like WhatsApp Web. */
export function ChatView() {
  const { uid, role } = useSession();
  const { conversations, byId } = useInbox();
  const { isMuted } = usePrefs();
  const { data: staff } = useStaff();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("c");
  const [profileId, setProfileId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [newGroup, setNewGroup] = useState(false);
  const [showArchivedGroups, setShowArchivedGroups] = useState(false);
  useCreateIntent("group", () => setNewGroup(true));
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "mentions">("all");
  const search = useRef<HTMLInputElement>(null);
  const now = Date.now();

  const people = useMemo(() => new Map(staff.map((p) => [p.id, p])), [staff]);
  /** Name/avatar directory for threads (staff; client rooms add their memberInfo). */
  const directoryLite = useMemo(
    () =>
      new Map<string, PersonLite>(
        staff
          .filter((p) => p.status !== "removed")
          .map((p) => [
            p.id,
            { id: p.id, name: p.name, role: p.role, photo: p.photoThumb ?? p.photo, avatarTint: p.avatarTint, jobRole: p.jobRole },
          ]),
      ),
    [staff],
  );
  const activeStaff = useMemo(() => staff.filter((p) => p.status === "active"), [staff]);
  const mentionRooms = useMemo(
    () =>
      conversations
        .filter((c) => c.type !== "direct" && mentionTime(c, uid) > 0)
        .sort((a, b) => mentionTime(b, uid) - mentionTime(a, uid)),
    [conversations, uid],
  );
  const open = (id: string | null) => router.replace(id ? `${pathname}?c=${encodeURIComponent(id)}` : pathname);
  const message = (p: AppUser) => {
    setProfileId(null);
    open(dmId(uid, p.id));
  };

  const groups = conversations.filter((c) => c.id.startsWith("group_") && c.members.includes(uid) && (showArchivedGroups || !c.archived)
    && (!q || `${c.name} ${c.description}`.toLowerCase().includes(q.toLowerCase())));
  const team = byId.get(TEAM_ID);
  const clientRooms = conversations
    .filter((c) => c.type === "client" && (role === "admin" || c.members.includes(uid)))
    .filter((c) => !q || roomTitle(c).toLowerCase().includes(q.toLowerCase()));

  // Everyone on the team, most recent 1:1 first.
  const directory = useMemo(() => {
    const s = q.trim().toLowerCase();
    return staff
      .filter((p) => p.id !== uid && p.status === "active")
      .filter((p) => !s || `${p.name} ${p.jobRole}`.toLowerCase().includes(s))
      .map((p) => {
        // A chat I cleared or deleted shows like a fresh one: no preview, no badge, not in recents.
        const c = byId.get(dmId(uid, p.id));
        return { person: p, convo: c && !isClearedForMe(c, uid) ? c : undefined };
      })
      .sort(
        (a, b) =>
          tsMillis(b.convo?.lastMessageAt) - tsMillis(a.convo?.lastMessageAt) ||
          a.person.name.localeCompare(b.person.name),
      );
  }, [staff, uid, byId, q]);

  /** The sidebar's rows, top to bottom (for ↑/↓). */
  const order = useMemo(
    () =>
      filter === "mentions"
        ? mentionRooms.map((c) => c.id)
        : [...(!q ? [TEAM_ID] : []), ...groups.map((c) => c.id), ...clientRooms.map((c) => c.id), ...directory.map((d) => dmId(uid, d.person.id))],
    [filter, mentionRooms, q, groups, clientRooms, directory, uid],
  );

  // Close the info panel when switching conversations.
  useEffect(() => setInfoOpen(false), [selected]);

  // Keyboard (Ctrl/Cmd+K is the global search): Esc closes panels, ↑/↓ move through conversations.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.activeElement === search.current && q) {
          setQ("");
          return;
        }
        if (infoOpen) setInfoOpen(false);
        return;
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.altKey && !e.metaKey && !e.ctrlKey) {
        const fromSearch = document.activeElement === search.current;
        if (!fromSearch && isEditable(e.target)) return;
        if ((e.target as HTMLElement | null)?.closest?.("[role=log],[role=dialog],[role=menu]")) return;
        if (!order.length) return;
        e.preventDefault();
        const i = selected ? order.indexOf(selected) : -1;
        const next = e.key === "ArrowDown" ? Math.min(order.length - 1, i + 1) : Math.max(0, i === -1 ? 0 : i - 1);
        open(order[next]);
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row="${order[next]}"]`)?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, selected, infoOpen, q]);

  const toggleInfo = () => setInfoOpen((v) => !v);
  const media = (cid: string) => <SharedMedia conversationId={cid} conversation={byId.get(cid)} />;

  // ----- thread + info panel for the current selection -----
  let thread: React.ReactNode = null;
  let info: React.ReactNode = null;
  if (selected === TEAM_ID) {
    thread = (
      <ChatThread
        conversationId={TEAM_ID}
        conversation={team}
        title="Team"
        subtitle={`Everyone in the office · ${activeStaff.length} people`}
        headerAvatar={<RoomBadge />}
        onHeaderClick={toggleInfo}
        infoOpen={infoOpen}
        onBack={() => open(null)}
        onProfile={setProfileId}
        people={directoryLite}
      />
    );
    info = (
      <ChatInfoPanel
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        conversationId={TEAM_ID}
        heading="Group info"
        avatar={<RoomBadge size={88} />}
        title="Team"
        subtitle={`Group · ${activeStaff.length} people`}
        about={<p className="text-[14px] text-muted">Everyone in the office: admins and team members.</p>}
        members={activeStaff.map((p) => ({ ...lite(p), online: isOnline(p, now) }))}
        media={media(TEAM_ID)}
        onMemberClick={setProfileId}
      />
    );
  } else if (selected?.startsWith("group_")) {
    const room = byId.get(selected);
    if (room && room.members.includes(uid)) {
      thread = <ChatThread conversationId={selected} conversation={room} title={room.name || "Group"}
        subtitle={`${room.members.length} members${room.archived ? " · Archived" : ""}`} headerAvatar={<GroupAvatar room={room} />}
        onHeaderClick={toggleInfo} infoOpen={infoOpen} onBack={() => open(null)} onProfile={setProfileId} people={directoryLite} />;
      info = infoOpen ? <GroupSettings key={selected} room={room} onClose={() => setInfoOpen(false)} onLeft={() => { setInfoOpen(false); open(null); }} /> : null;
    }
  } else if (selected?.startsWith("dm_")) {
    const partner = people.get(dmPartner(selected, uid) ?? "");
    if (partner) {
      const on = isOnline(partner, now);
      const seen = partner.lastSeen ? timeAgo(partner.lastSeen, now) : null;
      thread = (
        <ChatThread
          conversationId={selected}
          conversation={byId.get(selected)}
          newDirectWith={partner}
          title={partner.name}
          subtitle={<ChatPresence person={partner} prefix />}
          headerAvatar={<OnlineAvatar person={partner} size={36} />}
          onHeaderClick={toggleInfo}
          infoOpen={infoOpen}
          onBack={() => open(null)}
          onChatDeleted={() => open(null)}
          onProfile={setProfileId}
          people={directoryLite}
          emptyText={`This is the start of your private chat with ${partner.name.split(" ")[0]}.`}
        />
      );
      info = (
        <ChatInfoPanel
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          conversationId={selected}
          heading="Contact info"
          avatar={<PersonAvatar person={partner} size={96} ring />}
          title={partner.name}
          subtitle={
            <span className="flex flex-col items-center gap-1">
              <span>
                {partner.role === "admin" ? "Administrator" : partner.jobRole}
                {partner.pronouns ? ` · ${partner.pronouns}` : ""}
              </span>
              <ChatPresence person={partner} />
            </span>
          }
          about={<PersonAbout person={partner} />}
          media={media(selected)}
        />
      );
    }
  } else if (selected?.startsWith("client_")) {
    const room = byId.get(selected);
    if (room) {
      const teamNames = Object.entries(room.memberInfo ?? {})
        .filter(([id, m]) => m.role === "employee" && id !== uid)
        .map(([, m]) => m.name.split(" ")[0]);
      const client = room.memberInfo?.[room.clientId ?? ""];
      thread = (
        <ChatThread
          conversationId={selected}
          conversation={room}
          title={roomTitle(room)}
          subtitle={`Client chat · ${teamNames.length ? `with ${teamNames.join(", ")}` : "no team members added yet"}`}
          headerAvatar={<PersonAvatar person={client} name={clientName(room)} role="client" size={36} />}
          onHeaderClick={toggleInfo}
          infoOpen={infoOpen}
          onBack={() => open(null)}
          onProfile={setProfileId}
          people={directoryLite}
          headerRight={
            role === "admin" ? (
              <Link href={`/admin/clients?client=${room.clientId}`} className="btn btn-sm hidden shrink-0 sm:inline-flex">
                Manage access
              </Link>
            ) : null
          }
          emptyText="No messages with this client yet."
        />
      );
      const members: InfoMember[] = Object.entries(room.memberInfo ?? {})
        .map(([id, m]) => {
          const p = people.get(id);
          return { ...(p ? lite(p) : { id, ...m }), online: p ? isOnline(p, now) : undefined };
        })
        .sort((a, b) => (a.role === "client" ? -1 : b.role === "client" ? 1 : a.name.localeCompare(b.name)));
      info = (
        <ChatInfoPanel
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          conversationId={selected}
          heading="Group info"
          avatar={<PersonAvatar person={client} name={clientName(room)} role="client" size={88} ring />}
          title={roomTitle(room)}
          subtitle="Client chat"
          members={members}
          media={media(selected)}
          onMemberClick={setProfileId}
          extra={
            role === "admin" ? (
              <Link href={`/admin/clients?client=${room.clientId}`} className="btn btn-sm w-full">
                Manage who can chat
              </Link>
            ) : null
          }
        />
      );
    }
  }

  const rowProps = (c: Conversation) => ({
    preview: c.lastMessage && !isClearedForMe(c, uid) ? previewOf(c, people, uid) : "",
    time: isClearedForMe(c, uid) ? undefined : c.lastMessageAt,
    unread: selected !== c.id && isUnread(c, uid),
    mention: selected !== c.id && hasUnreadMention(c, uid),
    muted: isMuted(c.id),
  });

  return (
    <>
      <div className="relative grid h-full min-h-0 flex-1 overflow-hidden bg-surface md:grid-cols-[clamp(320px,30%,420px)_minmax(0,1fr)]">
        {/* ----- sidebar ----- */}
        <aside className={`min-h-0 flex-col border-line md:flex md:border-r ${thread ? "hidden" : "flex"}`} aria-label="Conversations">
          <div className="shrink-0 space-y-2.5 border-b border-line p-3">
            <div className="relative">
              <input
                ref={search}
                className="input h-9"
                placeholder="Search people and rooms"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search conversations"
              />
            </div>
            <div role="tablist" aria-label="Filter conversations" className="flex gap-1">
              {(["all", "mentions"] as const).map((f) => {
                const unread =
                  f === "mentions" ? mentionRooms.filter((c) => c.id !== selected && hasUnreadMention(c, uid)).length : 0;
                return (
                  <button
                    key={f}
                    role="tab"
                    aria-selected={filter === f}
                    onClick={() => setFilter(f)}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12.5px] transition-colors duration-200 ${
                      filter === f ? "bg-accent-bg text-accent" : "text-muted hover:bg-hover hover:text-fg"
                    }`}
                  >
                    {f === "all" ? "All" : "Mentions"}
                    {unread > 0 && (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-accent px-1 text-[10px] leading-none text-accent">
                        @
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
            {filter === "mentions" && (
              <Section label="Mentions">
                {mentionRooms.length === 0 && <p className="meta px-4 py-3">No one has mentioned you yet.</p>}
                <VirtualList items={mentionRooms} itemKey={c => c.id} activeKey={selected}>{c => (
                  <Row
                    key={c.id}
                    id={c.id}
                    active={selected === c.id}
                    onClick={() => open(c.id)}
                    avatar={
                      c.id === TEAM_ID ? (
                        <RoomBadge />
                      ) : c.id.startsWith("group_") ? <GroupAvatar room={c} /> : (
                        <PersonAvatar person={c.memberInfo?.[c.clientId ?? ""]} name={clientName(c)} role="client" size={36} />
                      )
                    }
                    title={c.id === TEAM_ID ? "Team" : c.id.startsWith("group_") ? c.name || "Group" : roomTitle(c)}

                    {...rowProps(c)}
                  />
                )}</VirtualList>
              </Section>
            )}
            {filter === "all" && !q && (
              <Section label="Group">
                <Row
                  id={TEAM_ID}
                  active={selected === TEAM_ID}
                  onClick={() => open(TEAM_ID)}
                  avatar={<RoomBadge />}
                  title="Team"

                  {...(team ? rowProps(team) : { preview: "", unread: false })}
                  preview={team && team.lastMessage && !isClearedForMe(team, uid) ? previewOf(team, people, uid) : "Everyone in the office"}
                />
              </Section>
            )}

            {filter === "all" && <Section label="Groups">
              <div className="flex items-center justify-between gap-2 px-4 py-2"><button className="text-xs text-brand-strong" onClick={() => setNewGroup(true)}>+ New group</button><button className="text-xs text-muted" onClick={() => setShowArchivedGroups(!showArchivedGroups)}>{showArchivedGroups ? "Hide archived" : "Show archived"}</button></div>
              <VirtualList items={groups} itemKey={c => c.id} activeKey={selected}>{c => <Row key={c.id} id={c.id} active={selected === c.id} onClick={() => open(c.id)} avatar={<GroupAvatar room={c} />} title={`${c.name || "Group"}${c.archived ? " · Archived" : ""}`} {...rowProps(c)} />}</VirtualList>
            </Section>}

            {filter === "all" && clientRooms.length > 0 && (
              <Section label="Clients">
                <VirtualList items={clientRooms} itemKey={c => c.id} activeKey={selected}>{c => (
                  <Row
                    key={c.id}
                    id={c.id}
                    active={selected === c.id}
                    onClick={() => open(c.id)}
                    avatar={<PersonAvatar person={c.memberInfo?.[c.clientId ?? ""]} name={clientName(c)} role="client" size={36} />}
                    title={roomTitle(c)}

                    {...rowProps(c)}
                  />
                )}</VirtualList>
              </Section>
            )}

            {filter === "all" && (
              <Section label="People">
                {directory.length === 0 && <p className="meta px-4 py-3">No one found.</p>}
                <VirtualList items={directory} itemKey={d => dmId(uid, d.person.id)} activeKey={selected}>{({ person, convo }) => {
                  const id = dmId(uid, person.id);
                  return (
                    <Row
                      key={person.id}
                      id={id}
                      active={selected === id}
                      onClick={() => open(id)}
                      avatar={
                        <span
                          role="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation();
                            setProfileId(person.id);
                          }}
                        >
                          <OnlineAvatar person={person} size={36} />
                        </span>
                      }
                      title={person.name}
                      preview={
                        convo?.lastMessage
                          ? `${convo.lastSenderId === uid ? "You: " : ""}${convo.lastMessage}`
                          : person.role === "admin"
                            ? "Administrator"
                            : person.jobRole
                      }
                      time={convo?.lastMessageAt}
                      unread={!!convo && selected !== convo.id && isUnread(convo, uid)}
                      muted={isMuted(id)}

                    />
                  );
                }}</VirtualList>
              </Section>
            )}
          </div>
        </aside>

        {/* ----- thread (+ info panel) ----- */}
        <section className={`relative min-h-0 min-w-0 ${thread ? "flex" : "hidden md:flex"}`}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {thread ?? (
              <div className="chat-pattern flex h-full flex-col items-center justify-center px-10 text-center">
                <p className="label mb-3">Chat</p>
                <p className="text-[15px]">Pick a conversation.</p>
                <p className="meta mt-1 max-w-sm">
                  Talk to everyone in Team, or pick anyone under People for a private chat. Press Ctrl K to search
                  everything, ↑ and ↓ to move between chats.
                </p>
              </div>
            )}
          </div>
          {info}
        </section>
      </div>

      {newGroup && <NewGroup onClose={() => setNewGroup(false)} onCreated={(id) => open(id)} />}
      <ProfileCard
        person={profileId ? people.get(profileId) ?? null : null}
        me={uid}
        onClose={() => setProfileId(null)}
        onMessage={message}
      />
    </>
  );
}

function lite(p: AppUser): PersonLite {
  return { id: p.id, name: p.name, role: p.role, photo: p.photoThumb ?? p.photo, avatarTint: p.avatarTint, jobRole: p.jobRole };
}

function RoomBadge({ size = 36 }: { size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[10px] bg-brand-50 font-semibold text-brand-strong"
      style={{ width: size, height: size, fontSize: Math.max(12, size * 0.36) }}
      aria-hidden
    >
      #
    </span>
  );
}

function PersonAbout({ person }: { person: AppUser }) {
  const skills = person.skills ?? [];
  if (!person.headline && !person.bio && !skills.length && !person.location) return <p className="meta">No bio yet.</p>;
  return (
    <div className="space-y-3">
      {person.headline && <p className="text-[14px]">{person.headline}</p>}
      {person.bio && <p className="whitespace-pre-wrap text-[14px] text-muted">{person.bio}</p>}
      {skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {skills.map((s) => (
            <span key={s} className="tag">
              {s}
            </span>
          ))}
        </div>
      )}
      {person.location && <p className="meta">{person.location}</p>}
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pt-4">
      <p className="label px-4 pb-1.5 text-[10.5px]">{label}</p>
      {children}
    </div>
  );
}

function Row(props: {
  id: string;
  active: boolean;
  onClick: () => void;
  avatar: React.ReactNode;
  title: string;
  preview: string;
  time?: Conversation["lastMessageAt"];
  unread: boolean;
  mention?: boolean;
  muted?: boolean;
}) {
  const { uid } = useSession();
  const { byId, receiptPeople } = useInboxData();
  const c = byId.get(props.id);
  const status = useMemo(() => c?.lastSenderId === uid && !isClearedForMe(c, uid) && c.lastMessage && c.lastMessage !== "This message was deleted" && props.preview
    ? messageReceipt(c, { senderId: uid, createdAt: c.lastMessageAt ?? null, pending: c.lastMessagePending }, receiptPeople).status : undefined,
    [c, uid, receiptPeople, props.preview]);
  return (
    <button
      data-row={props.id}
      onClick={props.onClick}
      aria-current={props.active ? "true" : undefined}
      className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors duration-200 focus-visible:-outline-offset-1 ${
        props.active ? "bg-accent-bg" : "hover:bg-hover"
      }`}
    >
      {props.avatar}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-[14px] ${props.active ? "text-accent" : ""} ${props.unread ? "font-medium" : ""}`}>
            {props.title}
          </span>
          {props.time && <span className="shrink-0 text-[11.5px] text-faint"><ChatTime time={props.time} /></span>}
        </span>
        <span className="flex items-center gap-2">
          <span className={`flex min-w-0 items-center gap-1 truncate text-[12.5px] ${props.unread ? "text-fg" : "text-muted"}`}>{status && <MessageTicks state={status} />}<span className="truncate">{props.preview}</span></span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {props.muted && <MutedIcon />}
            {props.mention ? (
              <span
                className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-none text-white dark:text-[#0f0f10]"
                aria-label="You were mentioned"
              >
                @
              </span>
            ) : (
              props.unread && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label="Unread" />
            )}
          </span>
        </span>
      </span>
    </button>
  );
}

function MutedIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-faint" fill="none" stroke="currentColor" strokeWidth="1.2" aria-label="Muted">
      <path d="M3 6h2.5L9 3v10l-3.5-3H3z" strokeLinejoin="round" />
      <path d="M11.5 6l3 4M14.5 6l-3 4" strokeLinecap="round" />
    </svg>
  );
}

export function clientName(c: Conversation) {
  const id = c.clientId ?? "";
  return c.memberInfo?.[id]?.name ?? "Client";
}

function roomTitle(c: Conversation) {
  return c.title ? `${clientName(c)} — ${c.title}` : clientName(c);
}

function previewOf(c: Conversation, people: Map<string, AppUser>, me: string) {
  const who =
    c.lastSenderId === me
      ? "You"
      : (people.get(c.lastSenderId ?? "")?.name ?? c.memberInfo?.[c.lastSenderId ?? ""]?.name ?? "").split(" ")[0];
  return who ? `${who}: ${c.lastMessage}` : c.lastMessage ?? "";
}

function shortTime(ts: NonNullable<Conversation["lastMessageAt"]>, now: number) {
  const d = ts.toDate();
  if (now - d.getTime() < 86_400_000 && new Date(now).getDate() === d.getDate()) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

const ChatTime = memo(function ChatTime({ time }: { time: NonNullable<Conversation["lastMessageAt"]> }) {
  const now = useNow();
  return <>{shortTime(time, now)}</>;
});
const OnlineAvatar = memo(function OnlineAvatar({ person, size }: { person: AppUser; size: number }) {
  const now = useNow();
  return <PersonAvatar person={person} size={size} online={isOnline(person, now)} />;
});
const ChatPresence = memo(function ChatPresence({ person, prefix }: { person: AppUser; prefix?: boolean }) {
  const now = useNow();
  const online = isOnline(person, now);
  const seen = person.lastSeen ? timeAgo(person.lastSeen, now) : null;
  return <>{prefix ? (person.role === "admin" ? "Administrator" : person.jobRole) + " · " : ""}{online ? "Online" : seen ? "Seen " + seen : "Offline"}</>;
});
