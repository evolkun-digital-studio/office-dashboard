"use client";

import { domAnimation, LazyMotion, MotionConfig } from "framer-motion";

/** Share animation features once; reduced-motion follows the device preference. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <LazyMotion features={domAnimation}><MotionConfig reducedMotion="user">{children}</MotionConfig></LazyMotion>;
}
