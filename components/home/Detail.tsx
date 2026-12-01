"use client";

import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useInboxData } from "@/components/chat/InboxProvider";
import { ChatThread } from "@/components/chat/ChatThread";
import { PersonAvatar, type AvatarSource } from "@/components/chat/People";
import { setTaskStatus, StatusSwitch } from "@/components/employee/EmployeeDashboard";
import { MenuItem, Popover } from "@/components/layout/Popover";
import { IconBriefcase, IconMoreV, IconX } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";
import { PriorityTag, StatusTag } from "@/components/ui/tags";
import { dmId, TEAM_ID } from "@/lib/chat";
import { db } from "@/lib/firebase/client";
import { formatDay, localDate, timeAgo } from "@/lib/utils";
import type { AppUser, Client, PersonLite, Task } from "@/types";
import { clock, type AgendaItem } from "./HomeParts";

type Tab = "overview" | "chat" | "related";

interface Action {
  label: string;
  onClick: () => void | Promise<void>;
}

const KIND_LABEL: Record<AgendaItem["kind"], string> = {
  task: "Task",
  call: "Cabin call",
  request: "Update request",
  room: "Client chat",
  message: "Message",
};

/**
 * The right-hand panel for a selected agenda item (a bottom sheet on phones).
 * Overview | Chat | Related, with the main action in a sticky footer. Esc closes it.
 */
export function ItemDetail({
  item,
  people,
  tasks,
  clients = [],
  onClose,
  onEditTask,
}: {
  item: AgendaItem;
  /** Staff directory (empty for clients). */
  people: Map<string, AppUser>;
  /** Tasks the viewer can see (for "Related"). */
  tasks: Task[];
  clients?: Client[];
  onClose: () => void;
  /** Admin: open the task dialog. */
  onEditTask?: (t: Task) => void;
}) {
  const { uid, role } = useSession();
  const { byId } = useInboxData();
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const today = localDate();
  const base = role === "admin" ? "/admin" : role === "employee" ? "/dashboard" : "/client";

  useEffect(() => {
    setTab("overview");
    setReply("");
  }, [item.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.("[role=dialog][aria-modal=true]:not([data-sheet]),[role=menu]") || document.querySelector("[role=dialog][aria-modal=true]:not([data-sheet])")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /* ----- who the conversation is with ----- */
  const partnerId = useMemo(() => {
    if (role === "client") return null;
    switch (item.kind) {
      case "task":
        return role === "admin" ? item.task.assignedTo : item.task.assignedBy;
      case "call":
        return role === "admin" ? item.call.employeeId : item.call.calledBy;
      case "request":
        return role === "admin" ? item.request.employeeId : item.request.requestedBy === "auto" ? null : item.request.requestedBy;
      default:
        return null;
    }
  }, [item, role]);
  const partner = partnerId && partnerId !== uid ? (people.get(partnerId) ?? null) : null;
  const roomId =
    item.kind === "room" || item.kind === "message" ? item.conversation.id : partner ? dmId(uid, partner.id) : null;

  /* ----- actions ----- */
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (err) {
      console.error(err);
      toast("That didn’t go through. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };
  const openChat = () => setTab("chat");
  const chatPage = roomId
    ? role === "client"
      ? "/client/chat"
      : `${base}/chat?c=${encodeURIComponent(roomId)}`
    : null;

  let primary: Action | null = null;
  let secondary: Action | null = null;
  const menu: Action[] = [];

  if (item.kind === "task") {
    const t = item.task;
    if (role === "employee") {
      primary =
        t.status === "pending"
          ? { label: "Start task", onClick: () => run(() => setTaskStatus(t, "in_progress"), "Task started") }
          : t.status === "in_progress"
            ? { label: "Mark done", onClick: () => run(() => setTaskStatus(t, "done"), "Nice — marked as done") }
            : { label: "Reopen", onClick: () => run(() => setTaskStatus(t, "in_progress"), "Task reopened") };
      if (partner) secondary = { label: "Open chat", onClick: openChat };
      menu.push({ label: "All my tasks", onClick: () => router.push("/dashboard/tasks") });
    } else {
      primary = partner ? { label: "Open chat", onClick: openChat } : null;
      if (onEditTask) secondary = { label: "Edit task", onClick: () => onEditTask(t) };
      menu.push({ label: "Open in Tasks", onClick: () => router.push("/admin/tasks") });
    }
  } else if (item.kind === "call") {
    const c = item.call;
    if (role === "employee" && c.status === "waiting") {
      primary = {
        label: "On my way",
        onClick: () => run(() => updateDoc(doc(db(), "calls", c.id), { status: "acknowledged", acknowledgedAt: serverTimestamp() }), "They know you’re coming"),
      };
    } else if (partner) primary = { label: "Open chat", onClick: openChat };
    if (role === "admin" && c.status !== "cancelled") {
      secondary = { label: "Cancel call", onClick: () => run(() => updateDoc(doc(db(), "calls", c.id), { status: "cancelled" }), "Call cancelled") };
    } else if (role === "employee" && partner && c.status === "waiting") secondary = { label: "Open chat", onClick: openChat };
  } else if (item.kind === "request") {
    const r = item.request;
    if (role === "employee" && r.status === "waiting") {
      primary = {
        label: "Send update",
        onClick: () => {
          const response = reply.trim();
          if (!response) {
            toast("Write a quick update first", "error");
            return;
          }
          return run(
            () => updateDoc(doc(db(), "updateRequests", r.id), { status: "answered", response: response.slice(0, 2000), answeredAt: serverTimestamp() }),
            "Update sent",
          );
        },
      };
      if (partner) secondary = { label: "Open chat", onClick: openChat };
    } else if (role === "admin") {
      primary = { label: "View updates", onClick: () => router.push("/admin/updates?tab=hourly") };
      if (r.status === "waiting") {
        secondary = { label: "Cancel request", onClick: () => run(() => updateDoc(doc(db(), "updateRequests", r.id), { status: "cancelled" }), "Request cancelled") };
      } else if (r.status === "answered" && !r.dismissedAt) {
        secondary = { label: "Clear from board", onClick: () => run(() => updateDoc(doc(db(), "updateRequests", r.id), { dismissedAt: serverTimestamp() })) };
      }
    }
  } else {
    primary = chatPage ? { label: "Open chat", onClick: () => router.push(chatPage) } : null;
    secondary = { label: "Reply here", onClick: openChat };
  }
  if (chatPage) menu.push({ label: "Open full chat", onClick: () => router.push(chatPage) });

  /* ----- header date line ----- */
  const dateLine = (() => {
    if (item.kind === "task") {
      const d = item.task.dueDate;
      if (!d) return { pill: null, text: "No due date" };
      const [y, m, dd] = d.split("-").map(Number);
      const day = new Date(y, m - 1, dd).toLocaleDateString(undefined, { weekday: "long" });
      return { pill: d === today ? "Today" : d < today ? "Overdue" : null, text: `${day} · Due ${formatDay(d)}` };
    }
    const ms = item.at;
    const isToday = localDate(new Date(ms)) === today;
    return {
      pill: isToday ? "Today" : null,
      text: `${new Date(ms).toLocaleDateString(undefined, { weekday: "long" })} · ${clock(ms)}`,
    };
  })();

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: "overview", label: "Overview", show: true },
    { id: "chat", label: "Chat", show: !!roomId },
    { id: "related", label: "Related", show: true },
  ];

  return (
    <article className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-[12px] border border-line bg-surface shadow-soft-sm lg:max-h-[calc(var(--vv-height,100dvh)-120px)]" aria-label={`${KIND_LABEL[item.kind]}: ${item.title}`}>
      <div className="flex items-center justify-between px-5 pt-4">
        <p className="text-[15px] font-semibold">{KIND_LABEL[item.kind]}</p>
        <button type="button" className="icon-btn -mr-2" onClick={onClose} aria-label="Close details">
          <IconX size={18} />
        </button>
      </div>
      <div className="px-5 pb-3 pt-2">
        <h3 className="text-[20px] font-semibold leading-snug">{item.title}</h3>
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[13.5px] text-muted">
          {dateLine.pill && <span className={`pill ${dateLine.pill === "Overdue" ? "pill-overdue" : "pill-soon"}`}>{dateLine.pill}</span>}
          {dateLine.text}
        </p>
      </div>
      <div role="tablist" aria-label="Details" className="flex gap-1 border-b border-line px-3">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`relative h-10 cursor-pointer px-2.5 text-[13.5px] font-medium transition-colors duration-150 max-md:h-11 ${
                tab === t.id ? "text-brand-strong" : "text-muted hover:text-fg"
              }`}
            >
              {t.label}
              {tab === t.id && <motion.span layoutId="detail-tab" className="absolute inset-x-1 -bottom-px h-[2px] rounded-full bg-brand" />}
            </button>
          ))}
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        {tab === "overview" && (
          <Overview item={item} people={people} clients={clients} reply={reply} setReply={setReply} busy={busy} onStatus={(s) => item.kind === "task" && run(() => setTaskStatus(item.task, s))} />
        )}
        {tab === "chat" && roomId && (
          <div className="h-[460px] max-h-[60dvh]">
            <InlineChat roomId={roomId} partner={partner} people={people} title={partner?.name ?? item.title} conversationExists={!!byId.get(roomId)} />
          </div>
        )}
        {tab === "related" && <Related item={item} tasks={tasks} people={people} onPick={(t) => router.push(`${base}?task=${t.id}`)} />}
      </div>

      {(primary || secondary || menu.length > 0) && (
        <div className="flex items-center gap-2 border-t border-line bg-surface px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          {primary && (
            <button type="button" className="btn btn-primary h-10 flex-1" disabled={busy} onClick={() => void primary!.onClick()}>
              {busy ? "Working…" : primary.label}
            </button>
          )}
          {secondary && (
            <button type="button" className={`btn h-10 ${primary ? "" : "flex-1"}`} disabled={busy} onClick={() => void secondary!.onClick()}>
              {secondary.label}
            </button>
          )}
          {menu.length > 0 && (
            <span className="relative">
              <button type="button" data-popover-trigger className="btn h-10 w-10 px-0" aria-label="More actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
                <IconMoreV size={18} />
              </button>
              <Popover open={menuOpen} onClose={() => setMenuOpen(false)} label="More actions" className="bottom-12 right-0">
                {menu.map((m) => (
                  <MenuItem
                    key={m.label}
                    onClick={() => {
                      setMenuOpen(false);
                      void m.onClick();
                    }}
                  >
                    {m.label}
                  </MenuItem>
                ))}
              </Popover>
            </span>
          )}
        </div>
      )}
    </article>
  );
}

/* ---------------- overview ---------------- */

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-3">
      <p className="mb-1 text-[12.5px] font-medium text-muted">{label}</p>
      <div className="text-[14px]">{children}</div>
    </div>
  );
}

function PersonLine({ person, sub }: { person?: AvatarSource | null; sub?: string }) {
  if (!person) return <span className="text-muted">—</span>;
  return (
    <span className="flex items-center gap-2.5">
      <PersonAvatar person={person} size={28} />
      <span className="min-w-0">
        <span className="block truncate font-semibold">{person.name}</span>
        {sub && <span className="block truncate text-[12.5px] text-muted">{sub}</span>}
      </span>
    </span>
  );
}

function Overview({
  item,
  people,
  clients,
  reply,
  setReply,
  busy,
  onStatus,
}: {
  item: AgendaItem;
  people: Map<string, AppUser>;
  clients: Client[];
  reply: string;
  setReply: (s: string) => void;
  busy: boolean;
  onStatus: (s: Task["status"]) => void;
}) {
  const { role, uid } = useSession();
  const sub = (p?: AppUser | null) => (p ? (p.role === "admin" ? "Administrator" : p.jobRole) : undefined);

  if (item.kind === "task") {
    const t = item.task;
    const by = people.get(t.assignedBy);
    const to = people.get(t.assignedTo);
    return (
      <div className="divide-y divide-line px-5">
        <Field label="Description">
          {t.description ? <p className="whitespace-pre-wrap text-fg">{t.description}</p> : <span className="text-muted">No description.</span>}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Priority">
            <PriorityTag p={t.priority} />
          </Field>
          <Field label="Status">
            <StatusTag s={t.status} />
          </Field>
        </div>
        <Field label={role === "admin" ? "Assigned to" : "Assigned by"}>
          <PersonLine person={role === "admin" ? to : by} sub={sub(role === "admin" ? to : by)} />
        </Field>
        {(role === "employee" || role === "admin") && (
          <Field label="Change status">
            <StatusSwitch value={t.status} onChange={onStatus} disabled={busy} />
          </Field>
        )}
      </div>
    );
  }

  if (item.kind === "call") {
    const c = item.call;
    const who = people.get(role === "admin" ? c.employeeId : c.calledBy);
    return (
      <div className="divide-y divide-line px-5">
        <Field label={role === "admin" ? "Called" : "Called by"}>
          <PersonLine person={who} sub={sub(who)} />
        </Field>
        <Field label="Status">
          <span className={`pill ${c.status === "waiting" ? "pill-now" : c.status === "acknowledged" ? "pill-soon" : ""}`}>
            {c.status === "waiting" ? "Waiting" : c.status === "acknowledged" ? "On the way" : "Cancelled"}
          </span>
          <span className="ml-2 text-[13px] text-muted">{timeAgo(c.calledAt)}</span>
        </Field>
        <Field label="Where">The cabin</Field>
      </div>
    );
  }

  if (item.kind === "request") {
    const r = item.request;
    const who = role === "admin" ? people.get(r.employeeId) : r.requestedBy === "auto" ? null : people.get(r.requestedBy);
    return (
      <div className="divide-y divide-line px-5">
        <Field label={role === "admin" ? "Asked" : "Asked by"}>
          {who ? <PersonLine person={who} sub={sub(who)} /> : <span>Hourly check-in</span>}
        </Field>
        {role === "employee" && r.status === "waiting" ? (
          <Field label="Your update">
            <textarea
              className="input min-h-[110px] resize-y"
              placeholder="What are you working on right now?"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              maxLength={2000}
              aria-label="Your update"
            />
          </Field>
        ) : (
          <Field label="Reply">
            {r.status === "answered" ? <p className="whitespace-pre-wrap">{r.response}</p> : <span className="text-muted">No reply yet.</span>}
          </Field>
        )}
      </div>
    );
  }

  // Client room / message.
  const c = item.conversation;
  const client = clients.find((x) => x.id === c.clientId);
  const senderId = item.kind === "message" ? undefined : c.lastSenderId;
  const sender = item.person;
  return (
    <div className="divide-y divide-line px-5">
      <Field label={item.kind === "message" ? "Message" : "Latest message"}>
        <p className="whitespace-pre-wrap">{item.kind === "message" ? item.text : c.lastMessage}</p>
      </Field>
      <Field label="From">
        <PersonLine person={sender} sub={senderId === uid ? "You" : sender?.role === "client" ? "Client" : undefined} />
      </Field>
      {(client || c.title) && (
        <Field label="Project">
          <div className="flex items-center gap-3 rounded-[10px] border border-line p-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-strong">
              <IconBriefcase size={18} />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{client?.projectName ?? c.title}</span>
              <span className="block truncate text-[12.5px] text-muted">
                {[client?.name ?? c.memberInfo?.[c.clientId ?? ""]?.name, client?.company].filter(Boolean).join(" · ")}
              </span>
            </span>
            {role === "admin" && c.clientId && (
              <Link href={`/admin/clients?client=${c.clientId}`} className="ml-auto text-[13px] font-medium text-brand-strong hover:underline">
                Manage
              </Link>
            )}
          </div>
        </Field>
      )}
    </div>
  );
}

/* ---------------- related ---------------- */

function Related({ item, tasks, people, onPick }: { item: AgendaItem; tasks: Task[]; people: Map<string, AppUser>; onPick: (t: Task) => void }) {
  const { role } = useSession();
  let list: Task[] = [];
  let heading = "Related tasks";
  if (item.kind === "task") {
    const t = item.task;
    list = tasks.filter((x) => x.id !== t.id && (role === "admin" ? x.assignedTo === t.assignedTo : x.assignedBy === t.assignedBy));
    heading = role === "admin" ? `Other tasks for ${people.get(t.assignedTo)?.name.split(" ")[0] ?? "them"}` : `Other tasks from ${people.get(t.assignedBy)?.name.split(" ")[0] ?? "them"}`;
  } else if (item.kind === "call" || item.kind === "request") {
    const pid = item.kind === "call" ? (role === "admin" ? item.call.employeeId : null) : role === "admin" ? item.request.employeeId : null;
    list = pid ? tasks.filter((x) => x.assignedTo === pid) : tasks;
    heading = pid ? `Tasks for ${people.get(pid)?.name.split(" ")[0] ?? "them"}` : "Your open tasks";
  } else {
    const members = Object.entries(item.conversation.memberInfo ?? {});
    return (
      <div className="px-5 py-3">
        <p className="mb-2 text-[12.5px] font-medium text-muted">People in this chat</p>
        <ul className="space-y-2">
          {members.map(([id, m]) => (
            <li key={id} className="flex items-center gap-2.5 text-[14px]">
              <PersonAvatar person={m as PersonLite} size={28} />
              <span className="truncate font-medium">{m.name}</span>
              <span className="ml-auto text-[12px] text-faint">{m.role === "client" ? "Client" : m.role === "admin" ? "Admin" : "Team"}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const open = list.filter((t) => t.status !== "done").sort((a, b) => (a.dueDate || "9").localeCompare(b.dueDate || "9"));
  return (
    <div className="px-5 py-3">
      <p className="mb-2 text-[12.5px] font-medium text-muted">{heading}</p>
      {open.length === 0 && <p className="py-4 text-[14px] text-muted">Nothing else open.</p>}
      <ul className="space-y-1.5">
        {open.slice(0, 12).map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => onPick(t)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2 text-left transition-colors duration-150 hover:bg-hover">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{t.title}</span>
                <span className="block truncate text-[12.5px] text-muted">{t.dueDate ? `Due ${formatDay(t.dueDate)}` : "No due date"}</span>
              </span>
              <StatusTag s={t.status} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- inline chat ---------------- */

function InlineChat({
  roomId,
  partner,
  people,
  title,
}: {
  roomId: string;
  partner: AppUser | null;
  people: Map<string, AppUser>;
  title: string;
  conversationExists: boolean;
}) {
  const { byId } = useInboxData();
  const directory = useMemo(
    () =>
      new Map<string, PersonLite>(
        [...people.values()].map((p) => [p.id, { id: p.id, name: p.name, role: p.role, photo: p.photoThumb ?? p.photo, avatarTint: p.avatarTint, jobRole: p.jobRole }]),
      ),
    [people],
  );
  return (
    <ChatThread
      conversationId={roomId}
      conversation={byId.get(roomId)}
      newDirectWith={partner ?? undefined}
      title={roomId === TEAM_ID ? "Team" : title}
      subtitle={partner ? (partner.role === "admin" ? "Administrator" : partner.jobRole) : undefined}
      headerAvatar={partner ? <PersonAvatar person={partner} size={32} /> : undefined}
      people={directory.size ? directory : undefined}
      emptyText={partner ? `Start a private chat with ${partner.name.split(" ")[0]}.` : undefined}
    />
  );
}

/* ---------------- mobile sheet ---------------- */

/** true at ≥ 1024px (the detail panel sits beside the agenda), false below (bottom sheet). */
export function useIsDesktop() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return wide;
}

/** On phones / tablets the detail panel slides up as a bottom sheet. */
export function DetailSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end bg-black/30 lg:hidden"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className="flex max-h-[88dvh] w-full flex-col [&>article]:rounded-b-none [&>article]:border-x-0 [&>article]:border-b-0"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            role="dialog"
            aria-modal="true"
            aria-label="Details"
            data-sheet
          >
            <span className="mx-auto mb-1.5 h-1 w-10 rounded-full bg-white/70" aria-hidden />
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
