const { beforeEach, after, test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const moduleUrl = file => pathToFileURL(path.resolve(file)).href;

const calls = [], records = new Map(), storage = new Map();
const app = { name: 'firebase-app' }, database = { name: 'firestore' }, messaging = { name: 'messaging' };
const registration = { scope: 'https://office.test/', active: { scriptURL: 'https://office.test/sw.js' } };
let token, supported, permission, gesture, standalone, nextTimestamp, tokenError;
const originalEnv = { NODE_ENV: process.env.NODE_ENV, VAPID: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY };
const globals = ['navigator', 'window', 'localStorage', 'Notification'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);

const firestoreExports = {
  doc: (db, ...parts) => { assert.equal(db, database); return { path: parts.join('/') }; },
  getDoc: async ref => { calls.push(['read', ref.path]); return { data: () => records.get(ref.path) }; },
  setDoc: async (ref, data) => { calls.push(['save', ref.path, data]); records.set(ref.path, data); },
  deleteDoc: async ref => { calls.push(['delete', ref.path]); records.delete(ref.path); },
  serverTimestamp: () => ({ serverTimestamp: ++nextTimestamp }),
};
const messagingExports = {
  getMessaging: firebaseApp => { assert.equal(firebaseApp, app); return messaging; },
  isSupported: async () => supported,
  getToken: async (instance, options) => {
    assert.equal(instance, messaging);
    calls.push(['getToken', options]);
    if (tokenError) throw tokenError;
    return token;
  },
  deleteToken: async instance => { assert.equal(instance, messaging); calls.push(['unsubscribe']); return true; },
};
mock.module(moduleUrl(require.resolve('firebase/firestore')), { namedExports: firestoreExports, defaultExport: firestoreExports });
mock.module(moduleUrl(require.resolve('firebase/messaging')), { namedExports: messagingExports, defaultExport: messagingExports });
// lib/push dynamically imports Messaging; Firebase exposes a distinct ESM entry.
mock.module('firebase/messaging', { namedExports: messagingExports, defaultExport: messagingExports });
mock.module(moduleUrl('lib/firebase/client.ts'), { namedExports: { db: () => database, getFirebaseApp: () => app } });
mock.module(moduleUrl('lib/service-worker.ts'), { namedExports: {
  registerOfficeWorker: async () => { calls.push(['register']); return registration; },
} });

let push;
beforeEach(async () => {
  process.env.NODE_ENV = 'production';
  process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY = 'test-public-vapid';
  calls.length = 0; records.clear(); storage.clear();
  token = 'device-token'; supported = true; permission = 'granted'; gesture = false;
  standalone = false; nextTimestamp = 0; tokenError = undefined;
  const browser = {
    PushManager: function PushManager() {},
    matchMedia: () => ({ matches: standalone }),
    dispatchEvent: event => { calls.push(['event', event.type]); return true; },
  };
  const notifications = {
    get permission() { return permission; },
    requestPermission: async () => {
      assert.equal(gesture, true, 'permission must be requested synchronously from the simulated tap');
      calls.push(['permission']);
      permission = 'granted';
      return permission;
    },
  };
  for (const [key, value] of Object.entries({
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', platform: 'Linux', maxTouchPoints: 5, serviceWorker: {} },
    window: browser,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    Notification: notifications,
  })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const loaded = await import(moduleUrl('lib/push.ts'));
  push = loaded.default ?? loaded;
});
after(() => {
  for (const [key, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
  for (const [key, value] of [['NODE_ENV', originalEnv.NODE_ENV], ['NEXT_PUBLIC_FIREBASE_VAPID_KEY', originalEnv.VAPID]]) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
const owner = uid => { storage.set('fcmToken', token); storage.set('fcmTokenOwner', uid); };

test('granted app start enrolls without local markers or a permission prompt using the root worker', async () => {
  assert.equal(push.pushEnabledHere('alice'), false);
  await push.refreshPushToken('alice');
  const saved = records.get('users/alice/fcmTokens/device-token');
  assert.equal(saved.platform, 'android');
  assert.equal(saved.userAgent, navigator.userAgent);
  assert.ok(saved.createdAt.serverTimestamp > 0);
  assert.ok(saved.lastSeenAt.serverTimestamp > 0);
  assert.equal(push.pushEnabledHere('alice'), true);
  const options = calls.find(call => call[0] === 'getToken')[1];
  assert.equal(options.serviceWorkerRegistration, registration);
  assert.equal(options.vapidKey, 'test-public-vapid');
  assert.ok(!calls.some(call => call[0] === 'permission'));
});

test('repeat app starts preserve creation time while refreshing lastSeenAt and calling getToken again', async () => {
  await push.refreshPushToken('alice');
  const first = records.get('users/alice/fcmTokens/device-token');
  await push.refreshPushToken('alice');
  const second = records.get('users/alice/fcmTokens/device-token');
  assert.deepEqual(second.createdAt, first.createdAt);
  assert.notDeepEqual(second.lastSeenAt, first.lastSeenAt);
  assert.equal(calls.filter(call => call[0] === 'getToken').length, 2);
});

test('explicit enable requests permission within the tap before registration and token enrollment', async () => {
  permission = 'default'; gesture = true;
  const pending = push.enablePush('alice');
  gesture = false;
  assert.deepEqual(calls[0], ['permission']);
  await pending;
  assert.equal(push.pushEnabledHere('alice'), true);
  assert.ok(calls.findIndex(call => call[0] === 'permission') < calls.findIndex(call => call[0] === 'register'));
  assert.equal(calls.find(call => call[0] === 'getToken')[1].serviceWorkerRegistration, registration);
});

test('iPhone and touch-capable iPad gate non-installed enrollment before requesting permission', async () => {
  for (const device of [
    { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 },
    { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', platform: 'MacIntel', maxTouchPoints: 5 },
  ]) {
    Object.assign(navigator, device);
    await assert.rejects(push.enablePush('alice'), /Add to Home Screen/);
    await push.refreshPushToken('alice');
    assert.deepEqual(calls, []);
  }
});

test('installed iOS enrolls through either standalone detection and records its platform', async () => {
  Object.assign(navigator, { userAgent: 'iPhone', platform: 'iPhone' });
  navigator.standalone = true;
  await push.refreshPushToken('alice');
  assert.equal(records.get('users/alice/fcmTokens/device-token').platform, 'ios');
  navigator.standalone = false; standalone = true;
  assert.equal(push.needsHomeScreen(), false);
});

test('token rotation removes only the previous token owned by this account after saving the new one', async () => {
  owner('alice');
  records.set('users/alice/fcmTokens/device-token', { createdAt: { original: true } });
  token = 'rotated-token';
  await push.refreshPushToken('alice');
  assert.equal(records.has('users/alice/fcmTokens/device-token'), false);
  assert.equal(records.has('users/alice/fcmTokens/rotated-token'), true);
  assert.equal(storage.get('fcmToken'), 'rotated-token');
  assert.ok(calls.findIndex(call => call[0] === 'save') < calls.findIndex(call => call[0] === 'delete'));
});

test('sign-out removes the owned device document, unsubscribes FCM, and clears local markers', async () => {
  owner('alice'); records.set('users/alice/fcmTokens/device-token', {});
  await push.disablePush('alice');
  assert.equal(records.has('users/alice/fcmTokens/device-token'), false);
  assert.equal(calls.filter(call => call[0] === 'unsubscribe').length, 1);
  assert.equal(storage.size, 0);
});

test('cleanup cannot remove another account’s stored installation', async () => {
  owner('bob'); records.set('users/bob/fcmTokens/device-token', {});
  await push.disablePush('alice');
  assert.equal(records.has('users/bob/fcmTokens/device-token'), true);
  assert.equal(storage.get('fcmTokenOwner'), 'bob');
  assert.deepEqual(calls, []);
});

test('denied startup never prompts and removes an obsolete owned subscription', async () => {
  permission = 'denied'; owner('alice');
  await push.refreshPushToken('alice');
  assert.ok(!calls.some(call => call[0] === 'getToken' || call[0] === 'permission'));
  assert.ok(calls.some(call => call[0] === 'unsubscribe'));
  assert.equal(storage.size, 0);
});

test('failed token fetch cannot replace an existing installation or save misleading device state', async () => {
  owner('alice'); records.set('users/alice/fcmTokens/device-token', { original: true });
  tokenError = new Error('FCM unavailable');
  await assert.rejects(push.refreshPushToken('alice'), /FCM unavailable/);
  assert.deepEqual(records.get('users/alice/fcmTokens/device-token'), { original: true });
  assert.equal(storage.get('fcmToken'), 'device-token');
  assert.ok(!calls.some(call => call[0] === 'save' || call[0] === 'delete'));
});
test('explicit device opt-out survives app starts until a fresh user tap enables push', async () => {
  owner('alice');
  await push.disablePush('alice', true);
  calls.length = 0;
  await push.refreshPushToken('alice');
  assert.equal(calls.some(call => call[0] === 'getToken'), false);
  gesture = true;
  await push.enablePush('alice');
  assert.equal(push.pushEnabledHere('alice'), true);
  calls.length = 0;
  await push.refreshPushToken('alice');
  assert.equal(calls.some(call => call[0] === 'getToken'), true);
});
