const { beforeEach, test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { NextRequest } = require('next/server');
const moduleUrl = file => pathToFileURL(path.resolve(file)).href;
let session, mintError, sessionReads;
const minted = [];
mock.module(moduleUrl('lib/admin/session.ts'), {namedExports: {
  getSession: async () => { sessionReads++; return session; },
}});
mock.module(moduleUrl('lib/firebase/admin.ts'), {namedExports: {
  adminAuth: () => ({createCustomToken: async (uid, claims) => {
    minted.push({uid, claims});
    if (mintError) throw mintError;
    return 'device-restoration-custom-token';
  }}),
}});
let POST;
beforeEach(async () => {
  const m = await import(moduleUrl('app/api/auth/restore/route.ts'));
  ({POST} = m.default ?? m);
  session = {uid:'verified-user',role:'employee',name:'Employee'};
  mintError = undefined; sessionReads = 0; minted.length = 0;
});
const request = (origin = 'https://office.example', body = {}) => new NextRequest('https://office.example/api/auth/restore', {
  method:'POST', headers:{...(origin === null ? {} : {origin}), 'content-type':'application/json'}, body:JSON.stringify(body),
});
const assertPrivate = response => {
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('vary'),'Cookie');
};

test('missing or cross-site origin is rejected before reading a session or minting tokens', async () => {
  for (const origin of [null, 'https://attacker.example', 'http://office.example', 'null']) {
    const response = await POST(request(origin));
    assert.equal(response.status,403);
    assertPrivate(response);
    assert.deepEqual(await response.json(),{error:'Not authorised'});
  }
  assert.equal(sessionReads,0);
  assert.deepEqual(minted,[]);
});

test('an absent, inactive or revoked verified session cannot restore Firebase auth', async () => {
  // getSession is the canonical server boundary: all three conditions resolve to null.
  session = null;
  const response = await POST(request());
  assert.equal(response.status,401);
  assertPrivate(response);
  assert.deepEqual(await response.json(),{error:'Please sign in again.'});
  assert.deepEqual(minted,[]);
});

test('same-origin recovery binds uid and role to the verified session, ignoring forged input', async () => {
  const response = await POST(request('https://office.example',{uid:'attacker',role:'admin'}));
  assert.equal(response.status,200);
  assertPrivate(response);
  assert.deepEqual(minted,[{uid:'verified-user',claims:{role:'employee'}}]);
  assert.deepEqual(await response.json(),{token:'device-restoration-custom-token'});
});

test('token minting failure returns a private generic 503 without SDK details or secrets', async () => {
  mintError = new Error('SDK credential failure: privateKey=DO_NOT_DISCLOSE');
  const response = await POST(request());
  assert.equal(response.status,503);
  assertPrivate(response);
  const text = await response.text();
  assert.deepEqual(JSON.parse(text),{error:'Could not restore your sign-in.'});
  assert.equal(text.includes('DO_NOT_DISCLOSE'),false);
  assert.equal(text.includes('SDK credential'),false);
});
