const { test, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const moduleUrl = file => pathToFileURL(path.resolve(file)).href;
const records = new Map();
const sent = [], deleted = [];
let actor, results;
const ref = name => ({
  id: name.split('/').at(-1), path: name,
  collection: child => collection(`${name}/${child}`),
  get: async () => snapshot(name),
  delete: async () => { deleted.push(name); records.delete(name); },
});
const snapshot = name => ({
  ...ref(name), ref: ref(name), exists: records.has(name),
  get: key => records.get(name)?.[key],
});
function collection(name, conditions = []) {
  return {
    doc: id => ref(`${name}/${id}`),
    where: (key, op, value) => collection(name, [...conditions, [key, value]]),
    get: async () => ({ docs: [...records.keys()].filter(key => key.startsWith(name + '/') && key.split('/').length === name.split('/').length + 1)
      .map(snapshot).filter(doc => conditions.every(([key, value]) => doc.get(key) === value)) }),
  };
}
const db = {
  collection, getAll: async (...refs) => refs.map(r => snapshot(r.path)),
  runTransaction: async fn => fn({get: async r => snapshot(r.path), create: (r, value) => records.set(r.path, value)}),
};
mock.module(moduleUrl('lib/firebase/admin.ts'), {namedExports: {
  adminDb: () => db, adminMessaging: () => ({sendEachForMulticast: async payload => {
    sent.push(payload);
    return results ?? {successCount: payload.tokens.length, responses: payload.tokens.map(() => ({success: true}))};
  }}),
}});
mock.module(moduleUrl('lib/admin/session.ts'), {namedExports: {
  getSession: async () => actor, requireAdmin: async () => {
    if (actor?.role !== 'admin') throw new Error('Not authorised');
    return actor;
  },
}});
const load = async file => { const m = await import(moduleUrl(file)); return m.default ?? m; };
let pushChatMessage, sendPush, pushToEmployees;
beforeEach(async () => {
  ({pushChatMessage} = await load('lib/admin/chat-push.ts'));
  ({sendPush} = await load('lib/admin/push-core.ts'));
  ({pushToEmployees} = await load('lib/admin/push.ts'));
  records.clear(); sent.length = 0; deleted.length = 0; results = undefined;
  process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY = 'test-public-vapid';
  actor = {uid: 'alice', role: 'employee', name: 'Alice'};
  for (const [uid, role] of [['alice','employee'], ['bob','employee'], ['boss','admin'], ['acme','client']]) {
    records.set(`users/${uid}`, {status:'active', role});
    records.set(`users/${uid}/fcmTokens/${uid}-token`, {});
  }
  records.set('conversations/group_design', {members:['alice','bob']});
  records.set('conversations/group_design/messages/msg1', {senderId:'alice', text:'Hello', createdAt:{toMillis:()=>Date.now()}});
});

test('private group delivery excludes unrelated admins and clients and deduplicates retries', async () => {
  assert.deepEqual(await pushChatMessage('group_design', 'msg1'), {ok:true, data:{sent:1}});
  assert.deepEqual(sent[0].tokens, ['bob-token']);
  assert.equal(sent[0].data.url, '/dashboard/chat?c=group_design&m=msg1');
  assert.equal(sent[0].data.body, 'Hello');
  assert.equal(sent[0].data.kind, 'message');
  assert.equal(sent[0].webpush.notification, undefined);
  assert.equal(sent[0].notification, undefined);
  assert.deepEqual(await pushChatMessage('group_design','msg1'), {ok:true,data:{sent:0}});
  assert.equal(sent.length, 1);
});

test('only the current authenticated sender can dispatch a recent persisted message', async () => {
  actor = null; assert.equal((await pushChatMessage('group_design','msg1')).ok, false);
  actor = {uid:'boss',role:'admin',name:'Boss'};
  assert.equal((await pushChatMessage('group_design','msg1')).ok,false);
  actor = {uid:'bob',role:'employee',name:'Bob'};
  assert.equal((await pushChatMessage('group_design','msg1')).ok,false);
  actor = {uid:'alice',role:'employee',name:'Alice'};
  records.get('conversations/group_design/messages/msg1').createdAt = {toMillis:()=>Date.now()-360_000};
  assert.equal((await pushChatMessage('group_design','msg1')).ok,false);
  records.get('conversations/group_design/messages/msg1').createdAt = {toMillis:()=>Date.now()};
  records.get('conversations/group_design/messages/msg1').deleted = true;
  assert.equal((await pushChatMessage('group_design','msg1')).ok,false);
  assert.equal((await pushChatMessage('../users','msg1')).ok,false);
  assert.equal(sent.length,0);
});

test('room mute suppresses chat while mentions override mute and honor mention preference', async () => {
  records.get('users/bob').notificationPrefs = {muted:['group_design']};
  assert.equal((await pushChatMessage('group_design','msg1')).data.sent,0);
  records.get('conversations/group_design/messages/msg1').mentions = ['bob'];
  records.delete('pushDispatches/group_design_msg1');
  assert.equal((await pushChatMessage('group_design','msg1')).data.sent,1);
  assert.equal(sent[0].data.kind,'mention');
  records.get('users/bob').notificationPrefs.mentions = false;
  records.delete('pushDispatches/group_design_msg1');
  assert.equal((await pushChatMessage('group_design','msg1')).data.sent,0);
});

test('team broadcasts include active staff only, with role-specific routes and @everyone only for admins', async () => {
  records.set('conversations/team', {members:[]});
  records.set('conversations/team/messages/m1', {senderId:'alice',text:'Hi',mentions:['everyone'],createdAt:{toMillis:()=>Date.now()}});
  records.get('users/bob').status='banned';
  assert.equal((await pushChatMessage('team','m1')).data.sent,1);
  assert.equal(sent[0].data.kind,'message');
  assert.equal(sent[0].data.url,'/admin/chat?c=team&m=m1');
  assert.deepEqual(sent[0].tokens,['boss-token']);
});

test('client room click routes never send clients into staff routes', async () => {
  records.set('conversations/client_acme', {members:['alice','acme']});
  records.set('conversations/client_acme/messages/m1', {senderId:'alice',text:'Hi',mentions:['acme'],createdAt:{toMillis:()=>Date.now()}});
  assert.equal((await pushChatMessage('client_acme','m1')).data.sent,2);
  const client = sent.find(p=>p.tokens.includes('acme-token'));
  assert.equal(client.data.url,'/client/chat?m=m1');
  assert.equal(client.data.kind,'mention');
});

test('FCM removes only proven invalid tokens, retaining tokens on generic invalid-argument errors', async () => {
  records.set('users/bob/fcmTokens/bad',{});
  records.set('users/bob/fcmTokens/payloaderror',{});
  results = {successCount:0,responses:[
    {error:{code:'messaging/registration-token-not-registered'}},
    {error:{code:'messaging/invalid-registration-token'}},
    {error:{code:'messaging/invalid-argument'}},
  ]};
  await sendPush(['bob'],{kind:'message',title:'Hello',body:'Test',url:'/dashboard/chat'});
  assert.deepEqual(deleted,['users/bob/fcmTokens/bob-token','users/bob/fcmTokens/bad']);
  assert.equal(records.has('users/bob/fcmTokens/payloaderror'),true);
});

test('cabin/update sends require an admin, active employee and enabled preference', async () => {
  assert.equal((await pushToEmployees(['bob'],'cabin')).ok,false);
  actor = {uid:'boss',role:'admin',name:'Boss'};
  assert.equal((await pushToEmployees(['bob'],'mention')).ok,false);
  records.get('users/bob').notificationPrefs={cabin:false};
  assert.equal((await pushToEmployees(['alice','bob','acme','boss'],'cabin')).data.sent,1);
  assert.deepEqual(sent[0].tokens,['alice-token']);
  records.get('users/alice').status='removed';
  assert.equal((await pushToEmployees(['alice'],'update')).data.sent,0);
});
