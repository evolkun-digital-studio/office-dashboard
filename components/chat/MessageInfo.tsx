"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useRef } from "react";
import { PersonAvatar } from "./People";
import type { MessageReceipt } from "@/lib/chat-status";
import type { Message } from "@/types";

export function receiptTime(at: number) {
  const date = new Date(at), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const day = date.toDateString() === today.toDateString() ? "Today" : date.toDateString() === yesterday.toDateString() ? "Yesterday"
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return `${day} ${date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

export function MessageInfo({ message, receipt, direct, onClose }: {
  message: Message | null; receipt?: MessageReceipt; direct: boolean; onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const groups: { heading: string; entries: MessageReceipt["read"] }[] = receipt ? [
    { heading: "Read by", entries: receipt.read },
    { heading: "Delivered to", entries: receipt.delivered },
    { heading: "Waiting", entries: receipt.waiting.map((person) => ({ person, at: 0 })) },
  ] : [];
  const deliveredAt = receipt?.delivered[0]?.at ?? receipt?.read[0]?.deliveredAt;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!message) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); }
      if (e.key === "Tab") { e.preventDefault(); panel.current?.querySelector<HTMLButtonElement>("button")?.focus(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); previous?.focus(); };
  }, [message?.id]);
  return <AnimatePresence>{message && receipt && <motion.aside ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Message info"
    initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ duration: .25 }}
    className="fixed inset-0 z-50 overflow-y-auto border-l border-line bg-surface outline-none md:absolute md:left-auto md:w-[360px] md:max-w-full">
    <header className="sticky top-0 flex h-16 items-center gap-3 border-b border-line bg-surface px-4">
      <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Back to conversation">←</button>
      <h2 className="text-[15px] font-medium">Message info</h2>
    </header>
    <div className="p-5">
      <div className="rounded-lg border border-bubble-me-line bg-bubble-me p-3 text-[14px]">
        <p className="line-clamp-4 whitespace-pre-wrap break-words">{message.text || message.attachments?.map((a) => a.name).join(", ") || "Attachment"}</p>
      </div>
      {direct ? <div className="mt-6 space-y-4 text-[14px]" aria-live="polite">
        <p>{receipt.read[0] ? `Read · ${receiptTime(receipt.read[0].at)}` : "Read · Waiting"}</p>
        <p>{deliveredAt ? `Delivered · ${receiptTime(deliveredAt)}` : "Delivered · Waiting"}</p>
      </div> : <div aria-live="polite">
        {groups.map(({ heading, entries }) =>
          <section key={heading} className="mt-6">
            <h3 className="label mb-2">{heading}</h3>
            {entries.length === 0 ? <p className="meta">No one.</p> : <ul className="space-y-3">
              {entries.map(({ person, at }) => <li key={person.id} className="flex items-center gap-3">
                <PersonAvatar person={person} size={28} /><span className="min-w-0 flex-1 truncate text-[14px]">{person.name}</span>
                <span className="meta text-[12px]">{at ? receiptTime(at) : "Not received"}</span>
              </li>)}
            </ul>}
          </section>)}
      </div>}
    </div>
  </motion.aside>}</AnimatePresence>;
}
