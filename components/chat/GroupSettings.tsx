"use client";
import { m as motion } from "framer-motion";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar } from "./People";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { SharedMedia } from "./SharedMedia";
import { useStaff } from "@/lib/firebase/hooks";
import { updateGroup, moderateGroup } from "@/lib/admin/groups";
import { PROJECT_COLORS } from "@/lib/projects";
import { useToast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/ui/Modal";
import type { Conversation } from "@/types";

export function GroupAvatar({ room, size = 36 }: { room: Pick<Conversation, "avatar" | "name">; size?: number }) {
  const color = /^#[0-9a-fA-F]{6}$/.test(room.avatar ?? "");
  return <span className="inline-flex shrink-0 items-center justify-center rounded-xl border border-line text-fg" style={{ width: size, height: size, background: color ? room.avatar : "var(--hover)", fontSize: size * .4 }}>{color ? (room.name ?? "G").slice(0, 1).toUpperCase() : room.avatar || "👥"}</span>;
}
export function GroupSettings({ room, onClose, onLeft }: { room: Conversation; onClose: () => void; onLeft: () => void }) {
  const { uid, role } = useSession(), { data: staff } = useStaff(), toast = useToast(), { isMuted, toggleMute } = usePrefs();
  const admin = !!room.groupAdmins?.includes(uid);
  const [name, setName] = useState(room.name ?? ""), [description, setDescription] = useState(room.description ?? ""), [avatar, setAvatar] = useState(room.avatar ?? PROJECT_COLORS[0]);
  const [tab, setTab] = useState("Members"), [adding, setAdding] = useState(false), [selected, setSelected] = useState<string[]>([]), [confirm, setConfirm] = useState<"leave" | "delete" | null>(null), [busy, setBusy] = useState(false);
  const change = async (op: Parameters<typeof updateGroup>[1]) => { setBusy(true); const r = await updateGroup(room.id, op); setBusy(false); if (!r.ok) toast(r.error ?? "Could not update group", "error"); else { toast("Group updated"); if (op.kind === "leave") onLeft(); } return r.ok; };
  return <motion.aside initial={{ x: 32, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: .25 }} className="absolute inset-y-0 right-0 z-30 w-full overflow-y-auto border-l border-line bg-surface md:w-[360px]" role="dialog" aria-label="Group settings"><header className="sticky top-0 flex h-16 items-center gap-3 border-b border-line bg-surface px-4"><button className="btn btn-ghost" onClick={onClose} aria-label="Close group settings">←</button><h2 className="font-semibold">Group settings</h2></header>
    <div className="space-y-5 p-5"><div className="flex justify-center"><GroupAvatar room={room} size={80} /></div>
      <label className="block text-sm">Name<input className="input mt-1" value={name} maxLength={50} disabled={!admin || busy} onChange={(e) => setName(e.target.value)} /></label><label className="block text-sm">Description<textarea className="input mt-1" maxLength={200} value={description} disabled={!admin || busy} onChange={(e) => setDescription(e.target.value)} /></label>
      {admin && <><label className="block text-sm">Emoji / colour<input className="input mt-1" maxLength={24} value={avatar} onChange={(e) => setAvatar(e.target.value)} /></label><button className="btn btn-primary btn-sm" disabled={busy || !name.trim()} onClick={() => void change({ kind: "details", name, description, avatar })}>Save info</button></>}
      <label className="flex items-center justify-between gap-3 text-sm">Mute notifications<input type="checkbox" checked={isMuted(room.id)} onChange={() => void toggleMute(room.id)} /></label>
      <div className="flex gap-2">{["Members", "Shared files"].map((t) => <button key={t} className={`btn btn-sm ${tab === t ? "bg-accent-bg" : ""}`} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === "Shared files" ? <SharedMedia conversationId={room.id} conversation={room} /> : <>
        <p className="label">{room.members.length} members</p>
        {room.members.map((id) => { const p = staff.find((p) => p.id === id), info = room.memberInfo?.[id]; return <div key={id} className="flex items-center gap-2"><PersonAvatar person={p ?? info} size={30} /><span className="min-w-0 flex-1"><span className="block truncate text-sm">{p?.name ?? info?.name ?? "Member"}</span><span className="meta text-xs">{room.groupAdmins?.includes(id) ? "Group admin" : "Member"}</span></span>{admin && !room.projectId && id !== uid && <div className="flex flex-col items-end gap-1">{!room.groupAdmins?.includes(id) && <button disabled={busy} className="text-xs text-brand-strong" onClick={() => void change({ kind: "promote", uid: id })}>Make admin</button>}<button disabled={busy} className="text-xs text-danger" onClick={() => void change({ kind: "remove", uid: id })}>Remove</button></div>}</div>; })}
        {room.projectId ? <Link className="btn btn-sm" href={`${role === "admin" ? "/admin" : "/dashboard"}/projects/${room.projectId}`}>Manage the project team</Link> : <>
          {admin && <button className="btn btn-sm" onClick={() => setAdding(!adding)}>+ Add members</button>}
          {adding && <div className="space-y-2 rounded-xl border border-line p-3">{staff.filter((p) => p.status === "active" && !room.members.includes(p.id)).map((p) => <label className="flex items-center gap-2 text-sm" key={p.id}><input type="checkbox" checked={selected.includes(p.id)} onChange={(e) => setSelected((s) => e.target.checked ? [...s, p.id] : s.filter((id) => id !== p.id))} />{p.name}</label>)}<button className="btn btn-primary btn-sm" disabled={!selected.length || busy} onClick={async () => { if (await change({ kind: "add", ids: selected })) { setSelected([]); setAdding(false); } }}>Add selected</button></div>}
          <button className="btn btn-sm text-danger" onClick={() => setConfirm("leave")}>Leave group</button>
        </>}
      </>}
      {(admin || role === "admin") && !room.projectId && <div className="flex gap-2 border-t border-line pt-4"><button className="btn btn-sm" onClick={async () => { const r = await moderateGroup(room.id, room.archived ? "restore" : "archive"); if (!r.ok) toast(r.error ?? "Could not archive", "error"); }}>{room.archived ? "Restore group" : "Archive group"}</button><button className="btn btn-sm text-danger" onClick={() => setConfirm("delete")}>Delete group</button></div>}
    </div>
    <ConfirmDialog open={!!confirm} title={confirm === "leave" ? "Leave this group?" : "Delete this group?"} message={confirm === "leave" ? "If you are the last admin, the longest-standing member becomes admin." : "This removes the group, its messages and files for everyone."} confirmLabel={confirm === "leave" ? "Leave" : "Delete"} danger busy={busy} onClose={() => setConfirm(null)} onConfirm={async () => { if (confirm === "leave") { await change({ kind: "leave" }); } else { const r = await moderateGroup(room.id, "delete"); if (r.ok) onLeft(); else toast(r.error ?? "Could not delete", "error"); } setConfirm(null); }} />
  </motion.aside>;
}
