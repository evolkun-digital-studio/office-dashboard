"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { createContext, useCallback, useContext, useState } from "react";

type Tone = "default" | "error";

export interface ToastOptions {
  /** e.g. { label: "Undo", onClick } */
  action?: { label: string; onClick: () => void };
  /** ms; default 3200 */
  duration?: number;
}

interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
  action?: ToastOptions["action"];
}

type Push = (text: string, tone?: Tone, opts?: ToastOptions) => void;

const ToastContext = createContext<Push>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);

  const push = useCallback<Push>(
    (text, tone = "default", opts) => {
      const id = Date.now() + Math.random();
      setItems((xs) => [...xs, { id, text, tone, action: opts?.action }]);
      setTimeout(() => dismiss(id), opts?.duration ?? 3200);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[90] flex flex-col items-center gap-2 px-4 md:bottom-6">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              role="status"
              className={`flex items-center gap-3 rounded-full px-4 py-2.5 text-[13.5px] font-medium text-white shadow-soft-lg ${
                t.tone === "error" ? "bg-[#8f1d23]" : "bg-[#1d1c1d] dark:bg-[#2a3747]"
              } ${t.action ? "pointer-events-auto" : ""}`}
            >
              {t.text}
              {t.action && (
                <button
                  className="-my-1 -mr-2 cursor-pointer rounded-full px-2.5 py-1 text-[13px] font-semibold text-[#8cc6ff] transition-colors duration-200 hover:bg-white/10"
                  onClick={() => {
                    t.action!.onClick();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
