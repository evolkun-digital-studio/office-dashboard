"use client";

import { useState } from "react";
import { generatePassword } from "@/lib/utils";

/** Password input with "Generate" and "Copy" — generated passwords are shown so the admin can hand them over. */
export function PasswordField({
  value,
  onChange,
  onGenerate,
  id,
  autoComplete = "new-password",
  generateLabel = "Generate password",
}: {
  value: string;
  onChange: (v: string) => void;
  /** Called with the generated password (after onChange), e.g. to fill a confirm field too. */
  onGenerate?: (pw: string) => void;
  id?: string;
  autoComplete?: string;
  generateLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  return (
    <div>
      <div className="flex gap-2">
        <input
          id={id}
          className="input font-mono text-[13.5px]"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          spellCheck={false}
          maxLength={128}
          minLength={8}
          required
        />
        <button
          type="button"
          className="btn shrink-0"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            const pw = generatePassword();
            onChange(pw);
            onGenerate?.(pw);
            setVisible(true);
          }}
        >
          {generateLabel}
        </button>
        <button type="button" className="btn btn-sm" onClick={copy} disabled={!value}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
