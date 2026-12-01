"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { ChatInfoPanel, type InfoMember } from "@/components/chat/ChatInfoPanel";
import { useInboxData } from "@/components/chat/InboxProvider";
import { ChatThread } from "@/components/chat/ChatThread";
import { PersonAvatar } from "@/components/chat/People";
import { SharedMedia } from "@/components/chat/SharedMedia";
import { useDoc } from "@/lib/firebase/hooks";
import type { Client } from "@/types";

/**
 * What a client sees, full-window: their project brief on the left (desktop) and one chat
 * with the team. On phones the brief lives in the chat's info panel (tap the header).
 */
export function ClientPortal() {
  const { uid } = useSession();
  const { byId } = useInboxData();
  const { data: client, loading } = useDoc<Client>(`clients/${uid}`);
  const [infoOpen, setInfoOpen] = useState(false);
  const conversationId = `client_${uid}`;
  const room = byId.get(conversationId);
  const members: InfoMember[] = Object.entries(room?.memberInfo ?? {})
    .filter(([id]) => id !== uid)
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "employee" ? -1 : 1));
  const team = members.filter((m) => m.role === "employee").map((m) => m.name);

  useEffect(() => {
    if (!infoOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setInfoOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoOpen]);

  const brief = <Brief client={client} loading={loading} team={members.filter((m) => m.role === "employee")} />;

  return (
    <div className="grid h-full min-h-0 flex-1 overflow-hidden bg-surface lg:grid-cols-[clamp(320px,30%,420px)_minmax(0,1fr)]">
      <aside className="hidden min-h-0 overflow-y-auto border-r border-line px-6 py-8 lg:block">{brief}</aside>

      <section className="relative flex min-h-0 min-w-0">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ChatThread
            conversationId={conversationId}
            conversation={room}
            title={client?.projectName ?? "Project chat"}
            subtitle={team.length ? `With ${team.join(", ")} and the admin` : "With the office admin"}
            headerAvatar={
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-bg text-[13px] text-accent" aria-hidden>
                {(client?.projectName ?? "P").slice(0, 1).toUpperCase()}
              </span>
            }
            onHeaderClick={() => setInfoOpen((v) => !v)}
            infoOpen={infoOpen}
            emptyText="Ask a question or share an update — the team will see it here."
          />
        </div>
        <ChatInfoPanel
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          conversationId={conversationId}
          heading="Project info"
          avatar={
            <span className="flex h-[88px] w-[88px] items-center justify-center rounded-full bg-accent-bg text-[30px] text-accent" aria-hidden>
              {(client?.projectName ?? "P").slice(0, 1).toUpperCase()}
            </span>
          }
          title={client?.projectName ?? "Project"}
          subtitle={client?.company}
          about={client?.brief ? <p className="whitespace-pre-wrap text-[14px] text-muted">{client.brief}</p> : undefined}
          members={members}
          media={<SharedMedia conversationId={conversationId} conversation={room} />}
        />
      </section>
    </div>
  );
}

function Brief({ client, loading, team }: { client: Client | null; loading: boolean; team: InfoMember[] }) {
  return (
    <div className="reveal">
      <p className="label mb-3">Your project</p>
      <h1 className="page-title">{loading ? "…" : client?.projectName ?? "Project"}</h1>
      {client?.company && <p className="meta mt-1.5">{client.company}</p>}

      {client?.brief && (
        <div className="mt-8 border-t border-line pt-5">
          <p className="label mb-2">Brief</p>
          <p className="whitespace-pre-wrap text-[14px] text-muted">{client.brief}</p>
        </div>
      )}

      <div className="mt-8 border-t border-line pt-5">
        <p className="label mb-2">Your team</p>
        {team.length ? (
          <ul className="space-y-2 text-[14px]">
            {team.map((m) => (
              <li key={m.id} className="flex items-center gap-2.5">
                <PersonAvatar person={m} size={26} />
                {m.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="meta">The office admin will reply here.</p>
        )}
      </div>
    </div>
  );
}
