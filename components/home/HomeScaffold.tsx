"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppUser, Client, Task } from "@/types";
import { DetailSheet, ItemDetail, useIsDesktop } from "./Detail";
import {
  AgendaCard,
  DetailPlaceholder,
  Greeting,
  HomeColumns,
  Suggested,
  UpcomingList,
  type AgendaItem,
  type SuggestedRow,
} from "./HomeParts";

export interface AgendaGroup {
  key: string;
  label: string;
  items: AgendaItem[];
  defaultOpen?: boolean;
}

/**
 * Shared home layout: greeting, quick box, suggestions, then Agenda + Upcoming on the left and
 * the detail panel on the right (bottom sheet on smaller screens). `?task=<id>` opens a task.
 */
export function HomeScaffold({
  name,
  left,
  quickBox,
  suggested,
  groups,
  upcoming,
  upcomingTitle,
  agendaOpenHref,
  agendaMenu,
  agendaEmpty,
  people,
  tasks,
  clients,
  onEditTask,
  taskItem,
  extraLeft,
  below,
  placeholder = "Select something on your agenda to see the details here.",
}: {
  name?: string;
  left: number | null;
  quickBox: React.ReactNode;
  suggested: SuggestedRow[];
  groups: AgendaGroup[];
  upcoming: AgendaItem[];
  upcomingTitle?: string;
  agendaOpenHref?: string;
  agendaMenu?: { label: string; onClick: () => void }[];
  agendaEmpty?: string;
  people: Map<string, AppUser>;
  tasks: Task[];
  clients?: Client[];
  onEditTask?: (t: Task) => void;
  /** Builds a detail item for any visible task (for ?task=). */
  taskItem?: (t: Task) => AgendaItem;
  extraLeft?: React.ReactNode;
  below?: React.ReactNode;
  placeholder?: string;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const desktop = useIsDesktop();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const paramTask = params.get("task");

  const all = useMemo(() => [...groups.flatMap((g) => g.items), ...upcoming], [groups, upcoming]);
  useEffect(() => {
    if (paramTask) setSelectedId(`task:${paramTask}`);
  }, [paramTask]);

  const selected = useMemo<AgendaItem | null>(() => {
    if (!selectedId) return null;
    const hit = all.find((i) => i.id === selectedId);
    if (hit) return hit;
    if (selectedId.startsWith("task:") && taskItem) {
      const t = tasks.find((x) => x.id === selectedId.slice(5));
      if (t) return taskItem(t);
    }
    return null;
  }, [selectedId, all, tasks, taskItem]);

  const close = useCallback(() => {
    setSelectedId(null);
    if (paramTask) router.replace(window.location.pathname, { scroll: false });
  }, [paramTask, router]);
  const select = (i: AgendaItem) => setSelectedId((cur) => (cur === i.id ? null : i.id));

  const detail = selected ? (
    <ItemDetail key={selected.id} item={selected} people={people} tasks={tasks} clients={clients} onClose={close} onEditTask={onEditTask} />
  ) : null;

  return (
    <div className="reveal">
      <Greeting name={name} left={left} />
      {quickBox}
      <Suggested rows={suggested} />
      <HomeColumns
        left={
          <>
            <AgendaCard groups={groups} selectedId={selectedId} onSelect={select} openHref={agendaOpenHref} menu={agendaMenu} emptyText={agendaEmpty} />
            <UpcomingList items={upcoming} selectedId={selectedId} onSelect={select} title={upcomingTitle} />
            {extraLeft}
          </>
        }
        detail={desktop ? detail : null}
        placeholder={<DetailPlaceholder text={placeholder} />}
      />
      {below}
      <DetailSheet open={!desktop && !!detail} onClose={close}>
        {detail}
      </DetailSheet>
    </div>
  );
}
