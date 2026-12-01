"use client";

import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useNow } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { setAttention } from "@/lib/attention";
import { db } from "@/lib/firebase/client";
import { useMyWaitingCalls, useStaff } from "@/lib/firebase/hooks";
import { PersonAvatar } from "@/components/chat/People";
import { showNotification } from "@/lib/notify";
import { startRepeating, vibrate } from "@/lib/sounds";
import { timeAgo, tsMillis } from "@/lib/utils";

/** Real-time "You're called to the cabin" pop-up for employees. */
export function CallPopup() {
  const { uid } = useSession();
  const toast = useToast();
  const now = useNow(15_000);
  const { data: calls } = useMyWaitingCalls(uid);
  const { data: staff } = useStaff();
  const seen = useRef<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const call = useMemo(() => [...calls].sort((a, b) => tsMillis(b.calledAt) - tsMillis(a.calledAt))[0] ?? null, [calls]);

  // Ring every ~2.5 s until "On my way" (or the call is cancelled), at most 60 s.
  useEffect(() => {
    if (!call) return;
    const first = !seen.current.has(call.id);
    seen.current.add(call.id);
    if (first) {
      vibrate([200, 100, 200, 100, 200]);
      showNotification("cabin", "You’re called to the cabin", {
        body: "Tap to open and let them know you’re on your way.",
        tag: "cabin",
        requireInteraction: true,
      });
    }
    const stop = startRepeating("cabin");
    const buzz = setInterval(() => vibrate([200, 100, 200]), 5000);
    const buzzEnd = setTimeout(() => clearInterval(buzz), 60_000);
    return () => {
      stop();
      clearInterval(buzz);
      clearTimeout(buzzEnd);
    };
  }, [call]);

  useEffect(() => {
    setAttention("cabin", call ? "🔔 Called to cabin" : null);
    return () => setAttention("cabin", null);
  }, [call]);

  const caller = call ? staff.find((s) => s.id === call.calledBy) : undefined;

  const acknowledge = async () => {
    if (!call) return;
    setBusy(true);
    try {
      await updateDoc(doc(db(), "calls", call.id), {
        status: "acknowledged",
        acknowledgedAt: serverTimestamp(),
      });
    } catch {
      toast("Couldn’t send. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {call && (
        <motion.div
          key={call.id}
          role="alertdialog"
          aria-live="assertive"
          aria-label="You’re called to the cabin"
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
          data-top-alert
          className="fixed inset-x-0 top-0 z-[55] px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:pt-4"
        >
          <div className="relative mx-auto flex max-w-xl items-center gap-3.5 overflow-hidden rounded-xl border border-line bg-surface py-3.5 pl-5 pr-4 shadow-soft-lg">
            <span className="absolute inset-y-0 left-0 w-1.5 bg-brand" aria-hidden />
            <span className="relative shrink-0">
              <PersonAvatar person={caller} name={caller?.name ?? "Admin"} size={40} />
              <span className="absolute -right-0.5 -top-0.5 flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-50" />
                <span className="relative inline-flex h-3 w-3 rounded-full border-2 border-surface bg-success" />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-semibold">You’re called to the cabin</p>
              <p className="truncate text-[13px] text-muted">
                {caller ? `${caller.name.split(" ")[0]} · ` : ""}
                {timeAgo(call.calledAt, now)}
              </p>
            </div>
            <button onClick={acknowledge} disabled={busy} className="btn btn-primary h-10 shrink-0 px-4">
              {busy ? "Sending…" : "On my way"}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
