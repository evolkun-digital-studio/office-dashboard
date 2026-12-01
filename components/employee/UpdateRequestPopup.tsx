"use client";

import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useNow } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { setAttention } from "@/lib/attention";
import { db } from "@/lib/firebase/client";
import { useMyWaitingCalls, useMyWaitingUpdateRequests, useStaff } from "@/lib/firebase/hooks";
import { showNotification } from "@/lib/notify";
import { startRepeating, vibrate } from "@/lib/sounds";
import { timeAgo, tsMillis } from "@/lib/utils";
import { PersonAvatar } from "@/components/chat/People";
import type { UpdateRequest } from "@/types";

const MAX = 2000;
const EASE = [0.25, 0.1, 0.25, 1] as const;

/**
 * "Boss is asking for an update" — real time, at the top of the screen, like the cabin
 * call pop-up. It stays until answered: it can be minimised to a pill, never dismissed.
 * A waiting cabin call always shows first.
 */
export function UpdateRequestPopup() {
  const { uid } = useSession();
  const toast = useToast();
  const now = useNow(15_000);
  const { data: requests } = useMyWaitingUpdateRequests(uid);
  const { data: calls } = useMyWaitingCalls(uid);
  const { data: staff } = useStaff();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [minimised, setMinimised] = useState<string | null>(null);
  const [sent, setSent] = useState<UpdateRequest | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const input = useRef<HTMLTextAreaElement>(null);

  // Oldest first: answer them in the order they came in.
  const req = useMemo(
    () => [...requests].sort((a, b) => tsMillis(a.requestedAt) - tsMillis(b.requestedAt))[0] ?? null,
    [requests],
  );
  const callFirst = calls.length > 0;
  const show = !!req && !callFirst;
  const isMin = !!req && minimised === req.id;
  const requester = req && req.requestedBy !== "auto" ? staff.find((s) => s.id === req.requestedBy) : undefined;
  const asker =
    req?.source === "auto" || req?.requestedBy === "auto"
      ? "Your admin"
      : staff.find((s) => s.id === req?.requestedBy)?.name.split(" ")[0] ?? "Your admin";

  // Repeating tone until answered or minimised (max 30 s) + notification, once per request.
  useEffect(() => {
    if (!show || !req || isMin) return;
    const first = !seen.current.has(req.id);
    seen.current.add(req.id);
    if (first) {
      vibrate([60, 40, 60]);
      showNotification("update", `${asker} is asking for an update`, {
        body: "What are you working on right now?",
        tag: `update-${req.id}`,
        requireInteraction: true,
      });
    }
    const stop = startRepeating("update");
    return stop;
  }, [show, req, isMin, asker]);

  useEffect(() => {
    setAttention("update", show ? "🔔 Update requested" : null);
    return () => setAttention("update", null);
  }, [show]);

  useEffect(() => {
    if (show && !isMin) requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }, [show, isMin, req?.id]);

  const send = async () => {
    const response = text.trim();
    if (!req || !response || busy) return;
    setBusy(true);
    try {
      await updateDoc(doc(db(), "updateRequests", req.id), {
        status: "answered",
        response: response.slice(0, MAX),
        answeredAt: serverTimestamp(),
      });
      setSent(req);
      setText("");
      setMinimised(null);
      setTimeout(() => setSent(null), 1400);
    } catch {
      toast("Couldn’t send your update. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AnimatePresence>
        {(show && !isMin) || sent ? (
          <motion.div
            key={sent?.id ?? req?.id}
            role="dialog"
            aria-live="assertive"
            aria-label="Update requested"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3, ease: EASE }}
            data-top-alert
            className="fixed inset-x-0 top-0 z-50 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:pt-4"
          >
            <div className="relative mx-auto max-w-xl overflow-hidden rounded-xl border border-line bg-surface py-3.5 pl-5 pr-4 shadow-soft-lg">
              <span className="absolute inset-y-0 left-0 w-1.5 bg-brand" aria-hidden />
              {sent ? (
                <motion.p
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="py-2 text-center text-[15px] font-semibold text-success"
                >
                  Sent ✓
                </motion.p>
              ) : (
                req && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send();
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <PersonAvatar person={requester} name={requester?.name ?? "Admin"} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[15.5px] font-semibold">{asker} is asking for an update</p>
                        <p className="text-[13px] text-muted">
                          {timeAgo(req.requestedAt, now)}
                          {requests.length > 1 ? ` · ${requests.length} requests waiting` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMinimised(req.id)}
                        className="icon-btn -mr-1 -mt-0.5"
                        aria-label="Minimise"
                        title="Minimise"
                      >
                        –
                      </button>
                    </div>
                    <textarea
                      ref={input}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                      maxLength={MAX}
                      rows={3}
                      placeholder="What are you working on right now?"
                      aria-label="Your update"
                      className="input mt-3 min-h-[84px] resize-none"
                    />
                    <div className="mt-2.5 flex items-center justify-between gap-3">
                      <p className="hidden text-[12px] text-faint sm:block">Ctrl / ⌘ + Enter to send</p>
                      <button
                        disabled={busy || !text.trim()}
                        className="btn btn-primary ml-auto h-10 shrink-0 px-4"
                      >
                        {busy ? "Sending…" : "Send update"}
                      </button>
                    </div>
                  </form>
                )
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* minimised pill */}
      <AnimatePresence>
        {show && isMin && !sent && (
          <motion.button
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: EASE }}
            onClick={() => setMinimised(null)}
            data-top-alert
            className="fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex -translate-x-1/2 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-brand-strong shadow-soft-lg"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-warning" />
            Update requested · reply
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
