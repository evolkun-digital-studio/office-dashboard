"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useId, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { PasswordField } from "@/components/admin/PasswordField";
import { useToast } from "@/components/ui/Toast";
import {
  changeOwnPassword,
  newPasswordProblem,
  passwordError,
  passwordStrength,
  SignedOutAfterChange,
} from "@/lib/password";

/**
 * "Security" section: change your own password with just the new one.
 * The server (Admin SDK) does the change, so no "current password" or recent sign-in is needed.
 */
export function SecurityCard() {
  const toast = useToast();
  const { profile, expectSessionBump } = useSession();
  const loginId = profile?.loginId ?? "";
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const newId = useId();

  const strength = passwordStrength(next);
  const problem = next ? newPasswordProblem(next, loginId) : null;
  const mismatch = confirm.length > 0 && confirm !== next;
  const canSubmit = !!profile && !!next && !problem && next === confirm && !busy;

  const reset = () => {
    setNext("");
    setConfirm("");
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await changeOwnPassword(next, { loginId, expectSessionBump });
      reset();
      setOpen(false);
      toast("Password changed. You’ve been signed out on your other devices.");
    } catch (err) {
      // Already on its way to /login with a message; keep the button busy.
      if (err instanceof SignedOutAfterChange) return;
      setError(passwordError(err));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="security-h" className="border-t border-line pt-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="security-h" className="label">
            Security
          </h2>
          <p className="mt-2 text-[14px]">Password</p>
          <p className="meta">Changing it signs you out on your other devices.</p>
        </div>
        {!open && (
          <button className="btn btn-sm shrink-0" onClick={() => setOpen(true)}>
            Change password
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.form
            key="pw"
            onSubmit={submit}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="max-w-sm space-y-4 pt-5">
              {/* Hidden username so password managers save the new password for the right account. */}
              <input type="text" name="username" autoComplete="username" value={loginId} readOnly hidden />
              <div>
                <label htmlFor={newId} className="label mb-2 block">
                  New password
                </label>
                <PasswordField
                  id={newId}
                  value={next}
                  onChange={setNext}
                  onGenerate={setConfirm}
                  generateLabel="Generate strong password"
                />
                <StrengthMeter score={problem ? Math.min(strength.score, 1) : strength.score} hint={problem ?? strength.hint} />
              </div>
              <div>
                <PwInput label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                {mismatch && <p className="meta mt-1.5 text-danger">Passwords don’t match.</p>}
              </div>
              <p className="meta">You’ll stay signed in here. You’ll be signed out on your other devices.</p>
              {error && (
                <p role="alert" className="meta text-danger">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    reset();
                    setOpen(false);
                  }}
                >
                  Cancel
                </button>
                <button className="btn btn-primary" disabled={!canSubmit} aria-busy={busy}>
                  {busy ? "Saving…" : "Save password"}
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </section>
  );
}

function PwInput({
  label,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="label mb-2 block">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          className="input pr-16 font-mono text-[13.5px]"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          spellCheck={false}
          maxLength={128}
        />
        <button
          type="button"
          className="absolute right-1.5 top-1/2 h-7 -translate-y-1/2 cursor-pointer rounded-md px-2 text-[12.5px] text-muted transition-colors duration-200 hover:bg-hover hover:text-fg"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}

function StrengthMeter({ score, hint }: { score: number; hint: string }) {
  return (
    <div className="mt-2">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`h-[3px] flex-1 rounded-full transition-colors duration-300 ${
              i <= score ? (score <= 1 ? "bg-danger/70" : "bg-accent") : "bg-line"
            }`}
          />
        ))}
      </div>
      <p className="meta mt-1.5" aria-live="polite">
        {hint}
      </p>
    </div>
  );
}
