"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { usePrefs } from "@/components/notify/PrefsProvider";
import { PersonAvatar, RoleTag } from "@/components/chat/People";
import { Dot } from "@/components/ui/bits";
import type { PersonLite } from "@/types";

export interface InfoMember extends PersonLite {
  online?: boolean;
}

const EASE = [0.25, 0.1, 0.25, 1] as const;

/**
 * "Contact info" / "Group info": slides in from the right. A third column on wide screens,
 * an overlay on smaller ones.
 */
export function ChatInfoPanel({
  open,
  onClose,
  conversationId,
  heading,
  avatar,
  title,
  subtitle,
  about,
  members,
  extra,
  media,
  onMemberClick,
}: {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  heading: "Contact info" | "Group info" | "Project info";
  avatar: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  about?: React.ReactNode;
  members?: InfoMember[];
  extra?: React.ReactNode;
  /** Shared media & documents. */
  media?: React.ReactNode;
  onMemberClick?: (id: string) => void;
}) {
  const { isMuted, toggleMute } = usePrefs();
  const muted = isMuted(conversationId);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            className="absolute inset-0 z-20 bg-black/10 xl:hidden dark:bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.aside
            key="panel"
            aria-label={heading}
            initial={{ x: 32, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[380px] flex-col border-l border-line bg-surface xl:relative xl:z-auto xl:w-[360px] xl:shrink-0"
          >
            <div className="flex min-h-[64px] shrink-0 items-center gap-3 border-b border-line px-4">
              <button className="btn btn-ghost btn-sm -ml-1.5 w-8 px-0" onClick={onClose} aria-label="Close info">
                ×
              </button>
              <p className="text-[15px] font-medium">{heading}</p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="flex flex-col items-center border-b border-line px-6 pb-6 pt-8 text-center">
                {avatar}
                <p className="mt-4 text-[17px] font-medium">{title}</p>
                {subtitle && <div className="meta mt-1">{subtitle}</div>}
              </div>

              {about && <div className="border-b border-line px-5 py-4">{about}</div>}

              <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
                <div>
                  <p className="text-[14px]">Mute notifications</p>
                  <p className="meta text-[12.5px]">No sounds for new messages. @mentions still alert you.</p>
                </div>
                <Switch checked={muted} onChange={() => void toggleMute(conversationId)} label="Mute notifications" />
              </div>

              {media}

              {members && members.length > 0 && (
                <div className="px-5 py-4">
                  <p className="label mb-2">
                    {members.length} {members.length === 1 ? "member" : "members"}
                  </p>
                  <ul>
                    {members.map((m) => (
                      <li key={m.id}>
                        <button
                          onClick={() => onMemberClick?.(m.id)}
                          disabled={!onMemberClick || m.role === "client"}
                          className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-200 enabled:cursor-pointer enabled:hover:bg-hover"
                        >
                          <PersonAvatar person={m} size={32} online={m.online} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px]">{m.name}</span>
                            <span className="meta block truncate text-[12.5px]">
                              {m.role === "admin" ? "Administrator" : m.role === "client" ? "Client" : m.jobRole}
                            </span>
                          </span>
                          <RoleTag role={m.role} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {extra && <div className="border-t border-line px-5 py-4">{extra}</div>}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ${
        checked ? "border-accent bg-accent" : "border-line bg-hover"
      }`}
    >
      <motion.span
        layout
        transition={{ duration: 0.2, ease: EASE }}
        className={`absolute top-[2px] h-4 w-4 rounded-full ${checked ? "right-[2px] bg-white dark:bg-[#0f0f10]" : "left-[2px] bg-surface border border-line"}`}
      />
    </button>
  );
}

/** Online state line for a person, used in the panel subtitle. */
export function PresenceLine({ online, seen }: { online: boolean; seen: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Dot on={online} /> {online ? "Online" : seen ? `Seen ${seen}` : "Offline"}
    </span>
  );
}
