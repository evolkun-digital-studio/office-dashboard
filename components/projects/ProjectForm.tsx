"use client";
import { useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { Modal } from "@/components/ui/Modal";
import { Field } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { useClients, useStaff } from "@/lib/firebase/hooks";
import { projectDraft, PROJECT_COLORS, PROJECT_STATUSES, statusLabel, type Project } from "@/lib/projects";
import { saveProject } from "@/lib/admin/projects";
import { localDate } from "@/lib/utils";

export function ProjectForm({ project, onClose, onSaved }: { project?: Project; onClose: () => void; onSaved?: (id: string) => void }) {
  const { uid, role } = useSession(), toast = useToast();
  const { data: staff } = useStaff(), { data: clients } = useClients(role === "admin");
  const [codeEdited, setCodeEdited] = useState(!!project);
  const [step, setStep] = useState(1), [busy, setBusy] = useState(false), [search, setSearch] = useState("");
  const [draft, setDraft] = useState(() => ({ ...projectDraft(project), ...(!project ? { leadIds: [uid], startDate: localDate() } : {}) }));
  const patch = (fields: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...fields }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (step === 1) { setStep(2); return; }
    setBusy(true);
    const result = await saveProject(project?.id ?? null, draft);
    setBusy(false);
    if (!result.ok) { toast(result.error ?? "Could not save project", "error"); return; }
    toast(project ? "Project updated" : "Project created"); onSaved?.(result.data!.id); onClose();
  };
  return <Modal open title={project ? "Edit project" : "New project"} onClose={onClose} width="max-w-2xl">
    <p className="meta mb-4">Step {step} of 2 · {step === 1 ? "The basics" : "Team and dates"}</p>
    <form onSubmit={save} className="space-y-4">
      {step === 1 ? <>
        <Field label="Project name"><input className="input" required maxLength={100} value={draft.name} onChange={(e) => patch({ name: e.target.value, ...(!codeEdited ? { code: e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(/\s+/).filter(Boolean).map((s) => s.slice(0, 3)).join("-").slice(0, 20) } : {}) })} /></Field>
        <Field label="Code"><input className="input" required maxLength={20} value={draft.code} onChange={(e) => { setCodeEdited(true); patch({ code: e.target.value.toUpperCase() }); }} /></Field>
        <Field label="Client (optional)"><select className="input" value={draft.clientId} onChange={(e) => patch({ clientId: e.target.value })}><option value="">No client</option>{draft.clientId && !clients.some((c) => c.id === draft.clientId) && <option value={draft.clientId}>Linked client</option>}{clients.filter((c) => c.status !== "removed").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Colour"><div className="flex flex-wrap gap-2">{PROJECT_COLORS.map((color) => <button type="button" key={color} aria-label={color} aria-pressed={draft.color === color} onClick={() => patch({ color })} className={`h-8 w-8 rounded-full border-2 ${draft.color === color ? "border-brand-strong ring-2 ring-brand/30" : "border-transparent"}`} style={{ backgroundColor: color }} />)}</div></Field>
        <Field label="Description"><textarea className="input" rows={4} maxLength={4000} value={draft.description} onChange={(e) => patch({ description: e.target.value })} /></Field>
      </> : <>
        <Field label="Find team members"><input className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search names…" /></Field>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-line p-2">{staff.filter((p) => p.status === "active" && p.name.toLowerCase().includes(search.toLowerCase())).map((p) => <div className="flex items-center gap-3 p-1 text-sm" key={p.id}>
          <label className="flex flex-1 items-center gap-2"><input type="checkbox" checked={draft.memberIds.includes(p.id) || draft.leadIds.includes(p.id)} onChange={(e) => patch({ memberIds: e.target.checked ? [...draft.memberIds, p.id] : draft.memberIds.filter((id) => id !== p.id), ...(!e.target.checked ? { leadIds: draft.leadIds.filter((id) => id !== p.id) } : {}) })} />{p.name}</label>
          <label className="flex items-center gap-1 text-muted"><input type="checkbox" checked={draft.leadIds.includes(p.id)} onChange={(e) => patch({ leadIds: e.target.checked ? [...draft.leadIds, p.id] : draft.leadIds.filter((id) => id !== p.id) })} />Lead</label>
        </div>)}</div>
        <div className="flex flex-wrap gap-1">{staff.filter((p) => [...draft.leadIds, ...draft.memberIds].includes(p.id)).map((p) => <button type="button" className="tag" key={p.id} onClick={() => patch({ leadIds: draft.leadIds.filter((id) => id !== p.id), memberIds: draft.memberIds.filter((id) => id !== p.id) })}>{p.name}{draft.leadIds.includes(p.id) ? " · Lead" : ""} ×</button>)}</div>
        <div className="grid grid-cols-2 gap-3"><Field label="Start"><input type="date" className="input" value={draft.startDate} onChange={(e) => patch({ startDate: e.target.value })} /></Field><Field label="Due"><input type="date" min={draft.startDate} className="input" value={draft.dueDate} onChange={(e) => patch({ dueDate: e.target.value })} /></Field></div>
        <div className="grid grid-cols-2 gap-3"><Field label="Status"><select className="input" value={draft.status} onChange={(e) => patch({ status: e.target.value as typeof draft.status })}>{PROJECT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select></Field><Field label="Priority"><select className="input" value={draft.priority} onChange={(e) => patch({ priority: e.target.value as typeof draft.priority })}>{["low", "medium", "high"].map((p) => <option key={p}>{p}</option>)}</select></Field></div>
        <Field label="Tags (comma separated)"><input className="input" value={draft.tags.join(",")} onChange={(e) => patch({ tags: e.target.value.split(",").slice(0, 20) })} onBlur={() => patch({ tags: draft.tags.map((s) => s.trim()).filter(Boolean) })} /></Field>
        <Field label="Progress"><select className="input" value={draft.progressMode} onChange={(e) => patch({ progressMode: e.target.value as "auto" | "manual" })}><option value="auto">Automatic · tasks and milestones</option><option value="manual">Manual</option></select></Field>
        {draft.progressMode === "manual" && <label className="block text-sm">{draft.manualProgress}%<input aria-label="Manual progress" className="mt-2 w-full accent-brand" type="range" min={0} max={100} value={draft.manualProgress} onChange={(e) => patch({ manualProgress: +e.target.value })} /></label>}
        <Field label={`Milestones (${draft.milestones.length}/50)`}><div className="space-y-2">{draft.milestones.map((m, i) => <div key={m.id} className="flex gap-2"><input className="input" required maxLength={140} placeholder="Milestone title" value={m.title} onChange={(e) => patch({ milestones: draft.milestones.map((v, j) => j === i ? { ...v, title: e.target.value } : v) })} /><input className="input w-40" type="date" value={m.dueDate} onChange={(e) => patch({ milestones: draft.milestones.map((v, j) => j === i ? { ...v, dueDate: e.target.value } : v) })} /><button className="btn" type="button" aria-label="Remove milestone" onClick={() => patch({ milestones: draft.milestones.filter((_, j) => j !== i) })}>×</button></div>)}</div></Field>
        <button className="btn btn-sm" type="button" disabled={draft.milestones.length >= 50} onClick={() => patch({ milestones: [...draft.milestones, { id: crypto.randomUUID(), title: "", dueDate: draft.dueDate, done: false }] })}>+ Milestone</button>
        <Field label="Links"><div className="space-y-2">{draft.links.map((l, i) => <div className="flex gap-2" key={i}><input className="input" required placeholder="Label" value={l.label} onChange={(e) => patch({ links: draft.links.map((v, j) => j === i ? { ...v, label: e.target.value } : v) })} /><input className="input" required type="url" placeholder="https://…" value={l.url} onChange={(e) => patch({ links: draft.links.map((v, j) => j === i ? { ...v, url: e.target.value } : v) })} /><button type="button" className="btn" onClick={() => patch({ links: draft.links.filter((_, j) => j !== i) })}>×</button></div>)}</div></Field>
        <button type="button" className="btn btn-sm" disabled={draft.links.length >= 10} onClick={() => patch({ links: [...draft.links, { label: "", url: "" }] })}>+ Link</button>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.clientVisible} onChange={(e) => patch({ clientVisible: e.target.checked })} />Show the client their project summary</label>
      </>}
      <div className="flex justify-between gap-2"><button type="button" className="btn" onClick={() => step === 2 ? setStep(1) : onClose()}>{step === 2 ? "Back" : "Cancel"}</button><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : step === 1 ? "Next" : "Save project"}</button></div>
    </form>
  </Modal>;
}
