"use client";

import { addDoc, collection, deleteDoc, doc, updateDoc, writeBatch } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/Modal";
import { Empty, PageHeader } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { DEFAULT_JOB_ROLES } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import { useJobRoles, useUsers } from "@/lib/firebase/hooks";
import type { JobRole } from "@/types";
import { ProjectSettingsPanel } from "@/components/projects/ProjectExtras";
import { AutoUpdateSettings } from "./AutoUpdateSettings";
import { CalendarSettingsPanel } from "./CalendarSettings";
import { DEFAULT_ROLE_TEAMS, TEAM_LABEL, teamOfJobRole, type TeamTag } from "@/lib/calendar";

export function SettingsView() {
  const toast = useToast();
  const { data: roles, loading } = useJobRoles();
  const { data: users } = useUsers();
  const [name, setName] = useState("");
  const [newTeam, setNewTeam] = useState<TeamTag>("other");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<JobRole | null>(null);

  const exists = (n: string, exceptId?: string) =>
    roles.some((r) => r.id !== exceptId && r.name.toLowerCase() === n.trim().toLowerCase());
  const usage = (n: string) => users.filter((u) => u.jobRole === n && u.status !== "removed").length;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (exists(n)) return toast("That role already exists", "error");
    try {
      await addDoc(collection(db(), "jobRoles"), { name: n, team: newTeam });
      setName("");
      setNewTeam("other");
    } catch {
      toast("Couldn’t add the role", "error");
    }
  };

  const rename = async () => {
    if (!editing) return;
    const n = editing.name.trim();
    if (!n) return setEditing(null);
    if (exists(n, editing.id)) return toast("That role already exists", "error");
    try {
      await updateDoc(doc(db(), "jobRoles", editing.id), { name: n });
      setEditing(null);
    } catch {
      toast("Couldn’t rename the role", "error");
    }
  };

  const seedDefaults = async () => {
    const batch = writeBatch(db());
    DEFAULT_JOB_ROLES.filter((n) => !exists(n)).forEach((n) => batch.set(doc(collection(db(), "jobRoles")), { name: n, team: DEFAULT_ROLE_TEAMS[n] ?? "other" }));
    await batch.commit().catch(() => toast("Couldn’t add defaults", "error"));
  };

  return (
    <>
      <ProjectSettingsPanel />
      <PageHeader
        label="Settings"
        title="Job roles"
        description="These appear in the dropdown when you add a team member. Each role belongs to a calendar team (Creative or Development). Renaming a role here doesn’t change existing team members."
      />

      <form onSubmit={add} className="reveal mb-8 flex max-w-md gap-2">
        <input
          className="input"
          placeholder="Add a job role"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
        />
        <select className="input w-40 shrink-0" value={newTeam} onChange={(e) => setNewTeam(e.target.value as TeamTag)} aria-label="Calendar team for the new role">
          {(["creative", "development", "other"] as TeamTag[]).map((t) => <option key={t} value={t}>{TEAM_LABEL[t]}</option>)}
        </select>
        <button className="btn btn-primary shrink-0" disabled={!name.trim()}>
          Add
        </button>
      </form>

      <ul className="list max-w-2xl">
        {loading && <Empty>Loading…</Empty>}
        {!loading && roles.length === 0 && (
          <li className="list-row flex items-center justify-between py-6">
            <span className="text-[14px] text-muted">No job roles yet.</span>
            <button className="btn btn-sm" onClick={seedDefaults}>
              Add default roles
            </button>
          </li>
        )}
        <AnimatePresence initial={false}>
          {roles.map((r) => (
            <motion.li
              key={r.id}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="list-row flex min-h-[54px] items-center justify-between gap-4 py-2"
            >
              {editing?.id === r.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename();
                  }}
                >
                  <input
                    className="input h-9"
                    value={editing.name}
                    onChange={(e) => setEditing({ id: r.id, name: e.target.value })}
                    maxLength={60}
                    autoFocus
                    onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                  />
                  <button className="btn btn-sm h-9">Save</button>
                  <button type="button" className="btn btn-ghost btn-sm h-9" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <span className="text-[14.5px]">
                    {r.name}
                    {usage(r.name) > 0 && <span className="meta ml-2">{usage(r.name)}</span>}
                  </span>
                  <span className="flex items-center gap-1">
                    <select
                      className="input h-8 w-36 py-0 text-[13px]"
                      aria-label={`Calendar team for ${r.name}`}
                      value={r.team ?? teamOfJobRole(r.name, [])}
                      onChange={(e) => void updateDoc(doc(db(), "jobRoles", r.id), { team: e.target.value }).catch(() => toast("Couldn’t change the team", "error"))}
                    >
                      {(["creative", "development", "other"] as TeamTag[]).map((t) => <option key={t} value={t}>{TEAM_LABEL[t]}</option>)}
                    </select>
                    <button className="btn btn-ghost btn-sm text-muted" onClick={() => setEditing({ id: r.id, name: r.name })}>
                      Rename
                    </button>
                    <button className="btn btn-ghost btn-sm text-muted hover:text-danger" onClick={() => setDeleting(r)}>
                      Delete
                    </button>
                  </span>
                </>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <CalendarSettingsPanel />

      <AutoUpdateSettings />

      <ConfirmDialog
        open={!!deleting}
        title={`Delete “${deleting?.name}”?`}
        message="It will no longer appear in the dropdown. Team members who already have this role keep it."
        confirmLabel="Delete"
        danger
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await deleteDoc(doc(db(), "jobRoles", deleting.id)).catch(() => toast("Couldn’t delete", "error"));
          setDeleting(null);
        }}
      />
    </>
  );
}
