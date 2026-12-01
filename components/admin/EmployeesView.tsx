"use client";

import { VirtualList } from "@/components/ui/VirtualList";
import Link from "next/link";
import { memo, useEffect, useMemo, useState, useTransition } from "react";
import { Modal, ConfirmDialog } from "@/components/ui/Modal";
import { Dot, Empty, Field, PageHeader, useNow } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { PersonAvatar } from "@/components/chat/People";
import { useUsers } from "@/lib/firebase/hooks";
import { generatePassword, isOnline, timeAgo } from "@/lib/utils";
import { evolkunIdProblem, LOGIN_ID_SUFFIX, loginIdCandidates, MAX_NAME_PART, type LoginIdPick } from "@/lib/loginId";
import {
  checkLoginId,
  createEmployee,
  kickEmployee,
  removeEmployee,
  setEmployeeBanned,
  setEmployeePassword,
  suggestLoginId,
  updateEmployee,
} from "@/lib/admin/employees";
import { useCreateIntent } from "@/components/layout/nav";
import { JobRoleSelect } from "./JobRoleSelect";
import { PasswordField } from "./PasswordField";
import type { AppUser } from "@/types";

export function EmployeesView() {
  const { data: users, loading } = useUsers();
  const [showRemoved, setShowRemoved] = useState(false);
  const [creating, setCreating] = useState(false);
  useCreateIntent("employee", () => setCreating(true));
  const [managingId, setManagingId] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const employees = useMemo(
    () =>
      users
        .filter((u) => u.role === "employee")
        .filter((u) => (showRemoved ? u.status === "removed" : u.status !== "removed"))
        .filter((u) => {
          const s = q.trim().toLowerCase();
          return !s || `${u.name} ${u.loginId} ${u.jobRole}`.toLowerCase().includes(s);
        }),
    [users, showRemoved, q],
  );
  const removedCount = users.filter((u) => u.role === "employee" && u.status === "removed").length;
  const managing = users.find((u) => u.id === managingId) ?? null;

  return (
    <>
      <PageHeader
        label="People"
        title="Team"
        description="Create accounts, reset credentials and control access."
        actions={
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            New team member
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          className="input h-9 max-w-xs"
          placeholder="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {removedCount > 0 && (
          <button className="btn btn-ghost btn-sm text-muted" onClick={() => setShowRemoved((v) => !v)}>
            {showRemoved ? "Show current" : `Show removed (${removedCount})`}
          </button>
        )}
      </div>

      <div className="hidden grid-cols-[1.4fr_1fr_1fr_auto] gap-4 pb-2 md:grid">
        <span className="label">Name</span>
        <span className="label">Job role</span>
        <span className="label">Status</span>
        <span className="label w-20" />
      </div>

      <div className="list" role="list">
        {loading && <Empty>Loading…</Empty>}
        {!loading && employees.length === 0 && (
          <Empty>{showRemoved ? "No removed members." : "No team members yet. Add the first one."}</Empty>
        )}
        <VirtualList items={employees} itemKey={u => u.id}>{(u) => {
          return (
            <div
              key={u.id}
              className="list-row grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-3.5 md:grid-cols-[1.4fr_1fr_1fr_auto]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <PersonAvatar person={u} size={32} />
                <div className="min-w-0">
                  <p className="truncate text-[14.5px] font-medium">{u.name}</p>
                  <p className="meta truncate">@{u.loginId}</p>
                </div>
              </div>
              <p className="meta order-3 truncate md:order-none md:text-[14px] md:text-fg">{u.jobRole}</p>
              <div className="order-4 flex items-center gap-2 md:order-none">
                {u.status === "banned" ? (
                  <span className="tag tag-danger">Banned</span>
                ) : u.status === "removed" ? (
                  <span className="tag">Removed</span>
                ) : (
                  <EmployeePresence user={u} />
                )}
              </div>
              <div className="row-span-1 flex justify-end md:w-20">
                {u.status !== "removed" && (
                  <button className="btn btn-sm" onClick={() => setManagingId(u.id)}>
                    Manage
                  </button>
                )}
              </div>
            </div>
          );
        }}</VirtualList>
      </div>

      <CreateEmployeeModal open={creating} onClose={() => setCreating(false)} />
      {managing && <ManageEmployeeModal user={managing} onClose={() => setManagingId(null)} />}
    </>
  );
}

/* ---------------- Create ---------------- */

function CreateEmployeeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [jobRole, setJobRole] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [created, setCreated] = useState<{ name: string; loginId: string; password: string } | null>(null);
  const login = useLoginIdPreview(open && !created ? name : "");

  // A strong password is ready when the form opens (regenerate or type your own).
  useEffect(() => {
    if (open && !created) setPassword((p) => p || generatePassword());
  }, [open, created]);

  const reset = () => {
    setName("");
    setPassword("");
    setJobRole("");
    setError(null);
    setCreated(null);
    login.reset();
  };
  const close = () => {
    reset();
    onClose();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (login.blocker) return setError(login.blocker);
    start(async () => {
      const res = await createEmployee({ name, password, jobRole, loginId: login.explicit });
      if (!res.ok || !res.data) return setError(res.error ?? "Could not create account.");
      toast(`${name.trim()} can now sign in`);
      setCreated({ name: name.trim(), loginId: res.data.loginId, password });
    });
  };

  const credentials = created ? `Login ID: ${created.loginId} / Password: ${created.password}` : "";

  return (
    <Modal open={open} onClose={close} title={created ? "Account created" : "New team member"}>
      {created ? (
        <div>
          <p className="meta mb-5">
            Share these with {created.name.split(" ")[0]}. The password won’t be shown again.
          </p>
          <dl className="list">
            <div className="list-row flex justify-between gap-4 py-3">
              <dt className="label">Login ID</dt>
              <dd className="break-all font-mono text-[13.5px]">{created.loginId}</dd>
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
                  .writeText(credentials)
                  .then(() => toast("Copied"))
                  .catch(() => {})
              }
            >
              Copy both
            </button>
            <button className="btn btn-primary" onClick={close}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <div>
            <Field label="Full name">
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
                autoFocus
              />
            </Field>
            <LoginIdPreview login={login} />
          </div>
          <Field label="Password">
            <PasswordField value={password} onChange={setPassword} />
          </Field>
          <Field label="Job role">
            <JobRoleSelect value={jobRole} onChange={setJobRole} />
          </Field>
          {error && <p className="meta text-danger">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={pending || login.checking || !!login.blocker}>
              {pending ? "Creating…" : "Create account"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/* ---------------- automatic login ID ---------------- */

type Status =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "ok"; pick: LoginIdPick }
  | { kind: "error"; message: string };

type ManualStatus = { kind: "idle" | "checking" | "available" | "taken" } | { kind: "invalid"; message: string };

const DEBOUNCE_MS = 400;

/**
 * Live "Login ID: rahul.evolkun · Available ✓" under the name. The shared generator gives an
 * instant local guess; suggestLoginId (admin-only server action, debounced 400 ms) checks
 * what's free. "Edit" switches to a hand-typed name part with a fixed ".evolkun" suffix.
 */
function useLoginIdPreview(name: string) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [editing, setEditing] = useState(false);
  const [part, setPart] = useState("");
  const [manual, setManual] = useState<ManualStatus>({ kind: "idle" });
  const trimmed = name.trim();
  const guess = useMemo(() => loginIdCandidates(trimmed, 1)[0] ?? null, [trimmed]);

  useEffect(() => {
    if (!trimmed) return setStatus({ kind: "idle" });
    setStatus({ kind: "checking" });
    let live = true;
    const t = setTimeout(async () => {
      const res = await suggestLoginId(trimmed).catch(() => null);
      if (!live) return;
      setStatus(res?.ok && res.data ? { kind: "ok", pick: res.data } : { kind: "error", message: res?.error ?? "Couldn’t check the login ID." });
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [trimmed]);

  const manualId = `${part.trim().toLowerCase()}${LOGIN_ID_SUFFIX}`;
  useEffect(() => {
    if (!editing) return;
    const problem = evolkunIdProblem(manualId);
    if (problem) return setManual({ kind: "invalid", message: problem });
    setManual({ kind: "checking" });
    let live = true;
    const t = setTimeout(async () => {
      const res = await checkLoginId(manualId).catch(() => null);
      if (!live) return;
      if (!res?.ok || !res.data) setManual({ kind: "invalid", message: res?.error ?? "Couldn’t check the login ID." });
      else setManual({ kind: res.data.available ? "available" : "taken" });
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [editing, manualId]);

  const pick = status.kind === "ok" ? status.pick : null;
  const edit = () => {
    setPart((pick?.loginId ?? guess ?? "").replace(LOGIN_ID_SUFFIX, ""));
    setEditing(true);
  };
  const auto = () => {
    setEditing(false);
    setManual({ kind: "idle" });
  };

  /** Sent to createEmployee: a hand-typed ID, or the shown fallback (so what you see is saved). */
  const explicit = editing ? manualId : pick?.fallback ? pick.loginId : undefined;
  const blocker = editing
    ? manual.kind === "invalid"
      ? manual.message
      : manual.kind === "taken"
        ? `“${manualId}” is already taken.`
        : null
    : null;
  const checking = editing ? manual.kind === "checking" : status.kind === "checking";

  return {
    name: trimmed,
    status,
    guess,
    editing,
    part,
    setPart,
    manual,
    manualId,
    edit,
    auto,
    explicit,
    blocker,
    checking,
    reset: () => {
      auto();
      setPart("");
      setStatus({ kind: "idle" });
    },
  };
}

function LoginIdPreview({ login }: { login: ReturnType<typeof useLoginIdPreview> }) {
  if (!login.name && !login.editing) {
    return <p className="meta mt-1.5">Login ID is made from the first name, e.g. rahul{LOGIN_ID_SUFFIX}.</p>;
  }

  if (login.editing) {
    const m = login.manual;
    return (
      <div className="mt-3">
        <span className="label mb-2 block">Login ID</span>
        <div className="relative">
          <input
            className="input pr-[5.5rem] font-mono text-[13.5px]"
            value={login.part}
            onChange={(e) => login.setPart(e.target.value.toLowerCase().replace(/\s/g, ""))}
            maxLength={MAX_NAME_PART}
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Login ID, before .evolkun"
            autoFocus
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[13.5px] text-muted" aria-hidden>
            {LOGIN_ID_SUFFIX}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <p className={`meta ${m.kind === "invalid" || m.kind === "taken" ? "text-danger" : ""}`} aria-live="polite">
            {m.kind === "checking"
              ? "Checking…"
              : m.kind === "available"
                ? "Available ✓"
                : m.kind === "taken"
                  ? "Taken — choose another."
                  : m.kind === "invalid"
                    ? m.message
                    : ""}
          </p>
          <button type="button" className="meta shrink-0 cursor-pointer text-accent hover:underline" onClick={login.auto}>
            Use automatic
          </button>
        </div>
      </div>
    );
  }

  const s = login.status;
  const pick = s.kind === "ok" ? s.pick : null;
  const shown = pick ? (pick.fallback ? pick.loginId : pick.preferred) : login.guess;
  const note =
    s.kind === "checking" || s.kind === "idle"
      ? "Checking…"
      : s.kind === "error"
        ? s.message
        : pick!.fallback
          ? "Couldn’t make one from this name. Edit it if you like."
          : pick!.loginId === pick!.preferred
            ? "Available ✓"
            : `Taken — will use ${pick!.loginId}`;

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <p className="meta min-w-0" aria-live="polite">
        Login ID: <span className="font-mono text-fg">{shown ?? "…"}</span>
        <span className={`ml-2 ${s.kind === "error" ? "text-danger" : ""}`}>
          · {note}
        </span>
      </p>
      <button type="button" className="meta shrink-0 cursor-pointer text-accent hover:underline" onClick={login.edit}>
        Edit
      </button>
    </div>
  );
}

/* ---------------- Manage ---------------- */

type Confirm = "kick" | "ban" | "remove" | null;

function ManageEmployeeModal({ user, onClose }: { user: AppUser; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [jobRole, setJobRole] = useState(user.jobRole);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [pending, start] = useTransition();
  const banned = user.status === "banned";

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return toast(res.error ?? "Something went wrong", "error");
      toast(done);
      after?.();
    });

  return (
    <>
      <Modal open onClose={onClose} title={user.name} description={`@${user.loginId}`} width="max-w-lg">
        <Link
          href={`/admin/profile?u=${user.id}#activity`}
          className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-line px-4 py-3 transition-colors duration-200 hover:bg-hover"
        >
          <span>
            <span className="block text-[14px]">View activity</span>
            <span className="meta block">Monthly calendar: active time, updates, tasks, calls.</span>
          </span>
          <span className="text-muted" aria-hidden>
            →
          </span>
        </Link>
        <section>
          <p className="label mb-4">Details</p>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => updateEmployee(user.id, { name, jobRole }), "Details saved");
            }}
          >
            <Field label="Full name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Job role">
              <JobRoleSelect value={jobRole} onChange={setJobRole} />
            </Field>
            <div className="flex justify-end">
              <button className="btn" disabled={pending || (name === user.name && jobRole === user.jobRole)}>
                Save details
              </button>
            </div>
          </form>
        </section>

        <section className="mt-7 border-t border-line pt-6">
          <p className="label mb-4">Change password</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => setEmployeePassword(user.id, password), "Password updated", () => setPassword(""));
            }}
          >
            <PasswordField value={password} onChange={setPassword} />
            <div className="mt-3 flex justify-end">
              <button className="btn" disabled={pending || password.length < 8}>
                Set password
              </button>
            </div>
          </form>
        </section>

        <section className="mt-7 border-t border-line pt-6">
          <p className="label mb-1">Access</p>
          <ul className="mt-2">
            <ActionRow
              title="Kick out"
              text="Sign out of every device right now. They can sign in again."
              button="Kick out"
              onClick={() => setConfirm("kick")}
              disabled={pending || banned}
            />
            <ActionRow
              title={banned ? "Unban" : "Ban"}
              text={banned ? "Allow this person to sign in again." : "Disable the account. They can’t sign in until unbanned."}
              button={banned ? "Unban" : "Ban"}
              onClick={() =>
                banned ? run(() => setEmployeeBanned(user.id, false), "Account restored") : setConfirm("ban")
              }
              disabled={pending}
            />
            <ActionRow
              title="Remove member"
              text="Delete the login permanently. Tasks and updates are kept for records."
              button="Remove"
              danger
              onClick={() => setConfirm("remove")}
              disabled={pending}
            />
          </ul>
        </section>
      </Modal>

      <ConfirmDialog
        open={confirm === "kick"}
        title={`Kick out ${user.name}?`}
        message="They’ll be signed out on every device immediately."
        confirmLabel="Kick out"
        busy={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => run(() => kickEmployee(user.id), "Signed out everywhere", () => setConfirm(null))}
      />
      <ConfirmDialog
        open={confirm === "ban"}
        title={`Ban ${user.name}?`}
        message="Their account will be disabled and they’ll be signed out right away. You can unban later."
        confirmLabel="Ban"
        danger
        busy={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => run(() => setEmployeeBanned(user.id, true), "Account banned", () => setConfirm(null))}
      />
      <ConfirmDialog
        open={confirm === "remove"}
        title={`Remove ${user.name}?`}
        message="This permanently deletes their login. It can’t be undone. Their task history and daily updates stay in the records."
        confirmLabel="Remove permanently"
        danger
        busy={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(() => removeEmployee(user.id), "Member removed", () => {
            setConfirm(null);
            onClose();
          })
        }
      />
    </>
  );
}

function ActionRow(props: {
  title: string;
  text: string;
  button: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <li className="flex items-center justify-between gap-4 border-b border-line py-3.5 last:border-b-0">
      <div>
        <p className={`text-[14px] ${props.danger ? "text-danger" : ""}`}>{props.title}</p>
        <p className="meta">{props.text}</p>
      </div>
      <button
        className={`btn btn-sm shrink-0 ${props.danger ? "btn-danger" : ""}`}
        onClick={props.onClick}
        disabled={props.disabled}
      >
        {props.button}
      </button>
    </li>
  );
}

const EmployeePresence = memo(function EmployeePresence({ user }: { user: AppUser }) {
  const now = useNow();
  const on = isOnline(user, now);
  return <span className="meta flex items-center gap-2"><Dot on={on} />{on ? "Online" : user.lastSeen ? `Seen ${timeAgo(user.lastSeen, now)}` : "Never signed in"}</span>;
});
