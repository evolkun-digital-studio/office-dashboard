"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { DocIcon } from "@/components/chat/Attachments";
import { DOC_ACCEPT, formatBytes, IMAGE_ACCEPT, MAX_FILES, type Staged } from "@/lib/attachments";
import { MAX_MESSAGE } from "@/lib/chat";

/** "Preview before sending", like WhatsApp: thumbnails, remove, add more, an optional caption. */
export function AttachmentPreview({
  staged,
  errors,
  onRemove,
  onAdd,
  onSend,
  onClose,
}: {
  staged: Staged[];
  errors: string[];
  onRemove: (key: string) => void;
  onAdd: (files: File[]) => void;
  onSend: (caption: string) => void;
  onClose: () => void;
}) {
  const [caption, setCaption] = useState("");
  const [active, setActive] = useState(0);
  const more = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  const open = staged.length > 0;
  const current = staged[Math.min(active, staged.length - 1)];

  useEffect(() => {
    if (!open) setCaption("");
    else if (window.matchMedia("(pointer: fine)").matches) captionRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="absolute inset-0 z-40 flex flex-col bg-surface"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
          role="dialog"
          aria-label="Send files"
        >
          <div className="flex min-h-[64px] shrink-0 items-center gap-3 border-b border-line px-4">
            <button className="btn btn-ghost btn-sm -ml-1.5 w-8 px-0" onClick={onClose} aria-label="Cancel">
              ×
            </button>
            <p className="text-[15px] font-medium">
              {staged.length} {staged.length === 1 ? "file" : "files"} to send
            </p>
          </div>

          {/* big preview */}
          <div className="chat-pattern flex min-h-0 flex-1 items-center justify-center p-6">
            {current &&
              (current.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={current.preview} alt={current.file.name} className="max-h-full max-w-full rounded-lg object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-3 text-center">
                  <DocIcon name={current.file.name} className="h-20 w-16" />
                  <p className="max-w-xs truncate text-[14px]">{current.file.name}</p>
                  <p className="meta">{formatBytes(current.file.size)}</p>
                </div>
              ))}
          </div>

          {errors.length > 0 && (
            <div className="shrink-0 border-t border-line px-4 py-2" role="alert">
              {errors.map((e) => (
                <p key={e} className="text-[12.5px] text-danger">
                  {e}
                </p>
              ))}
            </div>
          )}

          {/* thumbnails */}
          <div className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto border-t border-line px-4 py-3">
            {staged.map((s, i) => (
              <div key={s.key} className="relative shrink-0">
                <button
                  onClick={() => setActive(i)}
                  className={`flex h-14 w-14 cursor-pointer items-center justify-center overflow-hidden rounded-lg border transition-colors duration-200 ${
                    i === active ? "border-accent" : "border-line"
                  }`}
                  aria-label={`Show ${s.file.name}`}
                >
                  {s.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img loading="lazy" decoding="async" src={s.preview} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <DocIcon name={s.file.name} className="h-9 w-7" />
                  )}
                </button>
                <button
                  onClick={() => onRemove(s.key)}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-[12px] leading-none text-muted hover:text-fg"
                  aria-label={`Remove ${s.file.name}`}
                >
                  ×
                </button>
              </div>
            ))}
            {staged.length < MAX_FILES && (
              <button
                onClick={() => more.current?.click()}
                className="flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-dashed border-line text-[20px] text-muted transition-colors duration-200 hover:bg-hover"
                aria-label="Add more files"
              >
                +
              </button>
            )}
            <input
              ref={more}
              type="file"
              multiple
              accept={`${IMAGE_ACCEPT},${DOC_ACCEPT}`}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onAdd([...e.target.files]);
                e.target.value = "";
              }}
            />
          </div>

          <form
            className="flex shrink-0 items-center gap-2 border-t border-line px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5"
            onSubmit={(e) => {
              e.preventDefault();
              onSend(caption.trim());
            }}
          >
            <input
              ref={captionRef}
              className="input"
              placeholder="Add a caption (optional)"
              value={caption}
              maxLength={MAX_MESSAGE}
              onChange={(e) => setCaption(e.target.value)}
              aria-label="Caption"
            />
            <button className="btn btn-primary h-10 shrink-0">Send</button>
          </form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
