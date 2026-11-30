"use client";
import Link from "next/link";
import { useSession } from "@/components/auth/SessionProvider";
import { useClientProjects, useProjectSettings, useProjectSummaries } from "@/lib/firebase/project-hooks";
import { saveProjectSettings } from "@/lib/admin/projects";
import { dueLabel, statusLabel } from "@/lib/projects";
import { localDate } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { ProgressBar } from "./ProjectsView";

export function ProjectSettingsPanel() {
  const { settings, loading } = useProjectSettings(), toast = useToast();
  return <section className="card my-6 space-y-4 p-5"><h2 className="card-title">Projects</h2>{([
    ["employeesCanSeeAll", "Employees can see all projects", "Shows summary cards. Internal details remain members-only."],
    ["employeesCanCreate", "Employees can create projects", "Creators become a project lead."],
  ] as const).map(([key, label, hint]) => <label className="flex items-center gap-3" key={key}><input type="checkbox" disabled={loading} checked={settings[key]} onChange={async (e) => { const r = await saveProjectSettings({ ...settings, [key]: e.target.checked }); if (!r.ok) toast(r.error ?? "Could not save", "error"); }} /><span><span className="block text-sm font-medium">{label}</span><span className="meta">{hint}</span></span></label>)}</section>;
}
export function ProjectDueSoon() {
  const { uid, role } = useSession(), { data } = useProjectSummaries();
  const today = localDate(), cutoff = localDate(new Date(Date.now() + 3 * 86400000));
  const items = data.filter((p) => !p.archived && !["completed", "cancelled"].includes(p.status) && p.dueDate && p.dueDate <= cutoff && (role === "admin" || p.leadIds.includes(uid)));
  if (!items.length) return null;
  return <section className="card mb-5 p-5"><h2 className="card-title mb-3">Agenda · Project due soon</h2><ul className="space-y-2">{items.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((p) => <li className="flex justify-between gap-3 text-sm" key={p.id}><Link className="font-semibold text-brand-strong" href={`${role === "admin" ? "/admin" : "/dashboard"}/projects/${p.id}`}>{p.name}</Link><span className={p.dueDate < today ? "text-danger" : "text-muted"}>{dueLabel(p, today)}</span></li>)}</ul></section>;
}
export function ClientProjectCards() {
  const { data, loading } = useClientProjects();
  if (loading || !data.length) return null;
  return <section className="card mb-5 p-5"><h2 className="card-title mb-4">Your projects</h2><div className="grid gap-4 sm:grid-cols-2">{data.filter((p) => !p.archived).map((p) => <article key={p.id} className="space-y-3 rounded-xl border border-line p-4"><div className="flex justify-between gap-2"><h3 className="font-semibold">{p.name}</h3><span className="tag">{statusLabel(p.status)}</span></div><ProgressBar value={p.progress} /><p className="meta">Due {p.dueDate || "not set"}</p><ul className="space-y-1 text-sm">{p.milestones.map((m) => <li key={m.id}>{m.done ? "✓" : "○"} {m.title}{m.dueDate ? ` · ${m.dueDate}` : ""}</li>)}</ul><Link className="btn btn-sm" href={`/client/chat?c=client_${p.clientId}`}>Open client chat</Link></article>)}</div></section>;
}
