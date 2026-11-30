"use client";

import { useEffect, useState } from "react";

/** Thin rule with small "*" marks — the quiet grid markers from the reference. */
export function Marks({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`flex select-none justify-between text-[11px] leading-none text-faint ${className}`}>
      <span>*</span>
      <span className="hidden sm:inline">*</span>
      <span>*</span>
    </div>
  );
}

export function PageHeader({
  label,
  title,
  description,
  actions,
}: {
  label?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="reveal mb-7 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {label && <p className="mb-1.5 text-[12.5px] font-medium text-brand-strong">{label}</p>}
        <h1 className="page-title">{title}</h1>
        {description && <p className="meta mt-1 max-w-xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="list-row px-4 py-10 text-center text-[14px] text-muted">{children}</p>;
}

export function Dot({ on }: { on: boolean }) {
  return (
    <span
      aria-label={on ? "Online" : "Offline"}
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${on ? "bg-ok" : "bg-line"}`}
    />
  );
}

/** [isDark, toggle] — the saved theme (falls back to the system setting). */
export function useDarkMode(): [boolean, () => void] {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    const obs = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {}
  };
  return [dark, toggle];
}

export function ThemeToggle() {
  const [dark, toggle] = useDarkMode();
  return (
    <button className="btn btn-ghost btn-sm text-muted" onClick={toggle} aria-label="Toggle dark mode">
      {dark ? "Light" : "Dark"}
    </button>
  );
}

/** Re-renders every `ms` so relative times ("2 min ago") stay fresh. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label mb-2 block">{label}</span>
      {children}
      {hint && <span className="meta mt-1.5 block">{hint}</span>}
    </label>
  );
}
