"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";

/* ---------------- dropdown menu ---------------- */

export interface MenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Tooltip, e.g. why it's disabled. */
  title?: string;
}

/** A small popover menu anchored to its trigger. Closes on outside click and Esc. */
export function Menu({
  open,
  onClose,
  items,
  align = "right",
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  items: MenuItem[];
  align?: "left" | "right";
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      window.removeEventListener("keydown", key, true);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="menu"
          initial={{ opacity: 0, y: -4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -2, scale: 0.98 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className={`absolute top-full z-30 mt-1 min-w-[170px] overflow-hidden rounded-lg border border-line bg-surface py-1 ${
            align === "right" ? "right-0 origin-top-right" : "left-0 origin-top-left"
          } ${className}`}
        >
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              disabled={it.disabled}
              title={it.title}
              onClick={() => {
                onClose();
                it.onClick();
              }}
              className={`block w-full cursor-pointer px-3.5 py-2 text-left text-[13.5px] transition-colors duration-150 hover:bg-hover disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent ${
                it.danger ? "text-danger" : ""
              }`}
            >
              {it.label}
            </button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------- delete dialog (WhatsApp style) ---------------- */

/** "yes" = allowed, "expired" = your own but older than 48 h (shown disabled), "no" = not offered. */
export type EveryoneState = "yes" | "expired" | "no";

export function DeleteDialog({
  open,
  count,
  everyone,
  busy,
  onEveryone,
  onMe,
  onClose,
}: {
  open: boolean;
  count: number;
  everyone: EveryoneState;
  busy: boolean;
  onEveryone: () => void;
  onMe: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={count === 1 ? "Delete message?" : `Delete ${count} messages?`}
      description={
        everyone === "no"
          ? "They’ll be removed for you only. Other people still see them."
          : "Delete for everyone removes them for all people in this chat."
      }
      width="max-w-sm"
    >
      <div className="flex flex-col gap-2">
        {everyone !== "no" && (
          <button
            className="btn btn-danger w-full"
            onClick={onEveryone}
            disabled={busy || everyone === "expired"}
            title={everyone === "expired" ? "You can only delete for everyone within 48 hours of sending." : undefined}
          >
            Delete for everyone
          </button>
        )}
        {everyone === "expired" && (
          <p className="meta -mt-1 text-center text-[12px]">Only possible within 48 hours of sending.</p>
        )}
        <button className="btn w-full" onClick={onMe} disabled={busy}>
          Delete for me
        </button>
        <button className="btn btn-ghost w-full text-muted" onClick={onClose} disabled={busy}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/* ---------------- clear chat confirmations ---------------- */

export type ClearKind = "clear" | "delete-chat" | "clear-everyone";

export function ClearDialog({
  kind,
  busy,
  onConfirm,
  onClose,
}: {
  kind: ClearKind | null;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  useEffect(() => setTyped(""), [kind]);
  const copy = {
    clear: {
      title: "Clear this chat?",
      text: "Messages will be removed for you only.",
      button: "Clear chat",
    },
    "delete-chat": {
      title: "Delete this chat?",
      text: "Messages will be removed for you only, and the chat leaves your list until someone sends a new message.",
      button: "Delete chat",
    },
    "clear-everyone": {
      title: "Clear chat for everyone?",
      text: "This permanently deletes every message in this room for all members. It can’t be undone.",
      button: "Clear for everyone",
    },
  } as const;
  const c = kind ? copy[kind] : copy.clear;
  const strong = kind === "clear-everyone";

  return (
    <Modal open={!!kind} onClose={onClose} title={c.title} width="max-w-sm">
      <p className="text-[14px] text-muted">{c.text}</p>
      {strong && (
        <label className="mt-5 block">
          <span className="label mb-2 block">Type CLEAR to confirm</span>
          <input
            className="input font-mono"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
        </label>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-danger" onClick={onConfirm} disabled={busy || (strong && typed.trim() !== "CLEAR")}>
          {busy ? "Working…" : c.button}
        </button>
      </div>
    </Modal>
  );
}

/** "No entry" icon for deleted messages. */
export function NoEntryIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M3.6 12.4l8.8-8.8" strokeLinecap="round" />
    </svg>
  );
}
