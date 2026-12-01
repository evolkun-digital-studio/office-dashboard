"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityProvider, useActivity } from "@/components/activity/ActivityProvider";
import { useSession } from "@/components/auth/SessionProvider";
import { useInboxSummary } from "@/components/chat/InboxProvider";
import { PersonAvatar } from "@/components/chat/People";
import { SearchPalette } from "@/components/layout/SearchPalette";
import { MenuItem, Popover } from "@/components/layout/Popover";
import { emitCreate, isActivePath, isFullScreenRoute, navFor, titleFor, type NavItem } from "@/components/layout/nav";
import { NotificationEnrollment, useDevicePush } from "@/components/notify/NotificationEnrollment";
import { SoundButton, SoundNudge } from "@/components/notify/SoundBanner";
import { useDarkMode } from "@/components/ui/bits";
import {
  IconArrowLeft,
  IconArrowRight,
  IconBell,
  IconClock,
  IconHelp,
  IconLogout,
  IconMoon,
  IconMore,
  IconPlus,
  IconSearch,
  IconSidebar,
  IconSun,
  IconUser,
  IconVolume,
} from "@/components/ui/icons";
import { LogoMark } from "@/components/ui/Logo";
import { useOfficeInstall } from "@/components/pwa/PwaProvider";
import type { Role } from "@/types";

export { isFullScreenRoute } from "@/components/layout/nav";

const HISTORY_KEY = "pageHistory";
/** Phones show at most this many primary tabs; the rest move into "More". */
const MOBILE_TABS = 5;
const RAIL_KEY = "railHidden";

/**
 * The app window: a dodger-blue frame with a left rail and a top bar, and the page in a white
 * rounded panel. On phones the rail becomes a bottom tab bar and the panel goes edge to edge.
 */
export function AppShell({ role, children }: { role: Role; children: React.ReactNode }) {
  return (
    <ActivityProvider>
      <Shell role={role}>{children}</Shell>
    </ActivityProvider>
  );
}

function Shell({ role, children }: { role: Role; children: React.ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const nav = navFor(role);
  const full = isFullScreenRoute(pathname);
  const topbar = useRef<HTMLElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [railHidden, setRailHidden] = useState(false);
  // On phones an open conversation takes the whole screen (it has its own back button).
  const immersive = full && role !== "client" && !!params.get("c");

  useViewportVars(topbar);
  useRecordHistory(pathname);

  // The panel scrolls (not the window): start each page at the top, or at its #hash target.
  useEffect(() => {
    document.querySelector("[data-scroll-root]")?.scrollTo({ top: 0 });
    const hash = window.location.hash;
    if (!hash || hash.length < 2) return;
    const t = setTimeout(() => {
      try {
        document.querySelector(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch {}
    }, 450);
    return () => clearTimeout(t);
  }, [pathname]);

  useEffect(() => {
    try {
      setRailHidden(localStorage.getItem(RAIL_KEY) === "1");
    } catch {}
  }, []);
  const toggleRail = () =>
    setRailHidden((v) => {
      try {
        localStorage.setItem(RAIL_KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });

  // Ctrl/Cmd+K opens search anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="app-frame fixed inset-x-0 flex flex-col overflow-hidden"
      style={{ top: "var(--vv-top, 0px)", height: "var(--vv-height, 100dvh)" }}
    >
      <div className="flex min-h-0 flex-1">
        {!railHidden && <Rail role={role} />}
        {/* White content area: top bar + page. Only its top-left corner is rounded, where it meets the rail. */}
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface ${
            railHidden ? "" : "md:rounded-tl-[12px] md:border-l md:border-line"
          }`}
        >
        <TopBar
          ref={topbar}
          base={nav.base}
          title={titleFor(pathname)}
          onSearch={() => setSearchOpen(true)}
          onToggleRail={toggleRail}
          railHidden={railHidden}
          hiddenOnMobile={immersive}
        />
        <main id="main" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface">
          {full ? (
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          ) : (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain" data-scroll-root>
              <div className="mx-auto w-full max-w-[1240px] px-4 pb-24 pt-6 sm:px-8 sm:pt-7 md:pb-12">{children}</div>
            </div>
          )}
        </main>
        </div>
      </div>
      {!immersive && <MobileTabBar role={role} />}
      <SoundNudge />
      <NotificationEnrollment />
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

/* ---------------- rail ---------------- */

function useBadge(item: NavItem) {
  const { unreadCount } = useInboxSummary();
  const { unreadCount: activity } = useActivity();
  return item.badge === "chat" ? unreadCount : item.badge === "activity" ? activity : 0;
}

function Badge({ n, className = "", onLight }: { n: number; className?: string; onLight?: boolean }) {
  if (!n) return null;
  return (
    <span
      className={`pointer-events-none absolute inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10.5px] font-semibold leading-none text-white ring-2 ${onLight ? "ring-surface" : "ring-[var(--rail)]"} ${className}`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

function RailButton({ item, active }: { item: NavItem; active: boolean }) {
  const n = useBadge(item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      aria-label={n ? `${item.label}, ${n} unread` : item.label}
      className="group flex w-full flex-col items-center gap-1 py-1.5 text-white"
    >
      <span
        className={`relative flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors duration-150 ${
          active ? "bg-white/14" : "group-hover:bg-white/10"
        }`}
      >
        <Icon size={20} />
        <Badge n={n} className="-right-1.5 -top-1.5" />
      </span>
      <span className={`text-[11px] font-medium leading-none ${active ? "opacity-100" : "opacity-85"}`}>{item.label}</span>
    </Link>
  );
}

function Rail({ role }: { role: Role }) {
  const pathname = usePathname();
  const nav = navFor(role);
  const [moreOpen, setMoreOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const moreActive = nav.more.some((i) => isActivePath(pathname, i.href, nav.base));

  return (
    <nav aria-label="Main" className="hidden w-[72px] shrink-0 flex-col items-center pb-3 pt-[max(10px,env(safe-area-inset-top))] md:flex">
      <Link href={nav.base} aria-label="Office home" className="mb-3 rounded-[10px] transition-transform duration-150 hover:scale-[1.03]">
        <LogoMark size={40} tile="glass" />
      </Link>
      <div className="flex w-full flex-col items-center gap-1.5">
        {nav.primary.map((item) => (
          <RailButton key={item.href} item={item} active={isActivePath(pathname, item.href, nav.base)} />
        ))}
        <div className="relative w-full">
          <button
            type="button"
            data-popover-trigger
            onClick={() => setMoreOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            className="group flex w-full cursor-pointer flex-col items-center gap-1 py-1.5 text-white"
          >
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors duration-150 ${
                moreActive || moreOpen ? "bg-white/14" : "group-hover:bg-white/10"
              }`}
            >
              <IconMore size={20} />
            </span>
            <span className="text-[11px] font-medium leading-none opacity-85">More</span>
          </button>
          <NavMenu items={nav.more} open={moreOpen} onClose={() => setMoreOpen(false)} className="left-[64px] top-0" />
        </div>
      </div>

      <div className="mt-auto flex flex-col items-center gap-3">
        <div className="relative">
          <button
            type="button"
            data-popover-trigger
            onClick={() => setCreateOpen((v) => !v)}
            aria-label="Create"
            aria-haspopup="menu"
            aria-expanded={createOpen}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/18 text-white ring-1 ring-white/25 transition-colors duration-150 hover:bg-white/28"
          >
            <IconPlus size={20} />
          </button>
          <CreateMenu role={role} open={createOpen} onClose={() => setCreateOpen(false)} className="bottom-0 left-[56px]" />
        </div>
        <AccountButton className="bottom-0 left-[56px]" />
      </div>
    </nav>
  );
}

function NavMenu({ items, open, onClose, className }: { items: NavItem[]; open: boolean; onClose: () => void; className: string }) {
  const router = useRouter();
  return (
    <Popover open={open} onClose={onClose} label="More pages" className={className}>
      {items.map((i) => {
        const Icon = i.icon;
        return (
          <MenuItem
            key={i.href}
            icon={<Icon size={18} />}
            onClick={() => {
              onClose();
              router.push(i.href);
            }}
          >
            {i.label}
          </MenuItem>
        );
      })}
    </Popover>
  );
}

function CreateMenu({ role, open, onClose, className }: { role: Role; open: boolean; onClose: () => void; className: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const nav = navFor(role);
  return (
    <Popover open={open} onClose={onClose} label="Create" className={className}>
      <p className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-muted">Create</p>
      {nav.create.map((c) => (
        <MenuItem
          key={c.label}
          icon={<IconPlus size={18} />}
          onClick={() => {
            onClose();
            const target = c.href.split(/[?#]/)[0];
            if (c.intent && target === pathname) emitCreate(c.intent);
            else router.push(c.href);
          }}
        >
          {c.label}
        </MenuItem>
      ))}
    </Popover>
  );
}

function AccountButton({ className, size = 36, onLight }: { className: string; size?: number; onLight?: boolean }) {
  const { profile, role, logout } = useSession();
  const pushEnabled = useDevicePush();
  const { available: canInstall, busy: installing, install } = useOfficeInstall();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dark, toggleDark] = useDarkMode();
  const base = navFor(role).base;
  return (
    <div className="relative">
      <button
        type="button"
        data-popover-trigger
        onClick={() => setOpen((v) => !v)}
        aria-label={pushEnabled ? "Your account" : "Your account, notifications are off"}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`relative flex cursor-pointer rounded-[10px] ring-2 transition-shadow duration-150 ${onLight ? "ring-line hover:ring-brand/40" : "ring-white/30 hover:ring-white/60"}`}
      >
        <span className="overflow-hidden rounded-[10px]">
          {profile ? <PersonAvatar person={profile} size={size} /> : <span className="block bg-white/20" style={{ width: size, height: size }} />}
        </span>
        {!pushEnabled && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-surface" aria-hidden />}
        <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-success ring-2 ${onLight ? "ring-surface" : "ring-[var(--rail)]"}`} aria-hidden />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} label="Account" className={className}>
        {profile && (
          <div className="mb-1 flex items-center gap-3 border-b border-line px-2.5 pb-2.5 pt-1.5">
            <PersonAvatar person={profile} size={36} />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold">{profile.name}</p>
              <p className="flex items-center gap-1.5 truncate text-[12.5px] text-muted">
                <span className="h-2 w-2 rounded-full bg-success" /> Active
              </p>
            </div>
          </div>
        )}
        <MenuItem
          icon={<IconUser size={18} />}
          onClick={() => {
            setOpen(false);
            router.push(`${base}/profile`);
          }}
        >
          Profile
        </MenuItem>
        <MenuItem
          icon={<IconVolume size={18} />}
          onClick={() => {
            setOpen(false);
            router.push(`${base}/profile#notifications`);
          }}
        >
          Notifications &amp; sounds
        </MenuItem>
        {canInstall && <MenuItem icon={<span aria-hidden>↓</span>} onClick={() => { setOpen(false); void install(); }} hint={installing ? "Opening…" : undefined}>Install Office app</MenuItem>}
        <MenuItem icon={dark ? <IconSun size={18} /> : <IconMoon size={18} />} onClick={toggleDark} hint={dark ? "On" : "Off"}>
          Dark mode
        </MenuItem>
        <div className="my-1 border-t border-line" />
        <MenuItem icon={<IconLogout size={18} />} onClick={() => void logout()} danger>
          Sign out
        </MenuItem>
      </Popover>
    </div>
  );
}

/* ---------------- top bar ---------------- */

function TopBar({
  ref,
  base,
  title,
  onSearch,
  onToggleRail,
  railHidden,
  hiddenOnMobile,
}: {
  ref: React.Ref<HTMLElement>;
  base: string;
  title: string;
  onSearch: () => void;
  onToggleRail: () => void;
  railHidden: boolean;
  hiddenOnMobile: boolean;
}) {
  const router = useRouter();
  const { unreadCount } = useActivity();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const iconBtn =
    "flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-field hover:text-fg";

  return (
    <header
      ref={ref}
      className={`shrink-0 border-b border-line bg-surface pt-[env(safe-area-inset-top)] text-fg md:pt-0 ${hiddenOnMobile ? "max-md:hidden" : ""}`}
    >
      {/* desktop */}
      <div className="hidden h-[52px] items-center gap-1 px-2 md:flex">
        <div className="flex w-[260px] shrink-0 items-center gap-0.5 pl-1">
          <button type="button" className={iconBtn} onClick={onToggleRail} aria-label={railHidden ? "Show sidebar" : "Hide sidebar"} aria-pressed={!railHidden}>
            <IconSidebar size={18} />
          </button>
          <button type="button" className={iconBtn} onClick={() => router.back()} aria-label="Back">
            <IconArrowLeft size={18} />
          </button>
          <button type="button" className={iconBtn} onClick={() => window.history.forward()} aria-label="Forward">
            <IconArrowRight size={18} />
          </button>
          <div className="relative">
            <button
              type="button"
              data-popover-trigger
              className={iconBtn}
              onClick={() => setHistoryOpen((v) => !v)}
              aria-label="Recent pages"
              aria-haspopup="menu"
              aria-expanded={historyOpen}
            >
              <IconClock size={18} />
            </button>
            <HistoryMenu open={historyOpen} onClose={() => setHistoryOpen(false)} />
          </div>
        </div>
        <button
          type="button"
          onClick={onSearch}
          className="mx-auto flex h-9 w-full max-w-[640px] cursor-pointer items-center gap-2 rounded-lg border border-transparent bg-field px-3 text-left text-[13.5px] text-placeholder outline-none transition-[background-color,border-color,box-shadow] duration-150 hover:bg-hover focus-visible:border-brand focus-visible:bg-surface focus-visible:shadow-[0_0_0_3px_rgba(30,144,255,.15)]"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <IconSearch size={16} />
          <span className="flex-1 truncate">Search Office</span>
          <kbd className="rounded border border-line bg-surface px-1.5 text-[10.5px] text-placeholder">Ctrl K</kbd>
        </button>
        <div className="flex w-[260px] shrink-0 items-center justify-end gap-0.5 pr-1">
          <div className="relative">
            <button
              type="button"
              data-popover-trigger
              className={iconBtn}
              onClick={() => setHelpOpen((v) => !v)}
              aria-label="Help and shortcuts"
              aria-haspopup="menu"
              aria-expanded={helpOpen}
            >
              <IconHelp size={18} />
            </button>
            <Popover open={helpOpen} onClose={() => setHelpOpen(false)} label="Help" className="right-0 top-10 w-[280px]">
              <p className="px-2.5 pb-1 pt-1.5 text-[13px] font-semibold">Keyboard shortcuts</p>
              <Shortcut keys="Ctrl K">Search Office</Shortcut>
              <Shortcut keys="↑ ↓">Move between chats</Shortcut>
              <Shortcut keys="Esc">Close a panel or pop-up</Shortcut>
              <Shortcut keys="Ctrl Enter">Send an update</Shortcut>
            </Popover>
          </div>
          <SoundButton className={iconBtn} />
          <Link href={`${base}/activity`} className={`${iconBtn} relative`} aria-label={unreadCount ? `Activity, ${unreadCount} unread` : "Activity"}>
            <IconBell size={18} />
            <Badge n={unreadCount} onLight className="-right-0.5 -top-0.5 h-4 min-w-4 text-[9.5px]" />
          </Link>
        </div>
      </div>

      {/* phones */}
      <div className="flex h-[52px] items-center gap-2 px-3 md:hidden">
        <Link href={base} aria-label="Office home" className="shrink-0">
          <LogoMark size={32} />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{title}</h1>
        <SoundButton className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-field" />
        <button type="button" onClick={onSearch} className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-field" aria-label="Search Office">
          <IconSearch size={20} />
        </button>
        <AccountButton className="right-0 top-12" size={32} onLight />
      </div>
    </header>
  );
}

function Shortcut({ keys, children }: { keys: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 px-2.5 text-[13.5px]">
      <span>{children}</span>
      <kbd className="rounded border border-line bg-surface-2 px-1.5 text-[11px] text-muted">{keys}</kbd>
    </div>
  );
}

function HistoryMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [items, setItems] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    try {
      setItems(JSON.parse(sessionStorage.getItem(HISTORY_KEY) ?? "[]") as string[]);
    } catch {
      setItems([]);
    }
  }, [open]);
  return (
    <Popover open={open} onClose={onClose} label="Recent pages" className="left-0 top-10 w-[240px]">
      <p className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-muted">Recent</p>
      {items.length === 0 && <p className="px-2.5 py-2 text-[13px] text-muted">Nothing yet.</p>}
      {items.map((p) => (
        <MenuItem
          key={p}
          icon={<IconClock size={16} />}
          onClick={() => {
            onClose();
            router.push(p);
          }}
        >
          {titleFor(p)}
        </MenuItem>
      ))}
    </Popover>
  );
}

function useRecordHistory(pathname: string) {
  useEffect(() => {
    try {
      const list = JSON.parse(sessionStorage.getItem(HISTORY_KEY) ?? "[]") as string[];
      const next = [pathname, ...list.filter((p) => p !== pathname)].slice(0, 8);
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {}
  }, [pathname]);
}

/* ---------------- phones: bottom tab bar ---------------- */

function MobileTabBar({ role }: { role: Role }) {
  const pathname = usePathname();
  const nav = navFor(role);
  const [moreOpen, setMoreOpen] = useState(false);
  const tabs = nav.primary.slice(0, MOBILE_TABS);
  const moreItems = [...nav.primary.slice(MOBILE_TABS), ...nav.more];
  const moreActive = moreItems.some((i) => isActivePath(pathname, i.href, nav.base));
  const close = useCallback(() => setMoreOpen(false), []);
  return (
    <nav aria-label="Main" className="pb-safe relative shrink-0 border-t border-line bg-surface md:hidden">
      <div className="flex">
        {tabs.map((item) => (
          <TabButton key={item.href} item={item} active={isActivePath(pathname, item.href, nav.base)} />
        ))}
        <button
          type="button"
          data-popover-trigger
          onClick={() => setMoreOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          className={`flex min-h-[56px] flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            moreActive || moreOpen ? "text-brand-strong" : "text-muted"
          }`}
        >
          <IconMore size={22} />
          More
        </button>
      </div>
      <Popover open={moreOpen} onClose={close} label="More" className="bottom-[calc(100%+8px)] right-2 w-[240px]">
        <MobileMore role={role} onClose={close} />
      </Popover>
    </nav>
  );
}

function MobileMore({ role, onClose }: { role: Role; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const nav = navFor(role);
  return (
    <>
      {[...nav.primary.slice(MOBILE_TABS), ...nav.more].map((i) => {
        const Icon = i.icon;
        return (
          <MenuItem
            key={i.href}
            icon={<Icon size={18} />}
            onClick={() => {
              onClose();
              router.push(i.href);
            }}
          >
            {i.label}
          </MenuItem>
        );
      })}
      <div className="my-1 border-t border-line" />
      {nav.create.map((c) => (
        <MenuItem
          key={c.label}
          icon={<IconPlus size={18} />}
          onClick={() => {
            onClose();
            const target = c.href.split(/[?#]/)[0];
            if (c.intent && target === pathname) emitCreate(c.intent);
            else router.push(c.href);
          }}
        >
          {c.label}
        </MenuItem>
      ))}
    </>
  );
}

function TabButton({ item, active }: { item: NavItem; active: boolean }) {
  const n = useBadge(item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      aria-label={n ? `${item.label}, ${n} unread` : item.label}
      className={`relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
        active ? "text-brand-strong" : "text-muted"
      }`}
    >
      <span className="relative">
        <Icon size={22} />
        {n > 0 && (
          <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9.5px] font-semibold leading-none text-white ring-2 ring-surface">
            {n > 99 ? "99+" : n}
          </span>
        )}
      </span>
      {item.label}
    </Link>
  );
}

/**
 * Publishes --header-h (top bar height, for pop-up offsets) and the visual viewport
 * (--vv-height / --vv-top) so the chat composer stays above the on-screen keyboard.
 */
function useViewportVars(header: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = document.documentElement;
    const el = header.current;
    const setH = () => root.style.setProperty("--header-h", `${el && el.offsetHeight > 0 ? el.offsetHeight : 0}px`);
    const ro = el ? new ResizeObserver(setH) : null;
    if (el) ro?.observe(el);
    setH();

    const vv = window.visualViewport;
    const sync = () => {
      if (!vv) return;
      root.style.setProperty("--vv-height", `${vv.height}px`);
      root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
    };
    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    return () => {
      ro?.disconnect();
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      root.style.removeProperty("--vv-height");
      root.style.removeProperty("--vv-top");
    };
  }, [header]);
}
