"use client";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
const AttachmentPreview = dynamic(() => import("@/components/chat/AttachmentPreview").then(m => m.AttachmentPreview), { ssr: false });
import { DocCard, ImageGrid, Lightbox, ProgressRing, type ViewAttachment } from "@/components/chat/Attachments";
import { SharedMedia } from "@/components/chat/SharedMedia";
import { useInboxData } from "@/components/chat/InboxProvider";
import { useToast } from "@/components/ui/Toast";
import { prepareImage, stageFiles, startUpload, DOC_TYPES, ext, IMAGE_ACCEPT, DOC_ACCEPT, type Staged, type FileUpload } from "@/lib/attachments";
import { useProjectFiles } from "@/lib/firebase/project-hooks";
import { attachProjectFiles } from "@/lib/admin/project-files";
import type { Attachment } from "@/types";

export function ProjectFiles({ id, conversationId, editable }: { id: string; conversationId: string; editable: boolean }) {
  const { data } = useProjectFiles(id), { byId } = useInboxData(), toast = useToast();
  const [staged, setStaged] = useState<Staged[]>([]), [errors, setErrors] = useState<string[]>([]), [busy, setBusy] = useState(false), [progress, setProgress] = useState(0), [viewer, setViewer] = useState<number | null>(null);
  const tasks = useRef<FileUpload[]>([]), cancelled = useRef(false);
  const images: ViewAttachment[] = data.filter((a) => a.kind === "image").map((a) => ({ ...a, key: a.id }));
  const close = () => { staged.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)); setStaged([]); };
  const add = (files: File[]) => { const r = stageFiles(files, staged.length); setStaged((s) => [...s, ...r.staged]); setErrors(r.errors); };
  const send = async (caption: string) => {
    setBusy(true); setProgress(0); cancelled.current = false;
    try {
      const atts: Attachment[] = [];
      for (const f of staged) {
        const prepared = f.kind === "image" ? await prepareImage(f.file) : null;
        if (cancelled.current) return;
        const mime = prepared?.mime ?? DOC_TYPES[ext(f.file.name)], blob = prepared?.blob ?? f.file;
        const name = prepared && prepared.mime !== f.file.type ? f.file.name.replace(/\.[^.]+$/, "") + (prepared.mime === "image/webp" ? ".webp" : ".jpg") : f.file.name;
        const task = startUpload({ projectId: id, messageId: crypto.randomUUID().replaceAll("-", ""), fileName: name }, blob, mime, (p) => setProgress((atts.length + p) / staged.length));
        tasks.current.push(task);
        const { path } = await task.result;
        atts.push({ kind: f.kind, path, name, size: blob.size, mime, ...(prepared ? { width: prepared.width, height: prepared.height, blur: prepared.blur } : {}) });
      }
      if (cancelled.current) return;
      const result = await attachProjectFiles(id, atts, caption);
      if (!result.ok) throw new Error(result.error);
      close(); toast("Files added");
    } catch { if (!cancelled.current) toast("Upload failed. Your selection is ready to retry.", "error"); }
    finally { tasks.current = []; setBusy(false); }
  };
  return <div className="relative space-y-5" onDragOver={(e) => { if (editable) e.preventDefault(); }} onDrop={(e) => { if (editable) { e.preventDefault(); add(Array.from(e.dataTransfer.files)); } }}>
    {editable && <label className="btn cursor-pointer">+ Upload project files<input type="file" multiple className="sr-only" accept={`${IMAGE_ACCEPT},${DOC_ACCEPT}`} disabled={busy} onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }} /></label>}
    {busy && <div className="flex items-center gap-3"><ProgressRing value={progress} /><button className="btn btn-sm" onClick={() => { cancelled.current = true; tasks.current.forEach((t) => t.cancel()); }}>Cancel upload</button></div>}
    {!!staged.length && !busy && <div className="relative h-[520px] overflow-hidden rounded-xl border border-line"><AttachmentPreview staged={staged} errors={errors} onAdd={add} onRemove={(key) => setStaged((s) => s.filter((f) => { if (f.key === key && f.preview) URL.revokeObjectURL(f.preview); return f.key !== key; }))} onClose={close} onSend={(caption) => void send(caption)} /></div>}
    {!!images.length && <ImageGrid items={images} onOpen={setViewer} />}
    <div className="grid gap-3 sm:grid-cols-2">{data.filter((a) => a.kind === "file").map((a) => <DocCard key={a.id} a={{ ...a, key: a.id }} />)}</div>
    <Lightbox items={images} index={viewer} onClose={() => setViewer(null)} />
    <h3 className="card-title">Shared in project chat</h3>{byId.has(conversationId) ? <SharedMedia conversationId={conversationId} conversation={byId.get(conversationId)} /> : <p className="meta">Chat files are available to members of the project chat.</p>}
  </div>;
}
