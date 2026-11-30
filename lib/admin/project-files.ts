"use server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { assertProjectFileAccess, requireFileSession } from "@/lib/files/server";
import { parseFilePath, validateUpload } from "@/lib/files";
import { chatStorage } from "@/lib/supabase/server";
import { addProjectActivity } from "./project-store";
import { fail } from "./shared";
import type { ActionResult, Attachment } from "@/types";

export async function attachProjectFiles(id: string, files: Attachment[], caption = ""): Promise<ActionResult> {
  try {
    if (typeof caption !== "string" || caption.length > 4000) throw new Error("Caption is too long.");
    const actor = await requireFileSession(); await assertProjectFileAccess(actor, id, true);
    if (!Array.isArray(files) || !files.length || files.length > 10) throw new Error("Choose up to ten files.");
    const records: Record<string, unknown>[] = [];
    for (const file of files) {
      const path = parseFilePath(file.path);
      if (path.projectId !== id || path.uid !== actor.uid) throw new Error("Invalid file owner.");
      validateUpload({ projectId: id, fileName: file.name, mime: file.mime, size: file.size });
      const { data, error } = await chatStorage().info(file.path);
      if (error || !data || data.size !== file.size || data.contentType !== file.mime) throw new Error("Uploaded file does not match its metadata.");
      const record: Record<string, unknown> = { kind: file.mime.startsWith("image/") ? "image" : "file", path: file.path, name: file.name, size: file.size, mime: file.mime, byId: actor.uid, createdAt: FieldValue.serverTimestamp() };
      for (const key of ["width", "height", "pages"] as const) if (file[key] !== undefined) {
        if (!Number.isSafeInteger(file[key]) || file[key]! < 0) throw new Error("Invalid file dimensions."); record[key] = file[key];
      }
      if (file.blur && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(file.blur) && file.blur.length <= 4000) record.blur = file.blur;
      records.push(record);
    }
    await adminDb().runTransaction(async (tx) => {
      const project = await tx.get(adminDb().doc(`projects/${id}`));
      if (!project.exists || (actor.role !== "admin" && !project.get("leadIds").includes(actor.uid))) throw new Error("Not authorised");
      addProjectActivity(tx, id, actor, "files", `Added ${files.length} file(s)${caption.trim() ? `: ${caption.trim()}` : ""}`);
      records.forEach((record) => tx.set(adminDb().collection(`projects/${id}/files`).doc(), record));
    });
    return { ok: true };
  } catch (error) { return fail(error); }
}
