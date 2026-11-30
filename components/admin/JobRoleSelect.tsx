"use client";

import { useEffect, useState } from "react";
import { useJobRoles } from "@/lib/firebase/hooks";
import { DEFAULT_JOB_ROLES } from "@/lib/constants";

const OTHER = "__other__";

/** Job role dropdown fed by the `jobRoles` collection, with an "Other" free-text option. */
export function JobRoleSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data, loading } = useJobRoles();
  const names = data.length ? data.map((r) => r.name) : loading ? [] : DEFAULT_JOB_ROLES;
  const known = names.includes(value);
  const [other, setOther] = useState(!!value && !known && !loading);

  useEffect(() => {
    if (!loading && value && !names.includes(value)) setOther(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  return (
    <div className="space-y-2">
      <select
        className="input"
        value={other ? OTHER : value}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setOther(true);
            onChange("");
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
        required={!other}
      >
        <option value="" disabled>
          {loading ? "Loading…" : "Choose a role"}
        </option>
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
        <option value={OTHER}>Other</option>
      </select>
      {other && (
        <input
          className="input reveal"
          placeholder="Type the job role"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={60}
          required
          autoFocus
        />
      )}
    </div>
  );
}
