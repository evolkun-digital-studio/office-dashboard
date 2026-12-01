"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { m as motion } from "framer-motion";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar } from "@/components/chat/People";
import { useCreateIntent } from "@/components/layout/nav";
import { Empty, PageHeader } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { useStaff } from "@/lib/firebase/hooks";
import { useProjectSettings, useProjectSummaries } from "@/lib/firebase/project-hooks";
import { dueLabel, PROJECT_STATUSES, statusLabel, type ProjectSummary, type ProjectStatus } from "@/lib/projects";
import { setProjectStatus } from "@/lib/admin/projects";
import { localDate, tsMillis } from "@/lib/utils";
import { ProjectForm } from "./ProjectForm";

export function ProjectsView() {
  const { uid, role } = useSession(), toast = useToast(), router = useRouter();
  const { data: projects, loading, error } = useProjectSummaries(), { settings } = useProjectSettings(), { data: staff } = useStaff();
  const [create, setCreate] = useState(false), [search, setSearch] = useState(""), [status, setStatus] = useState(""), [client, setClient] = useState(""), [lead, setLead] = useState(""), [tag, setTag] = useState("");
  const [tab, setTab] = useState("Active"), [view, setView] = useState("Cards"), [sort, setSort] = useState("updated"), [drag, setDrag] = useState<string | null>(null);
  useCreateIntent("project", () => setCreate(true));
  const base = role === "admin" ? "/admin" : "/dashboard";
  const people = useMemo(() => new Map(staff.map((p) => [p.id, p])), [staff]);
  const canCreate = role === "admin" || settings.employeesCanCreate;
  const filtered = useMemo(() => projects.filter((p) =>
    (tab === "All" || (tab === "Archived" ? p.archived : !p.archived && (tab === "Completed" ? p.status === "completed" : !["completed", "cancelled"].includes(p.status))))
    && (!search || `${p.name} ${p.code}`.toLowerCase().includes(search.toLowerCase())) && (!status || p.status === status) && (!client || p.clientId === client) && (!lead || p.leadIds.includes(lead)) && (!tag || p.tags.includes(tag)))
    .sort((a, b) => sort === "due" ? (a.dueDate || "9999").localeCompare(b.dueDate || "9999") : sort === "progress" ? b.progress - a.progress : tsMillis(b.updatedAt) - tsMillis(a.updatedAt)), [projects, tab, search, status, client, lead, tag, sort]);
  const changeStatus = async (p: ProjectSummary, next: ProjectStatus) => {
    if (p.status === next || p.archived || (role !== "admin" && !p.leadIds.includes(uid))) return;
    const result = await setProjectStatus(p.id, next);
    if (!result.ok) toast(result.error ?? "Could not change status", "error");
    else toast(`Moved to ${statusLabel(next)}`, "default", { action: { label: "Undo", onClick: () => { void setProjectStatus(p.id, p.status).then((r) => !r.ok && toast(r.error ?? "Undo failed", "error")); } } });
  };
  const card = (p: ProjectSummary) => {
    const access = role === "admin" || p.accessIds.includes(uid);
    return <motion.article layout key={p.id} whileHover={{ y: -2 }} transition={{ duration: .15 }}
      onClick={(e) => { if (access && !(e.target as HTMLElement).closest("a,button,input,select")) router.push(`${base}/projects/${p.id}`); }}
      draggable={!p.archived && (role === "admin" || p.leadIds.includes(uid))} onDragStart={() => setDrag(p.id)} onDragEnd={() => setDrag(null)} className="card overflow-hidden">
      <div className="h-1.5" style={{ background: p.color }} />
      <div className="space-y-3 p-4"><div className="flex justify-between gap-2"><span className="label">{p.code}</span><span className="tag">{statusLabel(p.status)}</span></div>
        {access ? <Link className="block text-base font-semibold hover:text-brand-strong" href={`${base}/projects/${p.id}`}>{p.name}</Link> : <h2 className="font-semibold">{p.name}</h2>}
        {p.clientId && <p className="meta">{p.clientName || "Client project"}</p>}
        <ProgressBar value={p.progress} />
        <p className={`text-xs ${dueLabel(p, localDate()).startsWith("Overdue") ? "text-danger" : "text-muted"}`}>{dueLabel(p, localDate())} · {p.openTasks} open tasks</p>
        <div className="flex items-center gap-2"><div className="flex -space-x-2">{[...new Set([...p.leadIds, ...p.memberIds])].slice(0, 5).map((id) => <span className="rounded-full ring-2 ring-surface" key={id} title={people.get(id)?.name}><PersonAvatar person={people.get(id)} size={25} /></span>)}</div><span className="meta truncate">{p.leadIds.map((id) => people.get(id)?.name).filter(Boolean).join(", ") || "Project team"}</span></div>
        {!access && <p className="meta text-xs">Project details are available to its team.</p>}
      </div>
    </motion.article>;
  };
  return <>
    <PageHeader title={`Projects · ${projects.length}`} label="Work" actions={canCreate ? <button className="btn btn-primary" onClick={() => setCreate(true)}>New project</button> : undefined} />
    <div className="mb-4 flex flex-wrap gap-2">{["Active", "Completed", "Archived", "All"].map((t) => <button className={`btn btn-sm ${tab === t ? "bg-accent-bg text-brand-strong" : ""}`} key={t} onClick={() => setTab(t)}>{t}</button>)}<div className="ml-auto flex gap-1">{["Cards", "List", "Board"].map((v) => <button key={v} className={`btn btn-sm ${view === v ? "bg-accent-bg" : ""}`} aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>)}</div></div>
    <div className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-6">
      <input aria-label="Search projects" className="input" placeholder="Search projects…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <select aria-label="Status filter" className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{PROJECT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
      <select aria-label="Client filter" className="input" value={client} onChange={(e) => setClient(e.target.value)}><option value="">All clients</option>{[...new Set(projects.map((p) => p.clientId).filter(Boolean))].map((id) => <option key={id} value={id}>{projects.find((p) => p.clientId === id)?.clientName || "Client project"}</option>)}</select>
      <select aria-label="Lead filter" className="input" value={lead} onChange={(e) => setLead(e.target.value)}><option value="">All leads</option>{staff.filter((p) => projects.some((v) => v.leadIds.includes(p.id))).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <select aria-label="Tag filter" className="input" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">All tags</option>{[...new Set(projects.flatMap((p) => p.tags))].map((t) => <option key={t}>{t}</option>)}</select>
      <select aria-label="Sort projects" className="input" value={sort} onChange={(e) => setSort(e.target.value)}><option value="updated">Recently updated</option><option value="due">Due date</option><option value="progress">Progress</option></select>
    </div>
    {loading ? <Empty>Loading projects…</Empty> : error ? <Empty>Projects could not load. Check the deployed rules and indexes.</Empty> : !filtered.length ? <Empty>No projects match this view.</Empty> : view === "Board" ?
      <div className="flex gap-4 overflow-x-auto pb-4">{PROJECT_STATUSES.map((s) => <section key={s} className="w-72 shrink-0 rounded-xl bg-hover p-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const p = projects.find((p) => p.id === drag); if (p) void changeStatus(p, s); setDrag(null); }}><h2 className="mb-3 text-sm font-semibold">{statusLabel(s)} · {filtered.filter((p) => p.status === s).length}</h2><div className="space-y-3">{filtered.filter((p) => p.status === s).map(card)}</div></section>)}</div>
      : view === "List" ? <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full text-left text-sm"><thead className="bg-hover"><tr><th className="p-3">Project</th><th>Status</th><th><button onClick={() => setSort("progress")}>Progress ↓</button></th><th><button onClick={() => setSort("due")}>Due date ↓</button></th><th>Lead</th><th>Open tasks</th></tr></thead><tbody>{filtered.map((p) => <tr key={p.id} className="border-t border-line"><td className="p-3">{role === "admin" || p.accessIds.includes(uid) ? <Link className="font-semibold text-brand-strong" href={`${base}/projects/${p.id}`}>{p.name}</Link> : p.name}</td><td>{statusLabel(p.status)}</td><td>{p.progress}%</td><td>{p.dueDate || "—"}</td><td>{p.leadIds.map((id) => people.get(id)?.name).join(", ")}</td><td>{p.openTasks}</td></tr>)}</tbody></table></div>
      : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(card)}</div>}
    {create && canCreate && <ProjectForm onClose={() => setCreate(false)} onSaved={(id) => router.push(`${base}/projects/${id}`)} />}
  </>;
}
export function ProgressBar({ value }: { value: number }) {
  return <div className="flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-hover"><motion.div initial={false} animate={{ width: `${value}%` }} transition={{ duration: .25 }} className="h-full rounded-full bg-brand" /></div><span className="text-xs font-semibold tabular-nums">{value}%</span></div>;
}
