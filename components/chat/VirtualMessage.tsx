"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * Virtualize the expensive bubble while retaining its measured scroll footprint
 * and deep-link anchor. Older-message insertion and DOM-based quote navigation
 * can therefore keep their existing, stable scroll positions.
 */
export function VirtualMessage({ id, enabled, keepMounted, children }: {
  id: string; enabled: boolean; keepMounted: boolean; children: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const node = host.current;
    if (!enabled || keepMounted || !node || typeof IntersectionObserver === "undefined" || typeof ResizeObserver === "undefined") {
      setVisible(true);
      return;
    }
    const root = node.closest<HTMLElement>("[role=log]");
    const measure = () => { if (node.childElementCount) height.current = node.getBoundingClientRect().height; };
    measure();
    const size = new ResizeObserver(measure);
    size.observe(node);
    const observer = new IntersectionObserver(([entry]) => {
      measure();
      setVisible(entry.isIntersecting || height.current === 0);
    }, { root, rootMargin: "800px 0px" });
    observer.observe(node);
    return () => { size.disconnect(); observer.disconnect(); };
  }, [enabled, keepMounted]);
  const render = !enabled || keepMounted || visible;
  return <div ref={host} id={`m-${id}`} className="flow-root" style={render ? undefined : { height: height.current }}>
    {render ? children : null}
  </div>;
}
