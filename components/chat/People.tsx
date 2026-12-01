"use client";

import { Modal } from "@/components/ui/Modal";
import { Dot, useNow } from "@/components/ui/bits";
import { initials } from "@/lib/chat";
import { isOnline, timeAgo } from "@/lib/utils";
import type { AppUser, Role } from "@/types";

export const TINT_COUNT = 6;

export interface AvatarSource {
  name: string;
  role?: Role;
  photo?: string | null;
  photoThumb?: string | null;
  avatarTint?: number | null;
}

export function Avatar({
  name,
  role,
  size = 32,
  online,
  photo,
  tint,
  ring,
}: {
  name: string;
  role?: Role;
  size?: number;
  online?: boolean;
  /** Data URL. Shown instead of initials when set. */
  photo?: string | null;
  /** 0–5: initials on a calm accent tint. */
  tint?: number | null;
  /** Thin ring around the avatar (profile header). */
  ring?: boolean;
}) {
  const hasTint = typeof tint === "number" && tint >= 0 && tint < TINT_COUNT;
  const look = photo
    ? "border-line bg-surface"
    : hasTint
      ? `tint-${tint} border-transparent`
      : role === "client"
        ? "border-transparent bg-brand-50 text-brand-strong"
        : "border-transparent bg-hover text-muted";
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className={`inline-flex h-full w-full items-center justify-center overflow-hidden rounded-full border tracking-wide ${look} ${
          ring ? "ring-2 ring-brand-100 ring-offset-[3px] ring-offset-surface" : ""
        }`}
        style={{ fontSize: Math.max(10, size * 0.34) }}
        aria-hidden
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img loading="lazy" decoding="async" src={photo} alt="" className="h-full w-full object-cover" draggable={false} />
        ) : (
          initials(name)
        )}
      </span>
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-surface ${online ? "bg-success" : "bg-faint"}`}
          style={{ width: Math.max(10, size * 0.3), height: Math.max(10, size * 0.3) }}
          aria-label={online ? "Online" : "Offline"}
        />
      )}
    </span>
  );
}

/** Avatar for a full or partial user record. */
export function PersonAvatar({
  person,
  name,
  role,
  size,
  online,
  ring,
}: {
  person?: AvatarSource | null;
  name?: string;
  role?: Role;
  size?: number;
  online?: boolean;
  ring?: boolean;
}) {
  const p = person;
  // Small avatars use the 64px thumbnail when we have it.
  const photo = size && size <= 40 ? (p?.photoThumb ?? p?.photo) : (p?.photo ?? p?.photoThumb);
  return (
    <Avatar
      name={p?.name ?? name ?? "?"}
      role={p?.role ?? role}
      size={size}
      online={online}
      photo={photo}
      tint={p?.avatarTint}
      ring={ring}
    />
  );
}

export function RoleTag({ role }: { role?: Role }) {
  if (role === "admin") return <span className="tag h-[18px] px-1.5 text-[10.5px] uppercase tracking-[0.08em]">Admin</span>;
  if (role === "client")
    return <span className="tag tag-accent h-[18px] px-1.5 text-[10.5px] uppercase tracking-[0.08em]">Client</span>;
  return null;
}

/** Tap someone's name/avatar anywhere in chat to see this and start a private chat. */
export function ProfileCard({
  person,
  me,
  onClose,
  onMessage,
}: {
  person: AppUser | null;
  me: string;
  onClose: () => void;
  onMessage: (p: AppUser) => void;
}) {
  const now = useNow();
  if (!person) return null;
  const on = isOnline(person, now);
  const skills = person.skills ?? [];
  return (
    <Modal open onClose={onClose} title="Profile" width="max-w-sm">
      <div className="flex items-center gap-4">
        <PersonAvatar person={person} size={64} ring />
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[16px] font-semibold">
            <span className="truncate">{person.name}</span>
            <RoleTag role={person.role} />
          </p>
          <p className="meta truncate">
            {person.role === "admin" ? "Administrator" : person.jobRole}
            {person.pronouns ? ` · ${person.pronouns}` : ""}
          </p>
          {person.headline && <p className="mt-0.5 truncate text-[13.5px]">{person.headline}</p>}
        </div>
      </div>
      {person.bio && <p className="mt-5 whitespace-pre-wrap text-[14px] text-muted">{person.bio}</p>}
      {skills.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {skills.map((s) => (
            <span key={s} className="tag">
              {s}
            </span>
          ))}
        </div>
      )}
      <dl className="list mt-6">
        <div className="list-row flex justify-between py-3">
          <dt className="label">Status</dt>
          <dd className="meta flex items-center gap-2">
            <Dot on={on} />
            {on ? "Online" : person.lastSeen ? `Seen ${timeAgo(person.lastSeen, now)}` : "Offline"}
          </dd>
        </div>
        {person.location && (
          <div className="list-row flex justify-between gap-4 py-3">
            <dt className="label">Location</dt>
            <dd className="meta truncate">{person.location}</dd>
          </div>
        )}
        <div className="list-row flex justify-between py-3">
          <dt className="label">Login ID</dt>
          <dd className="meta">@{person.loginId}</dd>
        </div>
      </dl>
      {person.id !== me && (
        <button className="btn btn-primary mt-6 w-full" onClick={() => onMessage(person)}>
          Message {person.name.split(" ")[0]}
        </button>
      )}
    </Modal>
  );
}
