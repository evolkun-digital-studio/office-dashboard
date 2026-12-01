"use client";

import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useInboxData } from "@/components/chat/InboxProvider";
import { PersonAvatar } from "@/components/chat/People";
import { IconBriefcase, IconChat, IconHash, IconSearch, IconTasks } from "@/components/ui/icons";
import { clearedTime, dmId, dmPartner, TEAM_ID } from "@/lib/chat";
import { db } from "@/lib/firebase/client";
import { useAllTasks, useClients, useMyClients, useStaff, useTasksOf } from "@/lib/firebase/hooks";
import { formatDay, isOnline, tsMillis } from "@/lib/utils";
import type { Conversation, Message, PersonLite, Role } from "@/types";

/** Messages are searched in the most recent conversations only (Firestore has no full-text search). */
const MSG_ROOMS = 12;
const MSG_PER_ROOM = 60;
const CACHE_MS = 120_000;

interface Result {
  key: string;
  group: "People" | "Tasks" | "Clients" | "Conversations" | "Messages";
  title: string;
  sub?: string;
  icon: React.ReactNode;
  href: string;
}

let msgCache: { at: number; uid: string; rooms: { c: Conversation; msgs: Message[] }[] } | null = null;

export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <AnimatePresence>{open && <Palette onClose={onClose} />}</AnimatePresence>;
}

function Palette({ onClose }: { onClose: () => void }) {
  const { uid, role } = useSession();
  const router = useRouter();
  const { conversations } = useInboxData();
  const staff = useStaff(role !== "client");
  const allTasks = useAllTasks(role === "admin");
  const myTasks = useTasksOf(role === "employee" ? uid : null);
  const clients = useClientsFor(role, uid);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [rooms, setRooms] = useState<{ c: Conversation; msgs: Message[] }[]>(
    msgCache && msgCache.uid === uid && Date.now() - msgCache.at < CACHE_MS ? msgCache.rooms : [],
  );
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const base = role === "admin" ? "/admin" : role === "employee" ? "/dashboard" : "/client";
  const chatHref = (cid: string, mid?: string) =>
    role === "client"
      ? `/client/chat${mid ? `?m=${encodeURIComponent(mid)}` : ""}`
      : `${base}/chat?c=${encodeURIComponent(cid)}${mid ? `&m=${encodeURIComponent(mid)}` : ""}`;

  useEffect(() => input.current?.focus(), []);

  // Load recent messages of my most recent rooms once the query is long enough.
  const needMsgs = q.trim().length >= 2;
  useEffect(() => {
    if (!needMsgs || rooms.length || loadingMsgs || !conversations.length) return;
    let alive = true;
    setLoadingMsgs(true);
    const recent = [...conversations].filter((c) => c.lastMessageAt).slice(0, MSG_ROOMS);
    Promise.all(
      recent.map(async (c) => {
        try {
          const snap = await getDocs(
            query(collection(db(), "conversations", c.id, "messages"), orderBy("createdAt", "desc"), limit(MSG_PER_ROOM)),
          );
          const cleared = clearedTime(c, uid);
          const msgs = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as Message)
            .filter((m) => !m.deleted && !m.system && !m.hiddenFor?.includes(uid) && tsMillis(m.createdAt) > cleared);
          return { c, msgs };
        } catch {
          return { c, msgs: [] };
        }
      }),
    ).then((r) => {
      if (!alive) return;
      msgCache = { at: Date.now(), uid, rooms: r };
      setRooms(r);
      setLoadingMsgs(false);
    });
    return () => {
      alive = false;
    };
  }, [needMsgs, rooms.length, loadingMsgs, conversations, uid]);

  const peopleById = useMemo(() => new Map(staff.data.map((p) => [p.id, p])), [staff.data]);

  const results = useMemo<Result[]>(() => {
    const s = q.trim().toLowerCase();
    const out: Result[] = [];
    const has = (...xs: (string | undefined)[]) => xs.some((x) => x?.toLowerCase().includes(s));
    const roomTitle = (c: Conversation) => {
      if (c.id === TEAM_ID) return "#Team";
      if (c.id.startsWith("group_")) return c.name || "Group";
      const partner = dmPartner(c.id, uid);
      if (partner) return peopleById.get(partner)?.name ?? c.memberInfo?.[partner]?.name ?? "Direct message";
      if (role === "client") return c.title || "Project chat";
      return [c.memberInfo?.[c.clientId ?? ""]?.name, c.title].filter(Boolean).join(" · ") || "Client chat";
    };

    // People
    if (role !== "client") {
      const now = Date.now();
      staff.data
        .filter((p) => p.status === "active" && p.id !== uid && (!s || has(p.name, p.jobRole, p.loginId)))
        .slice(0, s ? 6 : 4)
        .forEach((p) =>
          out.push({
            key: `p:${p.id}`,
            group: "People",
            title: p.name,
            sub: `${p.role === "admin" ? "Administrator" : p.jobRole}${isOnline(p, now) ? " · Online" : ""}`,
            icon: <PersonAvatar person={p} size={28} />,
            href: chatHref(dmId(uid, p.id)),
          }),
        );
    } else {
      const room = conversations.find((c) => c.type === "client");
      Object.entries(room?.memberInfo ?? {})
        .filter(([id, m]) => id !== uid && (!s || has(m.name)))
        .slice(0, 6)
        .forEach(([id, m]) =>
          out.push({
            key: `p:${id}`,
            group: "People",
            title: m.name,
            sub: m.role === "admin" ? "Administrator" : "Team",
            icon: <PersonAvatar person={m as PersonLite} size={28} />,
            href: "/client/chat",
          }),
        );
    }

    // Tasks
    const tasks = role === "admin" ? allTasks.data : myTasks.data;
    if (s)
      tasks
        .filter((t) => has(t.title, t.description))
        .slice(0, 6)
        .forEach((t) =>
          out.push({
            key: `t:${t.id}`,
            group: "Tasks",
            title: t.title,
            sub: [role === "admin" ? peopleById.get(t.assignedTo)?.name : null, t.dueDate ? `Due ${formatDay(t.dueDate)}` : null]
              .filter(Boolean)
              .join(" · "),
            icon: <IconBadge><IconTasks size={16} /></IconBadge>,
            href: `${base}?task=${encodeURIComponent(t.id)}`,
          }),
        );

    // Clients / projects
    if (s)
      clients
        .filter((c) => has(c.name, c.company, c.projectName))
        .slice(0, 5)
        .forEach((c) =>
          out.push({
            key: `c:${c.id}`,
            group: "Clients",
            title: c.projectName || c.name,
            sub: [c.name, c.company].filter(Boolean).join(" · "),
            icon: <IconBadge><IconBriefcase size={16} /></IconBadge>,
            href: role === "admin" ? `/admin/clients?client=${c.id}` : chatHref(`client_${c.id}`),
          }),
        );

    // Rooms
    if (s)
      conversations
        .filter((c) => c.type !== "direct" && has(roomTitle(c)))
        .slice(0, 4)
        .forEach((c) =>
          out.push({
            key: `r:${c.id}`,
            group: "Conversations",
            title: roomTitle(c),
            sub: c.lastMessage,
            icon: <IconBadge><IconHash size={16} /></IconBadge>,
            href: chatHref(c.id),
          }),
        );

    // Messages
    if (s.length >= 2) {
      const hits: { c: Conversation; m: Message }[] = [];
      for (const r of rooms) for (const m of r.msgs) if (m.text?.toLowerCase().includes(s)) hits.push({ c: r.c, m });
      hits
        .sort((a, b) => tsMillis(b.m.createdAt) - tsMillis(a.m.createdAt))
        .slice(0, 8)
        .forEach(({ c, m }) =>
          out.push({
            key: `m:${c.id}:${m.id}`,
            group: "Messages",
            title: m.text.replace(/\s+/g, " ").slice(0, 120),
            sub: `${m.senderId === uid ? "You" : m.senderName.split(" ")[0]} in ${roomTitle(c)}`,
            icon: <IconBadge><IconChat size={16} /></IconBadge>,
            href: chatHref(c.id, m.id),
          }),
        );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, staff.data, allTasks.data, myTasks.data, clients, conversations, rooms, role, uid, peopleById]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (r: Result | undefined) => {
    if (!r) return;
    onClose();
    router.push(r.href);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup = "";
  return (
    <motion.div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-[#0b1f38]/30 px-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-[2px] sm:pt-[10vh] dark:bg-black/50"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Search Office"
        initial={{ opacity: 0, y: -8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="flex max-h-[min(640px,80dvh)] w-full max-w-[640px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-soft-lg"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <IconSearch size={18} className="text-muted" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder="Search people, tasks, clients and messages"
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={results[active] ? `sr-${active}` : undefined}
            aria-label="Search"
          />
          <kbd className="hidden rounded border border-line px-1.5 text-[11px] text-faint sm:block">Esc</kbd>
        </div>
        <div ref={list} id="search-results" role="listbox" className="thin-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
          {results.length === 0 && (
            <p className="px-3 py-8 text-center text-[14px] text-muted">
              {q.trim() ? (loadingMsgs ? "Searching…" : "No results.") : "Start typing to search."}
            </p>
          )}
          {results.map((r, i) => {
            const header = r.group !== lastGroup ? r.group : null;
            lastGroup = r.group;
            return (
              <div key={r.key}>
                {header && <p className="px-3 pb-1 pt-3 text-[12px] font-medium text-muted">{header}</p>}
                <button
                  id={`sr-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(r)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors duration-100 ${
                    i === active ? "bg-brand-50" : ""
                  }`}
                >
                  {r.icon}
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[14px] ${i === active ? "text-brand-strong" : "text-fg"} font-medium`}>{r.title}</span>
                    {r.sub && <span className="block truncate text-[12.5px] text-muted">{r.sub}</span>}
                  </span>
                </button>
              </div>
            );
          })}
          {needMsgs && loadingMsgs && results.length > 0 && <p className="px-3 py-2 text-[12.5px] text-faint">Searching messages…</p>}
        </div>
        <div className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[12px] text-faint sm:flex">
          <span>↑ ↓ to move</span>
          <span>Enter to open</span>
          <span className="ml-auto">Messages: your {MSG_ROOMS} most recent chats</span>
        </div>
      </motion.div>
    </motion.div>
  );
}

function IconBadge({ children }: { children: React.ReactNode }) {
  return <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-strong">{children}</span>;
}

function useClientsFor(role: Role, uid: string) {
  const all = useClientsIf(role === "admin");
  const mine = useMyClientsIf(role === "employee" ? uid : null);
  return role === "admin" ? all : mine;
}

function useClientsIf(enabled: boolean) {
  const c = useClients(enabled);
  return c.data.filter((x) => x.status !== "removed");
}

function useMyClientsIf(uid: string | null) {
  return useMyClients(uid).data;
}
