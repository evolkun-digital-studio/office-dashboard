"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Empty, Field, PageHeader } from "@/components/ui/bits";
import { useCreateIntent } from "@/components/layout/nav";
import { useToast } from "@/components/ui/Toast";
import { PersonAvatar } from "@/components/chat/People";
import { useClients, useUsers } from "@/lib/firebase/hooks";
import { createClient, removeClient, setClientBanned, setClientPassword, updateClient } from "@/lib/admin/clients";
import { PasswordField } from "./PasswordField";
import type { AppUser, Client } from "@/types";

export function ClientsView() {
  const { data: clients, loading } = useClients();
  const { data: users } = useUsers();
  const router = useRouter();
  const params = useSearchParams();
  const managingId = params.get("client");
  const [creating, setCreating] = useState(false);
  useCreateIntent("client", () => setCreating(true));
  const [showRemoved, setShowRemoved] = useState(false);

  const team = useMemo(() => users.filter((u) => u.role === "employee" && u.status === "active"), [users]);
  const people = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const visible = clients.filter((c) => (showRemoved ? c.status === "removed" : c.status !== "removed"));
  const removedCount = clients.filter((c) => c.status === "removed").length;
  const managing = clients.find((c) => c.id === managingId && c.status !== "removed") ?? null;
  const setManaging = (id: string | null) => router.replace(id ? `/admin/clients?client=${id}` : "/admin/clients");

  const names = (ids: string[]) =>
    ids
      .map((id) => people.get(id)?.name.split(" ")[0])
      .filter(Boolean)
      .join(", ");

  return (
    <>
      <PageHeader
        label="Clients"
        title="Clients & projects"
        description="Add clients with their project brief, choose who works on it, and who can talk to them."
        actions={
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            New client
          </button>
        }
      />

      {removedCount > 0 && (
        <button className="btn btn-ghost btn-sm mb-4 -ml-2.5 text-muted" onClick={() => setShowRemoved((v) => !v)}>
          {showRemoved ? "Show current" : `Show removed (${removedCount})`}
        </button>
      )}

      <div className="hidden grid-cols-[1.3fr_1.3fr_1fr_1fr_auto] gap-4 pb-2 lg:grid">
        <span className="label">Client</span>
        <span className="label">Project</span>
        <span className="label">Working on it</span>
        <span className="label">Can chat</span>
        <span className="label w-[150px]" />
      </div>

      <ul className="list">
        {loading && <Empty>Loading…</Empty>}
        {!loading && visible.length === 0 && (
          <Empty>{showRemoved ? "No removed clients." : "No clients yet. Add your first client and their project."}</Empty>
        )}
        {visible.map((c) => (
          <li
            key={c.id}
            className="list-row grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-4 lg:grid-cols-[1.3fr_1.3fr_1fr_1fr_auto]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <PersonAvatar person={people.get(c.id)} name={c.name} role="client" size={32} />
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate text-[14.5px] font-medium">
                  {c.name}
                  {c.status === "banned" && <span className="tag tag-danger">Banned</span>}
                </p>
                <p className="meta truncate">{c.company || `@${c.loginId}`}</p>
              </div>
            </div>
            <div className="order-3 col-span-2 min-w-0 lg:order-none lg:col-span-1">
              <p className="truncate text-[14px]">{c.projectName}</p>
              {c.brief && <p className="meta line-clamp-1">{c.brief}</p>}
            </div>
            <p className="meta order-4 col-span-2 truncate lg:order-none lg:col-span-1">
              <span className="lg:hidden">Working on it: </span>
              {names(c.assignees) || "—"}
            </p>
            <p className="meta order-5 col-span-2 truncate lg:order-none lg:col-span-1">
              <span className="lg:hidden">Can chat: </span>
              {names(c.chatMembers) || "Admins only"}
            </p>
            <div className="flex justify-end gap-2 lg:w-[150px]">
              {c.status !== "removed" && (
                <>
                  <Link href={`/admin/chat?c=client_${c.id}`} className="btn btn-sm">
                    Chat
                  </Link>
                  <button className="btn btn-sm" onClick={() => setManaging(c.id)}>
                    Manage
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {creating && <ClientModal team={team} onClose={() => setCreating(false)} />}
      {managing && <ClientModal key={managing.id} client={managing} team={team} onClose={() => setManaging(null)} />}
    </>
  );
}

/* ---------------- Create / manage ---------------- */

function ClientModal({ client, team, onClose }: { client?: Client; team: AppUser[]; onClose: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [name, setName] = useState(client?.name ?? "");
  const [company, setCompany] = useState(client?.company ?? "");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [projectName, setProjectName] = useState(client?.projectName ?? "");
  const [brief, setBrief] = useState(client?.brief ?? "");
  const [assignees, setAssignees] = useState<string[]>(client?.assignees ?? []);
  const [chatMembers, setChatMembers] = useState<string[]>(client?.chatMembers ?? []);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ loginId: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<"ban" | "remove" | null>(null);
  const banned = client?.status === "banned";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const fields = { name, company, projectName, brief, assignees, chatMembers };
      if (client) {
        const res = await updateClient(client.id, fields);
        if (!res.ok) return setError(res.error ?? "Could not save.");
        toast("Client updated");
        onClose();
      } else {
        const res = await createClient({ ...fields, loginId, password });
        if (!res.ok) return setError(res.error ?? "Could not create the client.");
        toast(`${name} added`);
        setCreated({ loginId: loginId.trim().toLowerCase(), password });
      }
    });
  };

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return toast(res.error ?? "Something went wrong", "error");
      toast(done);
      after?.();
    });

  if (created) {
    return (
      <Modal open onClose={onClose} title="Client added">
        <p className="meta mb-5">
          Send these to the client. They sign in at the same login page and only see their project chat.
        </p>
        <dl className="list">
          <div className="list-row flex justify-between py-3">
            <dt className="label">Login ID</dt>
            <dd className="font-mono text-[13.5px]">{created.loginId}</dd>
          </div>
          <div className="list-row flex justify-between gap-4 py-3">
            <dt className="label">Password</dt>
            <dd className="break-all font-mono text-[13.5px]">{created.password}</dd>
          </div>
        </dl>
        <div className="mt-6 flex justify-end gap-2">
          <button
            className="btn"
            onClick={() =>
              navigator.clipboard
                .writeText(`Login ID: ${created.loginId}\nPassword: ${created.password}`)
                .then(() => toast("Copied"))
                .catch(() => {})
            }
          >
            Copy both
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={client ? client.name : "New client"}
        description={client ? `@${client.loginId}` : "Creates a client login that only sees its own project chat."}
        width="max-w-xl"
      >
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Client name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus={!client} />
            </Field>
            <Field label="Company (optional)">
              <input className="input" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={80} />
            </Field>
          </div>

          {!client && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Login ID">
                <input
                  className="input"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value.toLowerCase().replace(/\s/g, ""))}
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </Field>
              <Field label="Password">
                <PasswordField value={password} onChange={setPassword} />
              </Field>
            </div>
          )}

          <Field label="Project">
            <input
              className="input"
              placeholder="e.g. Website redesign"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              maxLength={120}
              required
            />
          </Field>
          <Field label="Brief" hint="A short summary the team (and the client) can see.">
            <textarea
              className="input"
              rows={4}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              maxLength={4000}
              placeholder="Goals, deliverables, deadlines…"
            />
          </Field>

          <Field label="Assign work to">
            <MemberPicker team={team} value={assignees} onChange={setAssignees} empty="No one assigned yet" />
          </Field>
          <Field label="Who can chat with this client">
            <MemberPicker team={team} value={chatMembers} onChange={setChatMembers} empty="Only admins can chat" />
            {assignees.length > 0 && assignees.some((id) => !chatMembers.includes(id)) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm mt-2 -ml-2.5 text-muted"
                onClick={() => setChatMembers([...new Set([...chatMembers, ...assignees])])}
              >
                Add everyone working on it
              </button>
            )}
          </Field>

          {error && <p className="meta text-danger">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={pending}>
              {pending ? "Saving…" : client ? "Save changes" : "Add client"}
            </button>
          </div>
        </form>

        {client && (
          <>
            <section className="mt-8 border-t border-line pt-6">
              <p className="label mb-4">Change password</p>
              <PasswordField value={newPassword} onChange={setNewPassword} />
              <div className="mt-3 flex justify-end">
                <button
                  className="btn"
                  disabled={pending || newPassword.length < 8}
                  onClick={() =>
                    run(() => setClientPassword(client.id, newPassword), "Password updated", () => setNewPassword(""))
                  }
                >
                  Set password
                </button>
              </div>
            </section>
            <section className="mt-7 border-t border-line pt-6">
              <p className="label mb-1">Access</p>
              <div className="flex items-center justify-between gap-4 border-b border-line py-3.5">
                <div>
                  <p className="text-[14px]">{banned ? "Unban" : "Ban"}</p>
                  <p className="meta">{banned ? "Let this client sign in again." : "Block sign-in and sign them out now."}</p>
                </div>
                <button
                  className="btn btn-sm"
                  disabled={pending}
                  onClick={() =>
                    banned ? run(() => setClientBanned(client.id, false), "Client restored") : setConfirm("ban")
                  }
                >
                  {banned ? "Unban" : "Ban"}
                </button>
              </div>
              <div className="flex items-center justify-between gap-4 py-3.5">
                <div>
                  <p className="text-[14px] text-danger">Remove client</p>
                  <p className="meta">Deletes their login. The brief and chat history stay visible to admins.</p>
                </div>
                <button className="btn btn-sm btn-danger" disabled={pending} onClick={() => setConfirm("remove")}>
                  Remove
                </button>
              </div>
            </section>
          </>
        )}
      </Modal>

      {client && (
        <>
          <ConfirmDialog
            open={confirm === "ban"}
            title={`Ban ${client.name}?`}
            message="They’ll be signed out and won’t be able to sign in until you unban them."
            confirmLabel="Ban"
            danger
            busy={pending}
            onClose={() => setConfirm(null)}
            onConfirm={() => run(() => setClientBanned(client.id, true), "Client banned", () => setConfirm(null))}
          />
          <ConfirmDialog
            open={confirm === "remove"}
            title={`Remove ${client.name}?`}
            message="This permanently deletes the client’s login and closes their chat for the team. It can’t be undone."
            confirmLabel="Remove permanently"
            danger
            busy={pending}
            onClose={() => setConfirm(null)}
            onConfirm={() =>
              run(() => removeClient(client.id), "Client removed", () => {
                setConfirm(null);
                onClose();
              })
            }
          />
        </>
      )}
    </>
  );
}

/** Toggle chips for picking team members. */
function MemberPicker({
  team,
  value,
  onChange,
  empty,
}: {
  team: AppUser[];
  value: string[];
  onChange: (v: string[]) => void;
  empty: string;
}) {
  if (!team.length) return <p className="meta">Add team members first.</p>;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {team.map((u) => {
          const on = value.includes(u.id);
          return (
            <button
              key={u.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(u.id)}
              title={u.jobRole}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[13px] transition-colors duration-200 ${
                on ? "border-transparent bg-accent-bg text-accent" : "border-line text-muted hover:text-fg"
              }`}
            >
              {on && <span aria-hidden>✓</span>}
              {u.name}
            </button>
          );
        })}
      </div>
      {value.length === 0 && <p className="meta mt-2">{empty}</p>}
    </div>
  );
}
