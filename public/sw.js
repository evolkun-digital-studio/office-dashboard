/* Office: shared offline/static cache and Firebase Cloud Messaging worker. */
const PREFIX = "office-pwa-";
const STATIC = `${PREFIX}static-v2`;
const SHELL = `${PREFIX}shell-v2`;
const OFFLINE = "/offline";
const ICONS = ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png", "/icons/badge-72.png", "/favicon.ico"];
const isStatic = (url) => url.origin === self.location.origin && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/favicon.ico");

async function putStatic(request, response) {
  if (!response.ok || response.redirected || response.type === "opaque") return;
  const cache = await caches.open(STATIC);
  await cache.put(request, response.clone());
  const keys = await cache.keys();
  if (keys.length > 250) {
    const shell = await caches.open(SHELL);
    let count = keys.length;
    for (const key of keys) {
      if (count <= 250) break;
      if (!(await shell.match(key))) { await cache.delete(key); count--; }
    }
  }
}

async function cacheShell() {
  const response = await fetch(OFFLINE, { cache: "reload", credentials: "omit" });
  if (!response.ok || response.redirected) throw new Error("Offline page unavailable");
  const html = await response.clone().text();
  const paths = new Set(ICONS);
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const url = new URL(match[1].replaceAll("&amp;", "&"), self.location.origin);
    if (isStatic(url)) paths.add(url.pathname + url.search);
  }
  const shell = await caches.open(SHELL);
  // Stage required assets before replacing the last working offline document.
  for (const path of paths) {
    const asset = await fetch(path, { cache: "reload", credentials: "omit" });
    if (!asset.ok) throw new Error("Offline asset unavailable");
    await shell.put(path, asset.clone());
    await putStatic(path, asset);
  }
  await shell.put(OFFLINE, response);
}

self.addEventListener("install", (event) => event.waitUntil(cacheShell().then(() => self.skipWaiting())));
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== STATIC && key !== SHELL).map((key) => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener("message", (event) => {
  if (event.data?.type === "REFRESH_OFFLINE") event.waitUntil(cacheShell().catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Never intercept APIs, server actions, Firestore, FCM, or Supabase traffic.
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (isStatic(url)) {
    event.respondWith((async () => {
      const cached = await caches.match(request, { cacheName: STATIC }) || await caches.match(request, { cacheName: SHELL });
      if (cached) return cached;
      const response = await fetch(request);
      event.waitUntil(putStatic(request, response).catch(() => {}));
      return response;
    })());
  } else if (request.mode === "navigate") {
    // Network-first pages. Never persist authenticated HTML, redirects or RSC data.
    event.respondWith((async () => {
      try { const response = await fetch(request); if (response.status < 500) return response; }
      catch { /* Return the public offline shell on network failure. */ }
      return await caches.match(OFFLINE, { cacheName: SHELL }) || new Response(
        '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Office</title><h1>You’re offline</h1><p>Connect to the internet to open Office.</p><a href="/">Try again</a></html>',
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    })());
  }
});

function notificationUrl(value) {
  try {
    const url = new URL(value || "/", self.location.origin);
    if (url.origin === self.location.origin && (url.pathname === "/" || /^\/(admin|dashboard|client)(\/|$)/.test(url.pathname))) return url.href;
  } catch { /* Invalid or external notification links open the signed-in home. */ }
  return new URL("/", self.location.origin).href;
}

async function displayBackgroundMessage(payload) {
  // Notification payloads have already been displayed by the Firebase worker.
  if (payload.notification) return;
  const data = payload.data || {};
  const n = payload.notification || {};
  const kind = data.kind || "office";
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // Realtime app alerts handle a focused foreground window without duplication.
  if (windows.some((client) => client.visibilityState === "visible" && client.focused)) return;
  await self.registration.showNotification(data.title || n.title || "Office", {
    body: data.body || n.body || "",
    tag: data.tag || n.tag || kind,
    renotify: true,
    vibrate: [200, 100, 200],
    requireInteraction: kind === "cabin" || kind === "update",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-72.png",
    data: { url: notificationUrl(data.url) },
  });
}

self.addEventListener("notificationclick", (event) => {
  // Own clicks before Firebase installs its default handler.
  event.stopImmediatePropagation?.();
  event.notification.close();
  event.waitUntil((async () => {
    const target = notificationUrl(event.notification.data?.url || event.notification.data?.FCM_MSG?.data?.url || event.notification.data?.FCM_MSG?.fcmOptions?.link);
    const windows = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((client) => new URL(client.url).origin === self.location.origin);
    const exact = windows.find((client) => client.url === target);
    if (exact) { await exact.focus(); return; }
    for (const client of windows) {
      try {
        const navigated = await client.navigate(target);
        if (navigated) { await navigated.focus(); return; }
      } catch { /* A closing tab may no longer be navigable. */ }
    }
    await self.clients.openWindow(target);
  })());
});

// Use exactly the version installed by package-lock.json (Firebase 12.19.0).
// Config contains public Firebase identifiers only; never Admin SDK credentials.
importScripts("/firebase-config.js");
importScripts("https://www.gstatic.com/firebasejs/12.19.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging-compat.js");
firebase.initializeApp(self.OFFICE_FIREBASE_CONFIG);
firebase.messaging().onBackgroundMessage(displayBackgroundMessage);
