import { PRIORITY_LABEL, STATUS_LABEL } from "@/lib/utils";
import type { TaskPriority, TaskStatus } from "@/types";

export function PriorityTag({ p }: { p: TaskPriority }) {
  return <span className={`tag ${p === "high" ? "tag-danger" : p === "medium" ? "tag-warn" : ""}`}>{PRIORITY_LABEL[p]}</span>;
}

export function StatusTag({ s }: { s: TaskStatus }) {
  return (
    <span className={`tag ${s === "in_progress" ? "tag-accent" : s === "done" ? "tag-ok" : ""}`}>
      {STATUS_LABEL[s]}
    </span>
  );
}
