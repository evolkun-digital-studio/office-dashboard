"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import type { MessageStatus } from "@/lib/chat-status";

export function MessageTicks({ state }: { state: MessageStatus }) {
  const label = { pending: "Sending", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not sent" }[state];
  return <span className="relative inline-flex h-3.5 w-4 shrink-0 align-middle" role="img" aria-label={label} title={label}>
    <AnimatePresence initial={false}>
      <motion.svg key={state} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .2 }}
        viewBox="0 0 16 14" className={`absolute inset-0 h-3.5 w-4 ${state === "read" ? "text-[#2b5cff] dark:text-[#8aaaff]" : state === "failed" ? "text-danger" : "text-faint"}`}
        fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {state === "pending" ? <><circle cx="8" cy="7" r="5" /><path d="M8 4v3l2 1.5" /></>
          : state === "failed" ? <><path d="M8 2v6" /><circle cx="8" cy="11" r=".6" fill="currentColor" /></>
          : <><path d="M1 7l3 3 7-8" />{(state === "read" || state === "delivered") && <path d="M7 9l1 1 7-8" />}</>}
      </motion.svg>
    </AnimatePresence>
  </span>;
}
