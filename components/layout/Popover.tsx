"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect, useRef } from "react";

/**
 * A small floating menu anchored by its wrapper (position the wrapper with `className`).
 * Closes on outside click and on Esc, and returns focus to the trigger.
 */
export function Popover({
  open,
  onClose,
  className = "",
  children,
  label,
}: {
  open: boolean;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current && !ref.current.contains(t) && !(t as HTMLElement).closest?.("[data-popover-trigger]")) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        prev?.focus?.();
      }
    };
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("a,button")?.focus());
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="menu"
          aria-label={label}
          initial={{ opacity: 0, scale: 0.97, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: -2 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className={`absolute z-[70] min-w-[220px] rounded-xl border border-line bg-surface p-1.5 text-fg shadow-soft-lg ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  hint,
  danger,
  as = "button",
  href,
}: {
  icon?: React.ReactNode;
  children: React.ReactNode;
  onClick?: () => void;
  hint?: React.ReactNode;
  danger?: boolean;
  as?: "button" | "a";
  href?: string;
}) {
  const cls = `flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left text-[14px] transition-colors duration-150 hover:bg-hover focus-visible:bg-hover ${
    danger ? "text-danger" : "text-fg"
  }`;
  const body = (
    <>
      {icon && <span className="text-muted">{icon}</span>}
      <span className="flex-1">{children}</span>
      {hint && <span className="text-[12px] text-faint">{hint}</span>}
    </>
  );
  return as === "a" ? (
    <a role="menuitem" href={href} className={cls} onClick={onClick}>
      {body}
    </a>
  ) : (
    <button role="menuitem" type="button" className={cls} onClick={onClick}>
      {body}
    </button>
  );
}
