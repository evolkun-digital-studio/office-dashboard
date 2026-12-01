"use client";

import { useMemo, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { DocCard, Lightbox, useAttachmentUrl, type ViewAttachment } from "@/components/chat/Attachments";
import { useSharedMedia } from "@/lib/firebase/hooks";
import { imagePreviewSource } from "@/lib/attachments";
import type { Conversation } from "@/types";

/** "Shared media & documents" in the info panel. */
export function SharedMedia({ conversationId, conversation }: { conversationId: string; conversation?: Conversation }) {
  const { uid } = useSession();
  const [tab, setTab] = useState<"media" | "docs">("media");
  const [open, setOpen] = useState<number | null>(null);
  const { data, loading } = useSharedMedia(conversationId, uid, conversation?.clearedAt?.[uid] ?? null, !!conversation);

  const { images, docs } = useMemo(() => {
    const images: ViewAttachment[] = [];
    const docs: ViewAttachment[] = [];
    for (const m of data)
      (m.attachments ?? []).forEach((a, i) => {
        const v: ViewAttachment = { key: `${m.id}-${i}`, ...a };
        (a.kind === "image" ? images : docs).push(v);
      });
    return { images, docs };
  }, [data]);

  if (!conversation) return null;

  return (
    <div className="border-b border-line px-5 py-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="label">Media &amp; documents</p>
        <div role="tablist" className="flex gap-1">
          {(["media", "docs"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`h-6 cursor-pointer rounded-md px-2 text-[12px] transition-colors duration-200 ${
                tab === t ? "bg-accent-bg text-accent" : "text-muted hover:bg-hover"
              }`}
            >
              {t === "media" ? `Photos ${images.length || ""}` : `Docs ${docs.length || ""}`}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <div className="grid grid-cols-3 gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="aspect-square animate-pulse rounded-md bg-hover" />
          ))}
        </div>
      ) : tab === "media" ? (
        images.length ? (
          <div className="grid grid-cols-3 gap-1">
            {images.map((a, i) => (
              <Thumb key={a.key} a={a} onClick={() => setOpen(i)} />
            ))}
          </div>
        ) : (
          <p className="meta text-[12.5px]">No photos yet.</p>
        )
      ) : docs.length ? (
        <div className="space-y-2">
          {docs.map((a) => (
            <DocCard key={a.key} a={a} />
          ))}
        </div>
      ) : (
        <p className="meta text-[12.5px]">No documents yet.</p>
      )}
      <Lightbox items={images} index={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Thumb({ a, onClick }: { a: ViewAttachment; onClick: () => void }) {
  const preview = imagePreviewSource(a);
  const { url } = useAttachmentUrl(preview.path, preview.local);
  return (
    <button onClick={onClick} className="relative aspect-square cursor-zoom-in overflow-hidden rounded-md bg-hover" aria-label={`Open ${a.name}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img loading="lazy" decoding="async" src={url ?? a.blur ?? ""} alt="" className={`h-full w-full object-cover ${url ? "" : "blur-sm"}`} />
    </button>
  );
}
