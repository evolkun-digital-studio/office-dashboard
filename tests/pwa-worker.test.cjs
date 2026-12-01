const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function worker() {
  const handlers = {}, stores = new Map(), notifications = [], opened = [];
  const keyOf = r => new URL(typeof r === "string" ? r : r.url, "https://office.test").href;
  const caches = {
    open: async name => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        put: async (request, response) => store.set(keyOf(request), response.clone()),
        match: async request => store.get(keyOf(request))?.clone(),
        keys: async () => [...store.keys()].map(url => new Request(url)),
        delete: async request => store.delete(keyOf(request)),
      };
    },
    match: async (request, options) => (await caches.open(options.cacheName)).match(request),
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
  };
  let fetcher = async () => new Response("public asset");
  const self = {
    location: { origin: "https://office.test" },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async url => { opened.push(url); } },
    registration: { showNotification: async (title, options) => { notifications.push({ title, ...options }); } },
  };
  vm.runInNewContext(fs.readFileSync("public/sw.js", "utf8"), { self, caches, fetch: (...args) => fetcher(...args), URL, Response, Set, importScripts() {}, firebase: {
    initializeApp() {}, messaging: () => ({ onBackgroundMessage: callback => {
      handlers.push = event => event.waitUntil(callback(event.data?.json() || {}));
    } }),
  } });
  async function dispatch(name, properties = {}) {
    const waits = [];
    let response;
    handlers[name]({ ...properties, waitUntil: promise => waits.push(promise), respondWith: promise => { response = promise; } });
    const value = response ? await response : undefined;
    await Promise.all(waits);
    return value;
  }
  return { self, caches, stores, notifications, opened, dispatch, setFetch: fn => { fetcher = fn; } };
}
const request = (path, extra = {}) => ({ url: `https://office.test${path}`, method: "GET", mode: "cors", ...extra });

test("shell install precaches only public offline document, static dependencies and icons", async () => {
  const w = worker(), fetched = [];
  w.setFetch(async (url, options) => {
    fetched.push([url, options]);
    return new Response(url === "/offline" ? '<link href="/_next/static/app.css"><script src="/_next/static/app.js"></script><a href="/dashboard">Home</a>' : "asset");
  });
  await w.dispatch("install");
  assert.ok(fetched.some(([url]) => url === "/_next/static/app.css"));
  assert.ok(fetched.some(([url]) => url === "/icons/icon-maskable-512.png"));
  assert.ok(!fetched.some(([url]) => url === "/dashboard"));
  assert.ok(fetched.every(([, options]) => options.credentials === "omit"));
  assert.ok(await w.caches.match("/offline", { cacheName: "office-pwa-shell-v2" }));
});

test("hashed static assets and icons use cache-first", async () => {
  const w = worker(); let calls = 0;
  w.setFetch(async () => { calls++; return new Response("asset"); });
  for (const path of ["/_next/static/chunk.js", "/icons/icon-192.png"]) {
    assert.equal(await (await w.dispatch("fetch", { request: request(path) })).text(), "asset");
    assert.equal(await (await w.dispatch("fetch", { request: request(path) })).text(), "asset");
  }
  assert.equal(calls, 2);
});

test("pages use network first; protected HTML and redirects never enter caches", async () => {
  const w = worker();
  const shell = await w.caches.open("office-pwa-shell-v2");
  await shell.put("/offline", new Response("Offline shell"));
  w.setFetch(async () => new Response("Private account A"));
  const page = request("/dashboard", { mode: "navigate" });
  assert.equal(await (await w.dispatch("fetch", { request: page })).text(), "Private account A");
  w.setFetch(async () => { throw new TypeError("Offline"); });
  assert.equal(await (await w.dispatch("fetch", { request: page })).text(), "Offline shell");
  for (const store of w.stores.values()) assert.ok(![...store.keys()].some(key => key.includes("/dashboard")));
});

test("API GETs, server actions, RSC and Firestore/Supabase traffic bypass the worker", async () => {
  const w = worker();
  w.setFetch(async () => { throw new Error("Must not intercept"); });
  for (const req of [request("/api/auth/restore"), request("/api/files"), request("/dashboard", { method: "POST" }), request("/dashboard?_rsc=abc"), { ...request("/"), url: "https://firestore.googleapis.com/listen" }, { ...request("/"), url: "https://example.supabase.co/storage/v1/object/x" }]) {
    assert.equal(await w.dispatch("fetch", { request: req }), undefined);
  }
  assert.equal(w.stores.size, 0);
});

test("activation deletes obsolete Office caches and preserves other apps", async () => {
  const w = worker();
  for (const cache of ["office-pwa-old", "office-pwa-static-v2", "office-pwa-shell-v2", "other-app"]) await w.caches.open(cache);
  await w.dispatch("activate");
  assert.deepEqual(await w.caches.keys(), ["office-pwa-static-v2", "office-pwa-shell-v2", "other-app"]);
});

test("FCM data-only push displays with chat deep link and sanitizes external URLs", async () => {
  const w = worker();
  await w.dispatch("push", { data: { json: () => ({ data: { kind: "mention", title: "Alex mentioned you", body: "Review this", url: "/dashboard/chat?c=team&m=one", tag: "chat:team" } }) } });
  assert.equal(w.notifications[0].title, "Alex mentioned you");
  assert.equal(w.notifications[0].body, "Review this");
  assert.equal(w.notifications[0].data.url, "https://office.test/dashboard/chat?c=team&m=one");
  assert.equal(w.notifications[0].icon, "/icons/icon-192.png");
  await w.dispatch("push", { data: { json: () => ({ data: { kind: "cabin", url: "https://untrusted.test/" } }) } });
  assert.equal(w.notifications[1].data.url, "https://office.test/");
  assert.equal(w.notifications[1].requireInteraction, true);
});

test("focused app suppresses duplicate realtime push; a closed app opens the notification route", async () => {
  const w = worker();
  w.self.clients.matchAll = async () => [{ focused: true, visibilityState: "visible" }];
  await w.dispatch("push", { data: { json: () => ({ data: { title: "Office" } }) } });
  assert.equal(w.notifications.length, 0);
  w.self.clients.matchAll = async () => [];
  await w.dispatch("notificationclick", { notification: { close() {}, data: { url: "/admin/chat?c=team&m=1" } } });
  assert.deepEqual(w.opened, ["https://office.test/admin/chat?c=team&m=1"]);
});

test("notification click awaits navigation before focus and falls back after a closing tab", async () => {
  const w = worker(), steps = [];
  w.self.clients.matchAll = async () => [{ url: "https://office.test/dashboard", navigate: async url => { steps.push(url); return { focus: async () => { steps.push("focus"); } }; } }];
  await w.dispatch("notificationclick", { notification: { close() {}, data: { url: "/dashboard/chat?c=team" } } });
  assert.deepEqual(steps, ["https://office.test/dashboard/chat?c=team", "focus"]);
  assert.equal(w.opened.length, 0);
});


test("urgent notifications vibrate and use a transparent 72px badge", async () => {
  const w = worker();
  await w.dispatch("push", { data: { json: () => ({ data: {kind:"cabin",tag:"call:1",url:"/dashboard"} }) } });
  assert.equal(w.notifications[0].badge, "/icons/badge-72.png");
  assert.deepEqual(Array.from(w.notifications[0].vibrate), [200,100,200]);
});


test("Firebase-wrapped notification clicks retain event deep links", async () => {
  const w = worker();
  await w.dispatch("notificationclick", { notification: { close() {}, data: { FCM_MSG: { data: { url: "/dashboard/chat?c=team&m=wrapped" } } } } });
  assert.deepEqual(w.opened, ["https://office.test/dashboard/chat?c=team&m=wrapped"]);
});
