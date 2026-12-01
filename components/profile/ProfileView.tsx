"use client";

import dynamic from "next/dynamic";
import { AnimatePresence, m as motion } from "framer-motion";
import { memo, useId, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PersonAvatar, RoleTag } from "@/components/chat/People";
import { Dot, useNow } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { syncMyProfile } from "@/lib/admin/profile";
import { draftToPatch, LIMITS, saveProfile, type ProfileDraft } from "@/lib/profile";
import { isOnline } from "@/lib/utils";
import type { AppUser } from "@/types";
import { AvatarEditor, type AvatarChange } from "./AvatarEditor";
const ProfileAnalytics = dynamic(() => import("./ProfileAnalytics").then(m => m.ProfileAnalytics), { loading: () => <div className="min-h-64" role="status">Loading activity…</div> });
import { ProfileStats } from "./ProfileStats";
import { SecurityCard } from "./SecurityCard";
import { NotificationSettings } from "@/components/notify/NotificationSettings";

const EASE = [0.25, 0.1, 0.25, 1] as const;

/** One profile page for admins, employees and clients; adapts by role. */
export function ProfileView() {
  const { uid, role, profile } = useSession();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const staff = role !== "client";

  if (!profile) return <ProfileSkeleton />;

  const saveAvatar = async (v: AvatarChange) => {
    setAvatarOpen(false);
    try {
      // Firestore applies the write locally first, so the new avatar shows instantly.
      await saveProfile(uid, v);
      toast(v.photo ? "Photo updated" : "Avatar updated");
      void syncMyProfile();
    } catch {
      toast("Couldn’t save your photo", "error");
    }
  };

  const saveDraft = async (d: ProfileDraft): Promise<boolean> => {
    const { patch, error } = draftToPatch(d, role);
    if (error || !patch) {
      toast(error ?? "Check your details", "error");
      return false;
    }
    setEditing(false); // optimistic: the local write updates the page right away
    try {
      await saveProfile(uid, patch);
      toast("Profile saved");
      return true;
    } catch {
      toast("Couldn’t save your profile", "error");
      setEditing(true);
      return false;
    }
  };

  const since = profile.createdAt?.toDate().toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <>
      {/* ----- header ----- */}
      <section className="reveal">
        <Cover />
        <div className="px-1 sm:px-8">
          <div className="-mt-12 flex items-end justify-between gap-4 sm:-mt-14">
            <button
              onClick={() => setAvatarOpen(true)}
              className="group relative cursor-pointer rounded-full"
              aria-label="Change profile photo"
            >
              <span className="block rounded-full bg-bg p-1">
                <PersonAvatar person={profile} size={104} ring />
              </span>
              <span className="absolute inset-1 flex items-center justify-center rounded-full bg-black/40 text-[12.5px] text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                Change
              </span>
            </button>
            {!editing && (
              <button className="btn btn-sm mb-1" onClick={() => setEditing(true)}>
                Edit profile
              </button>
            )}
          </div>

          <div className="mt-4">
            <h1 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[22px] font-medium leading-tight tracking-[-0.01em] md:text-[24px]">
              {profile.name}
              <RoleTag role={role} />
              {role === "employee" && <span className="tag h-[18px] px-1.5 text-[10.5px] uppercase tracking-[0.08em]">Team</span>}
            </h1>
            {profile.headline && <p className="mt-1 text-[14.5px]">{profile.headline}</p>}
            <p className="meta mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{role === "admin" ? "Administrator" : role === "client" ? profile.jobRole || "Client" : profile.jobRole}</span>
              {profile.pronouns && <span>· {profile.pronouns}</span>}
              {staff && (
                <span className="inline-flex items-center gap-1.5">
                  · <ProfilePresence user={profile} />
                </span>
              )}
              {since && <span>· Member since {since}</span>}
            </p>
          </div>
        </div>
      </section>

      <ProfileStats />

      {/* ----- about + details ----- */}
      <div className="mt-12 grid gap-12 lg:grid-cols-[1.35fr_1fr] lg:gap-16">
        <section aria-labelledby="about-h" className="reveal">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 id="about-h" className="label">
              About
            </h2>
            {!editing && (
              <button className="btn btn-ghost btn-sm -mr-2 text-muted" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
          </div>
          <div className="border-t border-line pt-5">
            <AnimatePresence mode="wait" initial={false}>
              {editing ? (
                <motion.div
                  key="edit"
                  initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
                  transition={{ duration: 0.25, ease: EASE }}
                >
                  <EditForm profile={profile} client={!staff} onCancel={() => setEditing(false)} onSave={saveDraft} />
                </motion.div>
              ) : (
                <motion.div
                  key="view"
                  initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
                  transition={{ duration: 0.25, ease: EASE }}
                >
                  <AboutView profile={profile} client={!staff} onEdit={() => setEditing(true)} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        <aside className="reveal">
          <h2 className="label mb-2">Details</h2>
          <dl className="list">
            <ReadOnlyRow label="Name" value={profile.name} />
            {staff ? (
              <ReadOnlyRow label="Job role" value={role === "admin" ? "Administrator" : profile.jobRole} />
            ) : (
              <ReadOnlyRow label="Company" value={profile.jobRole || "—"} />
            )}
            <Row label="Login ID" value={`@${profile.loginId}`} />
            {staff && profile.location && <Row label="Location" value={profile.location} />}
            {staff && profile.phone && <Row label="Phone" value={profile.phone} />}
            {(profile.links ?? []).map((l) => (
              <Row
                key={l}
                label={staff ? "Link" : "Website"}
                value={
                  <a href={l} target="_blank" rel="noopener noreferrer" className="text-accent underline-offset-4 hover:underline">
                    {l.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </a>
                }
              />
            ))}
          </dl>
        </aside>
      </div>

      <ProfileAnalytics />

      <div className="mt-16 space-y-12">
        <div id="notifications" className="scroll-mt-6">
          <NotificationSettings />
        </div>
        <SecurityCard />
      </div>

      <AvatarEditor
        open={avatarOpen}
        name={profile.name}
        current={{ photo: profile.photo ?? null, photoThumb: profile.photoThumb ?? null, avatarTint: profile.avatarTint ?? null }}
        onClose={() => setAvatarOpen(false)}
        onSave={saveAvatar}
      />
    </>
  );
}

/* ---------------- pieces ---------------- */

/** Cover band: the app's quiet "*" grid markers as an SVG pattern. No gradients. */
function Cover() {
  const pid = `marks-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <div className="relative h-28 overflow-hidden rounded-lg border border-line bg-surface sm:h-36" aria-hidden>
      <svg className="absolute inset-0 h-full w-full text-faint">
        <defs>
          <pattern id={pid} width="36" height="36" patternUnits="userSpaceOnUse">
            <text x="18" y="22" textAnchor="middle" fontSize="11" fill="currentColor">
              *
            </text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${pid})`} opacity="0.65" />
        <line x1="0" y1="50%" x2="100%" y2="50%" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
      </svg>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="list-row flex items-baseline justify-between gap-4 py-3">
      <dt className="label shrink-0">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[14px]">{value}</dd>
    </div>
  );
}

function ReadOnlyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="list-row py-3">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="label shrink-0">{label}</dt>
        <dd className="min-w-0 truncate text-right text-[14px]">{value}</dd>
      </div>
      <p className="mt-0.5 text-right text-[12px] text-faint">Ask an admin to change this</p>
    </div>
  );
}

function AboutView({ profile, client, onEdit }: { profile: AppUser; client: boolean; onEdit: () => void }) {
  const skills = profile.skills ?? [];
  const empty = !profile.bio && !profile.headline && skills.length === 0;
  if (empty) {
    return (
      <div className="py-2">
        <p className="text-[14.5px]">Tell people a little about yourself.</p>
        <p className="meta mt-1">
          {client ? "A short bio and your company website help the team." : "A headline, a short bio and your skills show on your chat profile."}
        </p>
        <button className="btn btn-sm mt-4" onClick={onEdit}>
          Add details
        </button>
      </div>
    );
  }
  return (
    <div>
      {profile.bio ? (
        <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed">{profile.bio}</p>
      ) : (
        <p className="meta">No bio yet.</p>
      )}
      {!client && skills.length > 0 && (
        <div className="mt-5">
          <p className="label mb-2">Skills</p>
          <div className="flex flex-wrap gap-1.5">
            {skills.map((s) => (
              <span key={s} className="tag">
                {s}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EditForm({
  profile,
  client,
  onCancel,
  onSave,
}: {
  profile: AppUser;
  client: boolean;
  onCancel: () => void;
  onSave: (d: ProfileDraft) => Promise<boolean>;
}) {
  const [d, setD] = useState<ProfileDraft>(() => ({
    bio: profile.bio ?? "",
    headline: profile.headline ?? "",
    pronouns: profile.pronouns ?? "",
    location: profile.location ?? "",
    phone: profile.phone ?? "",
    skills: profile.skills ?? [],
    links: [...(profile.links ?? []), "", "", ""].slice(0, client ? 1 : LIMITS.links),
  }));
  const set = <K extends keyof ProfileDraft>(k: K, v: ProfileDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onSave(d);
        setBusy(false);
      }}
    >
      <TextField
        label={client ? "Headline" : "Headline / status"}
        value={d.headline}
        max={LIMITS.headline}
        onChange={(v) => set("headline", v)}
        placeholder={client ? "e.g. Founder, Acme Studio" : "e.g. Shipping the new checkout"}
      />
      <div>
        <span className="label mb-2 flex justify-between">
          <span>Bio</span>
          <Counter n={d.bio.length} max={LIMITS.bio} />
        </span>
        <textarea
          className="input min-h-[110px] resize-y"
          value={d.bio}
          maxLength={LIMITS.bio}
          onChange={(e) => set("bio", e.target.value)}
          placeholder="A couple of sentences about you and your work."
          aria-label="Bio"
        />
      </div>

      {!client && (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField label="Pronouns" optional value={d.pronouns} max={LIMITS.pronouns} onChange={(v) => set("pronouns", v)} placeholder="e.g. she/her" />
            <TextField label="Location" optional value={d.location} max={LIMITS.location} onChange={(v) => set("location", v)} placeholder="City" />
          </div>
          <TextField
            label="Phone"
            optional
            value={d.phone}
            max={LIMITS.phone}
            onChange={(v) => set("phone", v)}
            placeholder="Visible to the team only"
            inputMode="tel"
          />
          <SkillsInput value={d.skills} onChange={(v) => set("skills", v)} />
        </>
      )}

      <div>
        <span className="label mb-2 block">{client ? "Company website" : `Links (up to ${LIMITS.links})`}</span>
        <div className="space-y-2">
          {d.links.map((l, i) => (
            <input
              key={i}
              className="input"
              value={l}
              inputMode="url"
              placeholder="https://"
              maxLength={LIMITS.link}
              onChange={(e) => set("links", d.links.map((x, j) => (j === i ? e.target.value : x)))}
              aria-label={client ? "Company website" : `Link ${i + 1}`}
            />
          ))}
        </div>
        <p className="meta mt-1.5">Secure https:// links only.</p>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function Counter({ n, max }: { n: number; max: number }) {
  return <span className={`normal-case tracking-normal ${n > max * 0.9 ? "text-fg" : "text-faint"}`}>{n}/{max}</span>;
}

function TextField(props: {
  label: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
  placeholder?: string;
  optional?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label mb-2 flex justify-between">
        <span>
          {props.label}
          {props.optional && <span className="ml-1.5 normal-case tracking-normal text-faint">optional</span>}
        </span>
        <Counter n={props.value.length} max={props.max} />
      </label>
      <input
        id={id}
        className="input"
        value={props.value}
        maxLength={props.max}
        placeholder={props.placeholder}
        inputMode={props.inputMode}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </div>
  );
}

function SkillsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState("");
  const full = value.length >= LIMITS.skills;
  const add = (raw = text) => {
    const next = [...value];
    for (const part of raw.split(",")) {
      const s = part.trim().replace(/\s+/g, " ").slice(0, LIMITS.skill);
      if (s && next.length < LIMITS.skills && !next.some((v) => v.toLowerCase() === s.toLowerCase())) next.push(s);
    }
    if (next.length !== value.length) onChange(next);
    setText("");
  };
  return (
    <div>
      <span className="label mb-2 flex justify-between">
        <span>Skills</span>
        <span className="normal-case tracking-normal text-faint">
          {value.length}/{LIMITS.skills}
        </span>
      </span>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1.5 transition-colors duration-200 focus-within:border-fg/40">
        <AnimatePresence initial={false}>
          {value.map((s) => (
            <motion.span
              key={s}
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.2 }}
              className="tag tag-accent gap-1 pr-1"
            >
              {s}
              <button
                type="button"
                className="cursor-pointer rounded px-1 leading-none opacity-70 hover:opacity-100"
                onClick={() => onChange(value.filter((x) => x !== s))}
                aria-label={`Remove ${s}`}
              >
                ×
              </button>
            </motion.span>
          ))}
        </AnimatePresence>
        <input
          className="min-w-[8rem] flex-1 bg-transparent px-1 text-[14px] outline-none placeholder:text-faint"
          value={text}
          disabled={full}
          maxLength={LIMITS.skill}
          placeholder={full ? "That’s 10" : value.length ? "Add another" : "Type a skill, press Enter"}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Tab") {
              if (text.trim()) {
                e.preventDefault();
                add();
              }
            } else if (e.key === "Backspace" && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => add()}
          aria-label="Add a skill"
        />
      </div>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div aria-busy className="animate-pulse">
      <div className="h-28 rounded-lg border border-line bg-surface sm:h-36" />
      <div className="px-1 sm:px-8">
        <div className="-mt-12 h-[112px] w-[112px] rounded-full border border-line bg-hover sm:-mt-14" />
        <div className="mt-4 h-6 w-48 rounded bg-hover" />
        <div className="mt-2 h-4 w-72 max-w-full rounded bg-hover" />
      </div>
    </div>
  );
}


const ProfilePresence = memo(function ProfilePresence({ user }: { user: AppUser }) {
  const now = useNow();
  const on = isOnline(user, now);
  return <><Dot on={on} /> {on ? "Online" : "Away"}</>;
});
