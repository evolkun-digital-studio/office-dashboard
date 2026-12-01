"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";

/** Keep the page's existing scroll container and only mount nearby rows in large lists. */
export function VirtualList<T>({ items, itemKey, children, activeKey }: {
  items: T[];
  itemKey: (item: T) => string;
  children: (item: T, index: number) => ReactNode;
  activeKey?: string | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const list = useRef<VirtuosoHandle>(null);
  const lookup = useRef({ items, itemKey });
  lookup.current = { items, itemKey };
  const [scrollParent, setScrollParent] = useState<HTMLElement>();
  const virtualized = items.length > 50;
  useEffect(() => {
    let parent = host.current?.parentElement;
    while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
    setScrollParent(parent ?? undefined);
  }, []);
  useEffect(() => {
    if (!activeKey || !virtualized) return;
    const current = lookup.current;
    const index = current.items.findIndex(item => current.itemKey(item) === activeKey);
    if (index >= 0) list.current?.scrollIntoView({ index });
  }, [activeKey, virtualized, scrollParent]);
  return <div ref={host}>{items.length <= 50 || !scrollParent
    ? items.map((item, i) => <div key={itemKey(item)} role="listitem">{children(item, i)}</div>)
    : <Virtuoso ref={list} customScrollParent={scrollParent} data={items} computeItemKey={(_, item) => itemKey(item)}
      increaseViewportBy={400} itemContent={(i, item) => <div role="listitem">{children(item, i)}</div>} />}</div>;
}
