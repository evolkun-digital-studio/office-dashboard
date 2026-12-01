"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { useInbox, type MentionAlert } from "@/components/chat/InboxProvider";
import { Avatar } from "@/components/chat/People";
import { useNow } from "@/components/ui/bits";
import { setAttention } from "@/lib/attention";
import { EVERYONE, tokenize } from "@/lib/chat";

const VISIBLE = 3;
const AUTO_DISMISS_MS = 10_000;
const EASE = [0.25, 0.1, 0.25, 1] as const;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Someone";

function ago(at: number, now: number) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

/**
 * "Priya mentioned you": in-app pop-ups for @mentions, on any page (admin, dashboard, client).
 * Top-right on desktop, top-centre full width on phones, below the cabin-call / update-request
 * pop-ups (which keep priority). Max 3 stacked, auto-dismiss after 10 s (paused on hover/focus
 * and while the tab is hidden), Esc dismisses the top one. Detection, sounds and the browser
 * notification live in InboxProvider; this renders the stack and flashes the tab title.
 */
export function MentionToast() {
  const { mentionAlerts: alerts, dismissMention, dismissAllMentions } = useInbox();
  const router = useRouter();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const top = useTopOffset(alerts.length > 0);
  const stack = useRef<HTMLDivElement>(null);
  const paused = hovered || focused || hidden;

  const shown = alerts.slice(0, VISIBLE);
  const more = alerts.length - shown.length;

  const open = useCallback(
    (a: MentionAlert) => {
      dismissMention(a.id);
      router.push(a.href);
    },
    [dismissMention, router],
  );

  // Pause timers while the tab is hidden; flash the title for the newest mention meanwhile.
  useEffect(() => {
    const sync = () => setHidden(document.visibilityState === "hidden");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  const newest = alerts[0];
  useEffect(() => {
    if (newest && hidden) setAttention("mention", `🔔 ${firstName(newest.byName)} mentioned you`);
    else setAttention("mention", null);
  }, [newest, hidden]);
  useEffect(() => () => setAttention("mention", null), []);

  // Esc dismisses the top pop-up (unless a dialog or a text field has it).
  useEffect(() => {
    if (!newest) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const inStack = !!stack.current?.contains(document.activeElement);
      const el = e.target as HTMLElement | null;
      const editing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      const dialog = document.querySelector("[role='dialog'], [role='alertdialog']");
      if (inStack || (!editing && !dialog)) dismissMention(newest.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newest, dismissMention]);

  return (
    <div
      ref={stack}
      role="status"
      aria-live="polite"
      aria-label="Mentions"
      className="pointer-events-none fixed inset-x-0 z-40 flex flex-col items-stretch gap-2 px-3 transition-[top] duration-300 sm:left-auto sm:right-4 sm:w-[360px] sm:px-0"
      style={{ top }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <AnimatePresence initial={false}>
        {shown.map((a) => (
          <MentionCard key={a.id} alert={a} paused={paused} onOpen={open} onDismiss={dismissMention} />
        ))}
        {more > 0 && (
          <motion.div
            key="more"
            layout
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="pointer-events-auto flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-2 text-[13px] text-muted shadow-soft"
          >
            <span>
              +{more} more mention{more === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onClick={dismissAllMentions}
              className="-mr-2 cursor-pointer rounded-md px-2 py-1 text-[13px] text-muted transition-colors duration-200 hover:bg-hover hover:text-fg"
            >
              Clear all
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MentionCard({
  alert: a,
  paused,
  onOpen,
  onDismiss,
}: {
  alert: MentionAlert;
  paused: boolean;
  onOpen: (a: MentionAlert) => void;
  onDismiss: (id: string) => void;
}) {
  const { uid, profile } = useSession();
  const now = useNow(15_000);
  const left = useRef(AUTO_DISMISS_MS);

  // Auto-dismiss after 10 s of being on screen; the clock stops while paused.
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const t = setTimeout(() => onDismiss(a.id), left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(1500, left.current - (Date.now() - started));
    };
  }, [paused, a.id, onDismiss]);

  const tokens = tokenize(a.text, [
    ...(profile?.name ? [{ id: uid, name: profile.name }] : []),
    { id: EVERYONE, name: "everyone" },
  ]);
  const who = firstName(a.byName);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.2, ease: EASE } }}
      transition={{ duration: 0.25, ease: EASE }}
      onClick={() => onOpen(a)}
      className="pointer-events-auto relative flex cursor-pointer gap-3 overflow-hidden rounded-xl border border-line bg-surface py-3.5 pl-5 pr-4 shadow-soft-lg transition-colors duration-200 hover:bg-hover"
    >
      <span className="absolute inset-y-0 left-0 w-1.5 bg-brand" aria-hidden />
      <Avatar name={a.byName} role={a.senderRole} photo={a.photo} tint={a.tint} size={38} />
      <div className="min-w-0 flex-1 pr-5">
        <p className="truncate text-[14.5px] font-semibold">{who} mentioned you</p>
        <p className="meta truncate">in {a.room}</p>
        {a.text && (
          <p className="mt-1.5 line-clamp-2 break-words text-[13.5px] text-fg/85">
            {tokens.map((t, i) =>
              t.kind === "mention" ? (
                <span key={i} className="rounded bg-brand-50 px-1 py-px font-medium text-brand-strong">
                  {t.text}
                </span>
              ) : (
                <span key={i}>{t.text}</span>
              ),
            )}
          </p>
        )}
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[12px] text-faint">{ago(a.at, now)}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(a);
            }}
            className="btn btn-primary btn-sm -my-1 h-8"
          >
            Reply
          </button>
        </div>
      </div>
      <button
        type="button"
        aria-label={`Dismiss mention from ${who}`}
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(a.id);
        }}
        className="absolute right-2 top-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[16px] leading-none text-muted transition-colors duration-200 hover:bg-hover hover:text-fg"
      >
        ×
      </button>
    </motion.div>
  );
}

/**
 * Where the stack starts: just below the header, or below the cabin-call / update-request
 * pop-ups ([data-top-alert]) when one is showing, so those keep priority.
 */
function useTopOffset(active: boolean) {
  const [top, setTop] = useState<string>("calc(var(--header-h, 56px) + 0.75rem)");
  useEffect(() => {
    if (!active) return;
    const measure = () => {
      let bottom = 0;
      document.querySelectorAll<HTMLElement>("[data-top-alert]").forEach((el) => {
        bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
      });
      setTop(bottom > 0 ? `${Math.round(bottom + 8)}px` : "calc(var(--header-h, 56px) + 0.75rem)");
    };
    measure();
    const t = setInterval(measure, 400);
    window.addEventListener("resize", measure);
    return () => {
      clearInterval(t);
      window.removeEventListener("resize", measure);
    };
  }, [active]);
  return top;
}
