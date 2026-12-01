"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import dynamic from "next/dynamic";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Menu } from "@/components/chat/ChatActions";
import { PersonAvatar, RoleTag } from "@/components/chat/People";
import { DOC_ACCEPT, IMAGE_ACCEPT } from "@/lib/attachments";
import { EVERYONE, MAX_MESSAGE } from "@/lib/chat";

/** Loaded only when the picker opens (the emoji data stays out of the main bundle). */
const EmojiPicker = dynamic(() => import("@/components/chat/EmojiPicker"), { ssr: false });
import type { PersonLite, ReplyRef } from "@/types";

/** Drafts survive switching conversations (in memory only). */
const drafts = new Map<string, string>();

export interface ComposerHandle {
  focus: () => void;
  setText: (t: string) => void;
}

interface Props {
  conversationId: string;
  /** People who can be @mentioned here. Empty = mentions off (1:1 chats). */
  candidates: PersonLite[];
  allowEveryone: boolean;
  replyTo: ReplyRef | null;
  onCancelReply: () => void;
  onSend: (text: string) => void;
  onTyping: () => void;
  onStopTyping: () => void;
  /** Photos / documents picked, pasted or dropped. */
  onFiles?: (files: File[]) => void;
}

interface Popover {
  start: number; // index of "@"
  query: string;
  index: number;
}

const EVERYONE_ROW: PersonLite = { id: EVERYONE, name: "everyone", role: "admin", jobRole: "Notify everyone in Team" };

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { conversationId, candidates, allowEveryone, replyTo, onCancelReply, onSend, onTyping, onStopTyping, onFiles },
  ref,
) {
  const [text, setTextState] = useState(() => drafts.get(conversationId) ?? "");
  const [pop, setPop] = useState<Popover | null>(null);
  const [coarse, setCoarse] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [clipOpen, setClipOpen] = useState(false);
  const listId = `mentions-${conversationId}`;

  const setText = (t: string) => {
    setTextState(t);
    if (t) drafts.set(conversationId, t);
    else drafts.delete(conversationId);
  };

  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus(), setText }), [conversationId]);

  useEffect(() => {
    setTextState(drafts.get(conversationId) ?? "");
    setPop(null);
  }, [conversationId]);

  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const on = () => setCoarse(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // Grow with the content (up to ~6 lines).
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);

  const matches = useMemo(() => {
    if (!pop) return [];
    const q = pop.query.toLowerCase();
    const list = allowEveryone ? [EVERYONE_ROW, ...candidates] : candidates;
    return list
      .filter((p) => {
        const n = p.name.toLowerCase();
        return !q || n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q));
      })
      .slice(0, 6);
  }, [pop, candidates, allowEveryone]);

  /** Look back from the caret for "@query" (start of text or after whitespace). */
  const detect = (value: string, caret: number) => {
    if (!candidates.length && !allowEveryone) return setPop(null);
    const before = value.slice(0, caret);
    const at = before.lastIndexOf("@");
    if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return setPop(null);
    const query = before.slice(at + 1);
    if (query.length > 30 || /\n/.test(query) || (query.match(/ /g)?.length ?? 0) > 1) return setPop(null);
    setPop((p) => ({ start: at, query, index: p && p.start === at ? Math.min(p.index, 5) : 0 }));
  };

  const choose = (p: PersonLite) => {
    if (!pop) return;
    const caret = input.current?.selectionStart ?? text.length;
    const insert = `@${p.name} `;
    const next = text.slice(0, pop.start) + insert + text.slice(caret);
    setText(next);
    setPop(null);
    const pos = pop.start + insert.length;
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(pos, pos);
    });
  };

  /** Inserts at the caret (or replaces the selection). */
  const insert = (snippet: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + snippet + text.slice(end)).slice(0, MAX_MESSAGE);
    setText(next);
    const pos = start + snippet.length;
    requestAnimationFrame(() => {
      if (window.matchMedia("(pointer: fine)").matches) el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  const pickFiles = (list: FileList | null) => {
    if (list?.length) onFiles?.([...list]);
  };

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    onSend(body);
    setText("");
    setPop(null);
    input.current?.focus();
  };

  const open = pop !== null && matches.length > 0;

  return (
    <form
      className="relative shrink-0 border-t border-line bg-surface px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5 sm:pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* @mention autocomplete */}
      <AnimatePresence>
        {open && (
          <motion.ul
            id={listId}
            role="listbox"
            aria-label="Mention someone"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="absolute bottom-full left-3 right-3 z-20 mb-2 max-w-sm overflow-hidden rounded-lg border border-line bg-surface py-1 sm:left-5"
          >
            {matches.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${p.id}`}
                role="option"
                aria-selected={i === pop!.index}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus in the textarea
                  choose(p);
                }}
                onMouseEnter={() => setPop((x) => (x ? { ...x, index: i } : x))}
                className={`flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors duration-150 ${
                  i === pop!.index ? "bg-accent-bg" : ""
                }`}
              >
                {p.id === EVERYONE ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-[12px] text-muted">@</span>
                ) : (
                  <PersonAvatar person={p} size={28} />
                )}
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13.5px] ${i === pop!.index ? "text-accent" : ""}`}>
                    {p.id === EVERYONE ? "@everyone" : p.name}
                  </span>
                  <span className="block truncate text-[12px] text-muted">
                    {p.id === EVERYONE ? p.jobRole : p.role === "admin" ? "Administrator" : p.role === "client" ? "Client" : p.jobRole}
                  </span>
                </span>
                <RoleTag role={p.id === EVERYONE ? undefined : p.role} />
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>

      {/* reply preview */}
      <AnimatePresence initial={false}>
        {replyTo && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="mb-2 flex items-start gap-3 rounded-lg border-l-2 border-accent bg-accent-bg/60 py-1.5 pl-3 pr-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-accent">Replying to {replyTo.senderName}</p>
                <p className="truncate text-[13px] text-muted">{replyTo.text}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm h-7 px-2" onClick={onCancelReply} aria-label="Cancel reply">
                ×
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* emoji picker (popover / bottom sheet) */}
      <AnimatePresence>
        {emojiOpen && <EmojiPicker onPick={insert} onClose={() => setEmojiOpen(false)} />}
      </AnimatePresence>

      <div className="flex items-end gap-1.5 sm:gap-2">
        <button
          type="button"
          data-emoji-toggle
          className={`btn btn-ghost h-10 w-9 shrink-0 px-0 text-[19px] ${emojiOpen ? "bg-hover" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setEmojiOpen((v) => !v)}
          aria-label="Emoji"
          aria-expanded={emojiOpen}
        >
          <svg viewBox="0 0 20 20" className="h-[19px] w-[19px] text-muted" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
            <circle cx="10" cy="10" r="7.5" />
            <path d="M7 12.2c.8 1 1.8 1.5 3 1.5s2.2-.5 3-1.5" strokeLinecap="round" />
            <circle cx="7.5" cy="8.3" r=".9" fill="currentColor" stroke="none" />
            <circle cx="12.5" cy="8.3" r=".9" fill="currentColor" stroke="none" />
          </svg>
        </button>
        {onFiles && (
          <div className="relative shrink-0">
            <button
              type="button"
              className={`btn btn-ghost h-10 w-9 px-0 ${clipOpen ? "bg-hover" : ""}`}
              onClick={() => setClipOpen((v) => !v)}
              aria-label="Attach"
              aria-haspopup="menu"
              aria-expanded={clipOpen}
            >
              <svg viewBox="0 0 20 20" className="h-[18px] w-[18px] -rotate-45 text-muted" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
                <path d="M6 10.5V6a4 4 0 0 1 8 0v8a2.5 2.5 0 0 1-5 0V6.8a1 1 0 0 1 2 0V13" strokeLinecap="round" />
              </svg>
            </button>
            <Menu
              open={clipOpen}
              onClose={() => setClipOpen(false)}
              align="left"
              className="!bottom-full !top-auto mb-2"
              items={[
                { label: "Photos", onClick: () => photos.current?.click() },
                { label: "Document", onClick: () => docs.current?.click() },
              ]}
            />
            <input
              ref={photos}
              type="file"
              accept={IMAGE_ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={docs}
              type="file"
              accept={DOC_ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        )}
        <textarea
          ref={input}
          className="input min-h-10 resize-none"
          rows={1}
          placeholder={candidates.length ? "Message · type @ to mention" : "Message"}
          value={text}
          maxLength={MAX_MESSAGE}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${matches[pop!.index]?.id}` : undefined}
          aria-label="Message"
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (files.length && onFiles) {
              e.preventDefault();
              onFiles(files);
            }
          }}
          onChange={(e) => {
            setText(e.target.value);
            detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
            if (e.target.value.trim()) onTyping();
            else onStopTyping();
          }}
          onSelect={(e) => detect(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
          onBlur={() => {
            // Small delay so a tap on a suggestion still lands on phones.
            setTimeout(() => setPop(null), 120);
            onStopTyping();
          }}
          onKeyDown={(e) => {
            if (open) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const d = e.key === "ArrowDown" ? 1 : -1;
                setPop((p) => (p ? { ...p, index: (p.index + d + matches.length) % matches.length } : p));
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                choose(matches[pop!.index] ?? matches[0]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setPop(null);
                return;
              }
            }
            if (e.key === "Escape" && replyTo) {
              onCancelReply();
              return;
            }
            // Desktop: Enter sends, Shift+Enter is a new line. Phones: Enter is a new line.
            if (e.key === "Enter" && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          className="btn btn-primary h-10 w-10 shrink-0 px-0 sm:w-auto sm:px-3.5"
          disabled={!text.trim()}
          aria-label="Send"
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4 sm:hidden" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
            <path d="M2 8h11M9 3.5 13.5 8 9 12.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>
      <p className="mt-1.5 hidden text-[11.5px] text-faint sm:block">
        Enter to send · Shift + Enter for a new line{candidates.length ? " · @ to mention" : ""}
        {onFiles ? " · paste or drop files to attach" : ""}
      </p>
    </form>
  );
});
