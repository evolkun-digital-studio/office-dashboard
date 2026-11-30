"use client";

import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { Composer, type ComposerHandle } from "@/components/chat/Composer";
import { MessageText } from "@/components/chat/MessageText";
import { PersonAvatar } from "@/components/chat/People";
import { useToast } from "@/components/ui/Toast";
import { notifyCalendarComment } from "@/lib/admin/calendar";
import { findMentions } from "@/lib/chat";
import { db } from "@/lib/firebase/client";
import { useCalendarComments } from "@/lib/firebase/calendar-hooks";
import { tsMillis } from "@/lib/utils";
import type { CalendarComment } from "@/lib/calendar";
import type { AppUser, PersonLite } from "@/types";

const when = (c: CalendarComment) => {
  const ms = tsMillis(c.at);
  if (!ms) return "now";
  const d = new Date(ms);
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

/**
 * Comment thread with @mentions (staff), written straight to Firestore (rules check author,
 * length and server time), then the server sends the mention / reply notifications.
 * Clients see and write only client-visible comments.
 */
export function CommentsThread({ itemId, people, canShareWithClient, clientMode }: { itemId: string; people: Map<string, AppUser>; canShareWithClient: boolean; clientMode?: boolean }) {
  const { uid, profile } = useSession();
  const toast = useToast();
  const { data, loading } = useCalendarComments(itemId, !!clientMode);
  const comments = data.filter((c) => c.kind !== "system");
  const [shareWithClient, setShare] = useState(false);
  const [text, setText] = useState("");
  const composer = useRef<ComposerHandle>(null);
  const end = useRef<HTMLDivElement>(null);
  const candidates = useMemo<PersonLite[]>(
    () => (clientMode ? [] : [...people.values()].filter((p) => p.status === "active" && p.id !== uid).map((p) => ({ id: p.id, name: p.name, role: p.role, photo: p.photoThumb ?? p.photo, avatarTint: p.avatarTint, jobRole: p.jobRole }))),
    [people, uid, clientMode],
  );
  useEffect(() => end.current?.scrollIntoView({ block: "nearest" }), [comments.length]);

  const send = async (raw: string) => {
    const body = raw.trim();
    if (!body || !profile) return;
    if (body.length > 2000) return toast("Comments can be up to 2000 characters", "error");
    const mentions = clientMode ? [] : findMentions(body, candidates, false);
    try {
      const ref = await addDoc(collection(db(), "calendarItems", itemId, "comments"), {
        byId: uid, byName: profile.name, text: body, at: serverTimestamp(), kind: "comment",
        clientVisible: clientMode ? true : shareWithClient && canShareWithClient,
        ...(mentions.length ? { mentions } : {}),
      });
      setText("");
      if (mentions.length || clientMode || shareWithClient) void notifyCalendarComment(itemId, ref.id);
    } catch {
      toast("Couldn’t post the comment", "error");
    }
  };

  const nameOf = (id: string) => people.get(id)?.name;
  return (
    <div className="flex flex-col gap-3">
      {loading && <p className="meta">Loading…</p>}
      {!loading && comments.length === 0 && <p className="meta">No comments yet.{clientMode ? "" : " Use @ to mention someone."}</p>}
      <ul className="space-y-3">
        {comments.map((c) => (
          <li key={c.id} className={`flex gap-2.5 ${c.kind === "approval" ? "rounded-lg bg-surface-2 p-2" : ""}`}>
            <PersonAvatar person={people.get(c.byId) ?? { name: c.byName }} size={28} />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px]">
                <span className="font-semibold">{c.byName}</span>
                <span className="ml-2 text-faint">{when(c)}</span>
                {!clientMode && c.clientVisible && <span className="tag tag-accent ml-2 h-[18px] px-1.5 text-[10.5px]">Client can see</span>}
              </p>
              <p className="whitespace-pre-wrap break-words text-[13.5px] text-fg">
                <MessageText text={c.text} mentions={c.mentions} nameOf={nameOf} me={uid} />
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div ref={end} />
      {clientMode ? (
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <textarea className="input min-h-[42px] flex-1 resize-none" rows={2} maxLength={2000} placeholder="Write a comment for the team" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn btn-primary" disabled={!text.trim()}>Send</button>
        </form>
      ) : (
        <div className="-mx-1 rounded-xl border border-line [&_form]:border-0">
          <Composer
            ref={composer}
            conversationId={`calendar_${itemId}`}
            candidates={candidates}
            allowEveryone={false}
            replyTo={null}
            onCancelReply={() => {}}
            onSend={(t) => void send(t)}
            onTyping={() => {}}
            onStopTyping={() => {}}
          />
          {canShareWithClient && (
            <label className="flex cursor-pointer items-center gap-2 border-t border-line px-3 py-2 text-[12.5px] text-muted">
              <input type="checkbox" className="h-4 w-4 accent-[var(--brand-strong)]" checked={shareWithClient} onChange={(e) => setShare(e.target.checked)} />
              Visible to the client
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** "Kunal moved this to Scheduled" — server-written entries, newest first. */
export function ActivityLog({ itemId, people }: { itemId: string; people: Map<string, AppUser> }) {
  const { data, loading } = useCalendarComments(itemId, false);
  const log = [...data].filter((c) => c.kind !== "comment").reverse();
  if (loading) return <p className="meta">Loading…</p>;
  if (!log.length) return <p className="meta">No activity yet.</p>;
  return (
    <ol className="space-y-0">
      {log.map((c) => (
        <li key={c.id} className="flex gap-2.5 border-l-2 border-line py-1.5 pl-3">
          <PersonAvatar person={people.get(c.byId) ?? { name: c.byName }} size={20} />
          <p className="min-w-0 flex-1 text-[13px]">
            {c.text}
            <span className="ml-2 text-[12px] text-faint">{when(c)}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}
