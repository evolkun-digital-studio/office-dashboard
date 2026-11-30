"use client";

import { memo, useMemo } from "react";
import { EVERYONE, tokenize } from "@/lib/chat";

/**
 * Renders plain message text: clickable links and @mention chips.
 * Text is only ever rendered as React text nodes — never as HTML.
 */
export const MessageText = memo(function MessageText({
  text,
  mentions,
  nameOf,
  me,
  onMention,
}: {
  text: string;
  mentions?: string[];
  nameOf: (uid: string) => string | undefined;
  me: string;
  /** Open a profile; omitted when the viewer can't open it (e.g. clients). */
  onMention?: (uid: string) => void;
}) {
  const tokens = useMemo(() => {
    const named = (mentions ?? [])
      .map((id) => ({ id, name: id === EVERYONE ? "everyone" : nameOf(id) ?? "" }))
      .filter((m) => m.name);
    return tokenize(text, named);
  }, [text, mentions, nameOf]);

  return (
    <>
      {tokens.map((t, i) => {
        if (t.kind === "link")
          return (
            <a
              key={i}
              href={t.href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
            >
              {t.text}
            </a>
          );
        if (t.kind === "mention") {
          const self = t.id === me || t.id === EVERYONE;
          const cls = `inline rounded px-1 py-px text-[0.95em] ${self ? "bg-accent text-white dark:text-[#0f0f10]" : "bg-accent-bg text-accent"}`;
          return onMention && t.id !== EVERYONE ? (
            <button
              key={i}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMention(t.id);
              }}
              className={`${cls} cursor-pointer transition-opacity duration-200 hover:opacity-80`}
            >
              {t.text}
            </button>
          ) : (
            <span key={i} className={cls}>
              {t.text}
            </span>
          );
        }
        return <span key={i}>{t.text}</span>;
      })}
    </>
  );
});
