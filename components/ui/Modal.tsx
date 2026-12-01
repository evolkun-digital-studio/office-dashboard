"use client";

import { AnimatePresence, m as motion } from "framer-motion";
import { useEffect } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  width?: string;
}

export function Modal({ open, onClose, title, description, children, width = "max-w-md" }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-[#0b1f38]/30 p-0 sm:items-center sm:p-6 dark:bg-black/55"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`thin-scroll w-full ${width} max-h-[90dvh] overflow-y-auto rounded-t-xl border border-line bg-surface px-6 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-soft-lg sm:rounded-xl sm:px-7 sm:pb-6 [&_form>div:last-child]:sticky [&_form>div:last-child]:bottom-0 [&_form>div:last-child]:-mx-6 [&_form>div:last-child]:border-t [&_form>div:last-child]:border-line [&_form>div:last-child]:bg-surface [&_form>div:last-child]:px-6 [&_form>div:last-child]:py-3 sm:[&_form>div:last-child]:-mx-7 sm:[&_form>div:last-child]:px-7`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[18px] font-semibold">{title}</h2>
                {description && <p className="meta mt-1">{description}</p>}
              </div>
              <button className="icon-btn -mr-2 -mt-1 text-[20px] leading-none" onClick={onClose} aria-label="Close">
                ×
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ open, title, message, confirmLabel, danger, busy, onConfirm, onClose }: ConfirmProps) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-[14px] text-muted">{message}</p>
      <div className="mt-6 flex justify-end gap-2 border-t border-line pt-4">
        <button className="btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className={`btn ${danger ? "border-danger bg-danger text-white hover:bg-danger/90" : "btn-primary"}`} onClick={onConfirm} disabled={busy}>
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
