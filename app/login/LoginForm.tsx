"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ThemeToggle } from "@/components/ui/bits";
import { Logo, LogoMark } from "@/components/ui/Logo";
import { loginIdToEmail } from "@/lib/constants";

// Download auth while a person types, rather than on the initial login paint.
let sdk: Promise<[typeof import("firebase/auth"), typeof import("@/lib/firebase/client")]> | undefined;
function loginSdk() {
  if (!sdk) sdk = Promise.all([import("firebase/auth"), import("@/lib/firebase/client")]).catch(error => { sdk = undefined; throw error; });
  return sdk;
}
const warmAuth = () => { void loginSdk().catch(() => {}); };

const REASONS: Record<string, string> = {
  kicked: "You were signed out by an administrator.",
  banned: "This account has been suspended.",
  removed: "This account has been removed.",
  expired: "Your session ended. Please sign in again.",
  "password-changed": "Password changed. Please sign in with your new password.",
};
/** Reasons that are news, not errors. */
const NOTICES = new Set(["password-changed"]);

function messageFor(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) {
    switch (err.code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
      case "auth/invalid-email":
        return "Login ID or password is incorrect.";
      case "auth/user-disabled":
        return "This account has been suspended.";
      case "auth/too-many-requests":
        return "Too many attempts. Try again in a few minutes.";
      case "auth/network-request-failed":
        return "Network error. Check your connection.";
    }
  }
  return err instanceof Error ? err.message : "Something went wrong.";
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const reason = params.get("reason");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(reason ? REASONS[reason] ?? null : null);
  const cleanup = useRef<Promise<void> | null>(null);
  const notice = !!reason && NOTICES.has(reason) && error === REASONS[reason];

  // Arriving here with a reason means the old session is dead: clear both sides.
  useEffect(() => {
    if (!reason) return;
    cleanup.current = Promise.all([
      loginSdk().then(([auth, { clientAuth }]) => auth.signOut(clientAuth())),
      fetch("/api/auth/session", { method: "DELETE" }),
    ]).then(() => {}).catch(() => {});
  }, [reason]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!loginId.trim() || !password) {
      setError("Enter your login ID and password.");
      e.currentTarget.querySelector<HTMLInputElement>(!loginId.trim() ? 'input[autocomplete="username"]' : 'input[type="password"]')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await cleanup.current;
      const [{ browserLocalPersistence, setPersistence, signInWithEmailAndPassword, signOut }, { clientAuth }] = await loginSdk();
      await setPersistence(clientAuth(), browserLocalPersistence);
      const cred = await signInWithEmailAndPassword(clientAuth(), loginIdToEmail(loginId), password);
      const idToken = await cred.user.getIdToken(true);
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      const body = (await res.json().catch(() => ({ error: `The sign-in service didn’t respond correctly (HTTP ${res.status}). Please try again.` }))) as { role?: string; error?: string };
      if (!res.ok) {
        await signOut(clientAuth());
        throw new Error(body.error ?? "Sign-in failed.");
      }
      router.replace(body.role === "admin" ? "/admin" : body.role === "client" ? "/client" : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(messageFor(err));
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh bg-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* brand panel */}
      <section className="brand-gradient relative hidden overflow-hidden p-12 text-white lg:flex lg:flex-col" aria-hidden>
        <div className="flex items-center gap-3">
          <LogoMark size={40} tile="glass" />
          <span className="text-[20px] font-semibold tracking-[-0.01em]">Office</span>
        </div>
        <div className="relative z-10 mt-auto max-w-md">
          <p className="text-[40px] font-semibold leading-[1.1] tracking-[-0.02em]">Your office, in one place</p>
          <p className="mt-4 text-[16px] text-white/85">Tasks, daily updates, cabin calls and team chat, all together.</p>
        </div>
        <Illustration />
      </section>

      {/* form */}
      <section className="pwa-login-content flex min-h-dvh flex-col px-6 py-6 sm:px-12">
        <div className="flex items-center justify-between">
          <span className="lg:invisible">
            <Logo size={32} />
          </span>
          <ThemeToggle />
        </div>

        <div className="flex flex-1 items-center justify-center">
          <form noValidate onSubmit={onSubmit} className="reveal w-full max-w-[380px] rounded-xl border border-line bg-surface p-6 shadow-soft sm:p-8">
            <h1 className="text-[26px] font-semibold tracking-[-0.015em]">Welcome back</h1>
            <p className="meta mb-7 mt-1">Sign in to your Office account.</p>

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium">Login ID</span>
              <input
                className="input h-11"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={loginId}
                onChange={(e) => { setLoginId(e.target.value); warmAuth(); }}
                required
                autoFocus
                aria-describedby="login-id-hint"
              />
              <span id="login-id-hint" className="meta mt-1.5 block">
                Your login ID, e.g. name.evolkun
              </span>
            </label>

            <label className="mt-5 block">
              <span className="mb-1.5 block text-[13px] font-medium">Password</span>
              <input
                className="input h-11"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); warmAuth(); }}
                required
              />
            </label>

            <p className={`mt-4 min-h-[22px] text-[13px] ${notice ? "text-success" : "text-danger"}`} role="alert" aria-live="polite">
              {error}
            </p>

            <button type="submit" className="btn btn-primary mt-2 h-11 w-full text-[14.5px]" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>

            <p className="meta mt-6 text-center">Accounts are created by the office administrator.</p>
          </form>
        </div>
      </section>
    </main>
  );
}

/** Abstract rounded shapes: cards, a chat bubble and presence dots. */
function Illustration() {
  return (
    <svg className="pointer-events-none absolute -right-16 top-24 w-[560px] max-w-none opacity-95" viewBox="0 0 560 460" fill="none">
      <rect x="120" y="40" width="300" height="180" rx="28" fill="white" fillOpacity=".14" />
      <rect x="150" y="76" width="120" height="14" rx="7" fill="white" fillOpacity=".75" />
      <rect x="150" y="104" width="210" height="10" rx="5" fill="white" fillOpacity=".35" />
      <rect x="150" y="124" width="170" height="10" rx="5" fill="white" fillOpacity=".35" />
      <rect x="150" y="164" width="86" height="28" rx="14" fill="white" />
      <rect x="40" y="200" width="240" height="140" rx="28" fill="white" fillOpacity=".22" />
      <circle cx="88" cy="248" r="22" fill="#B9F0D8" />
      <rect x="124" y="236" width="110" height="10" rx="5" fill="white" fillOpacity=".8" />
      <rect x="124" y="256" width="80" height="10" rx="5" fill="white" fillOpacity=".45" />
      <rect x="64" y="292" width="190" height="24" rx="12" fill="white" fillOpacity=".25" />
      <path d="M330 250h150a26 26 0 0 1 26 26v46a26 26 0 0 1-26 26h-96l-30 24v-24h-24a26 26 0 0 1-26-26v-46a26 26 0 0 1 26-26Z" fill="white" />
      <circle cx="376" cy="300" r="7" fill="#1E90FF" />
      <circle cx="402" cy="300" r="7" fill="#1E90FF" fillOpacity=".6" />
      <circle cx="428" cy="300" r="7" fill="#1E90FF" fillOpacity=".3" />
      <circle cx="470" cy="80" r="16" fill="#FFE4A8" />
      <circle cx="80" cy="120" r="10" fill="#FFC1D9" />
      <circle cx="320" cy="400" r="12" fill="#C9B8FF" fillOpacity=".9" />
    </svg>
  );
}
