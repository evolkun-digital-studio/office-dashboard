const { beforeEach, after, test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const moduleUrl = file => pathToFileURL(path.resolve(file)).href;
const auth = {name:'mock-auth'};
const browserLocalPersistence = {name:'local-persistence'};
const calls = [];
let fetchResponse, persist, login, signingOut, canRestore;
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return {promise, resolve, reject};
};
const authExports = {
  browserLocalPersistence,
  setPersistence: async (...args) => { calls.push(['persistence',...args]); await persist(); },
  signInWithCustomToken: async (...args) => { calls.push(['login',...args]); await login(); },
  signOut: async (...args) => { calls.push(['logout',...args]); },
};
mock.module(moduleUrl(require.resolve('firebase/auth')), {namedExports: authExports, defaultExport: authExports});
mock.module(moduleUrl('lib/firebase/client.ts'), {namedExports:{clientAuth:()=>auth}});
const originalFetch = global.fetch;
global.fetch = async (...args) => { calls.push(['fetch',...args]); return fetchResponse(); };
after(() => { global.fetch = originalFetch; });
let restoreFirebaseSession;
beforeEach(async () => {
  const m = await import(moduleUrl('lib/firebase/restore-session.ts'));
  ({restoreFirebaseSession} = m.default ?? m);
  calls.length = 0; signingOut = false; canRestore = true;
  fetchResponse = async () => ({ok:true,json:async()=>({token:'verified-custom-token'})});
  persist = async () => {};
  login = async () => {};
});
const restore = () => restoreFirebaseSession(()=>canRestore && !signingOut, ()=>signingOut);

test('normal recovery sends an uncached same-origin request, persists auth, then logs in', async () => {
  await restore();
  assert.deepEqual(calls,[
    ['fetch','/api/auth/restore',{method:'POST',credentials:'same-origin',cache:'no-store'}],
    ['persistence',auth,browserLocalPersistence],
    ['login',auth,'verified-custom-token'],
  ]);
});

test('expired server response rejects before any SDK login', async () => {
  fetchResponse = async () => ({ok:false});
  await assert.rejects(restore(), /Session expired/);
  assert.deepEqual(calls.map(c=>c[0]),['fetch']);
});

test('sign-out while fetch is pending prevents persistence and login', async () => {
  const pending = deferred();
  fetchResponse = () => pending.promise;
  const restoration = restore();
  signingOut = true;
  pending.resolve({ok:true,json:async()=>({token:'verified-custom-token'})});
  await restoration;
  assert.deepEqual(calls.map(c=>c[0]),['fetch']);
});

test('sign-out while persistence is pending prevents login', async () => {
  const pending = deferred(), entered = deferred();
  persist = () => { entered.resolve(); return pending.promise; };
  const restoration = restore();
  await entered.promise;
  signingOut = true;
  pending.resolve();
  await restoration;
  assert.deepEqual(calls.map(c=>c[0]),['fetch','persistence']);
});

test('sign-out during SDK login removes the identity after the in-flight login completes', async () => {
  const pending = deferred(), entered = deferred();
  login = () => { entered.resolve(); return pending.promise; };
  const restoration = restore();
  await entered.promise;
  signingOut = true;
  pending.resolve();
  await restoration;
  assert.deepEqual(calls.map(c=>c[0]),['fetch','persistence','login','logout']);
  assert.deepEqual(calls.at(-1),['logout',auth]);
});

test('cancelled owner prevents recovery without signing out another active owner', async () => {
  canRestore = false;
  await restore();
  assert.deepEqual(calls.map(c=>c[0]),['fetch']);
});
