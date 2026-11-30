"use client";

export type AlertKind = "cabin" | "update" | "message" | "mention";

/**
 * Browser notification (when permission is granted). Cabin calls and update requests use
 * requireInteraction so they stay until clicked. Falls back to the service worker on
 * mobile browsers that only allow notifications from one.
 */
export function showNotification(
  kind: AlertKind,
  title: string,
  opts: { body?: string; tag?: string; requireInteraction?: boolean; onClick?: () => void } = {},
) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options: NotificationOptions & { renotify?: boolean } = {
    body: opts.body,
    tag: opts.tag ?? kind,
    requireInteraction: opts.requireInteraction ?? (kind === "cabin" || kind === "update"),
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { url: typeof window !== "undefined" ? window.location.href : "/" },
    renotify: true,
    silent: false,
  };
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      opts.onClick?.();
      n.close();
    };
  } catch {
    navigator.serviceWorker
      ?.getRegistration()
      .then((r) => r?.showNotification(title, options))
      .catch(() => {});
  }
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}
