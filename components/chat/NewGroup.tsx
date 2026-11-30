"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { useSession } from "@/components/auth/SessionProvider";
import { useStaff } from "@/lib/firebase/hooks";
import { createGroup } from "@/lib/admin/groups";
import { PROJECT_COLORS } from "@/lib/projects";
import { useToast } from "@/components/ui/Toast";
import { GroupAvatar } from "./GroupSettings";

export function NewGroup({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { uid } = useSession(), { data: staff } = useStaff(), toast = useToast();
  const [step, setStep] = useState(1), [search, setSearch] = useState(""), [members, setMembers] = useState<string[]>([]), [name, setName] = useState(""), [description, setDescription] = useState(""), [avatar, setAvatar] = useState<string>(PROJECT_COLORS[0]), [busy, setBusy] = useState(false);
  const available = staff.filter((p) => p.status === "active" && p.id !== uid);
  return <Modal open onClose={onClose} title="New group" width="max-w-lg"><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (step === 1) { setStep(2); return; } setBusy(true); const r = await createGroup({ name, description, avatar, members }); setBusy(false); if (r.ok) { onCreated(r.data!.id); onClose(); } else toast(r.error ?? "Could not create group", "error"); }}>
    <p className="meta">Step {step} of 2 · {step === 1 ? "Choose your team" : "Name your group"}</p>
    {step === 1 ? <><input aria-label="Search group members" className="input" placeholder="Search staff…" value={search} onChange={(e) => setSearch(e.target.value)} /><button type="button" className="btn btn-sm" onClick={() => setMembers(available.slice(0, 99).map((p) => p.id))}>Select all (up to 99)</button><div className="flex flex-wrap gap-1">{members.map((id) => <button type="button" className="tag" key={id} onClick={() => setMembers((s) => s.filter((p) => p !== id))}>{available.find((p) => p.id === id)?.name} ×</button>)}</div><div className="max-h-64 space-y-2 overflow-y-auto">{available.filter((p) => p.name.toLowerCase().includes(search.toLowerCase())).map((p) => <label key={p.id} className="flex items-center gap-3 rounded-lg p-2 text-sm hover:bg-hover"><input type="checkbox" checked={members.includes(p.id)} onChange={(e) => setMembers((s) => e.target.checked ? [...s, p.id].slice(0, 99) : s.filter((id) => id !== p.id))} />{p.name}</label>)}</div></> : <>
      <div className="flex justify-center"><GroupAvatar room={{ name, avatar }} size={72} /></div><label className="block text-sm">Group name<input className="input mt-1" required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} /></label><label className="block text-sm">Description<textarea className="input mt-1" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} /></label><div className="flex gap-2">{PROJECT_COLORS.map((c) => <button type="button" className={`h-7 w-7 rounded-full ${avatar === c ? "ring-2 ring-brand" : ""}`} key={c} style={{ background: c }} aria-label={c} onClick={() => setAvatar(c)} />)}</div><label className="block text-sm">Or an emoji<input className="input mt-1" maxLength={24} value={avatar.startsWith("#") ? "" : avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="👥" /></label>
    </>}
    <div className="flex justify-between"><button className="btn" type="button" onClick={() => step === 2 ? setStep(1) : onClose()}>{step === 2 ? "Back" : "Cancel"}</button><button className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : step === 1 ? "Next" : "Create group"}</button></div>
  </form></Modal>;
}
