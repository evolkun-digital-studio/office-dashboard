// Local emulator only. The session boundary is mocked; action permission checks and writes are real.
const { before, after, test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
assert.match(process.env.FIRESTORE_EMULATOR_HOST, /^(127\.0\.0\.1|localhost):\d+$/);
const app = initializeApp({ projectId: 'demo-office' });
const db = getFirestore(app);
let actor = { uid: 'actionAdmin', name: 'Admin', role: 'admin' };
const activeActor = async () => actor && (await db.doc(`users/${actor.uid}`).get()).get('status') === 'active' ? actor : null;
const moduleUrl = (file) => pathToFileURL(path.resolve(file)).href;
mock.module(moduleUrl('lib/admin/session.ts'), { namedExports: {
  getSession: activeActor,
  requireAdmin: async () => { const session = await activeActor(); if (session?.role !== 'admin') throw new Error('Not authorised'); return session; },
} });
const cleaned = [];
mock.module(moduleUrl('lib/supabase/server.ts'), { namedExports: {
  removeStoragePrefix: async (prefix) => { cleaned.push(prefix); },
  chatStorage: () => ({ info: async () => ({ data: { size: 10, contentType: 'application/pdf' }, error: null }) }),
} });
let projects, tasks, groups, files, projectDraft;
const login = (uid, role = 'employee') => { actor = { uid, role, name: uid }; };
before(async () => {
  for (const [uid, role] of [['actionAdmin', 'admin'], ['actionAlice', 'employee'], ['actionBob', 'employee']]) await db.doc(`users/${uid}`).set({ name: uid, role, status: 'active', createdAt: Timestamp.now() });
  const load = async (file) => { const module = await import(moduleUrl(file)); return module.default ?? module; };
  projects = await load('lib/admin/projects.ts'); tasks = await load('lib/admin/tasks.ts'); groups = await load('lib/admin/groups.ts'); files = await load('lib/admin/project-files.ts');
  ({ projectDraft } = await load('lib/projects.ts'));
});
after(async () => { mock.restoreAll(); await deleteApp(app); });

test('project actions enforce leads, sync group membership, and update safe progress/activity atomically', async () => {
  login('actionAdmin', 'admin');
  const draft = { ...projectDraft(), name: 'Action test', code: 'ACT', leadIds: ['actionAlice'], memberIds: ['actionBob'], milestones: [{ id: 'launch', title: 'Launch', dueDate: '', done: false }] };
  const created = await projects.saveProject(null, draft); assert.equal(created.ok, true, created.error);
  const id = created.data.id, ref = db.doc(`projects/${id}`), project = await ref.get();
  const groupRef = db.doc(`conversations/${project.get('conversationId')}`);
  assert.deepEqual((await groupRef.get()).get('members'), ['actionAlice', 'actionBob']);
  login('actionBob'); assert.equal((await projects.saveProject(id, { ...draft, name: 'Unauthorized' })).ok, false);
  login('actionAlice');
  const added = await tasks.saveTask(null, { title: 'Build page', description: '', dueDate: '2026-12-01', assignedTo: 'actionAlice', priority: 'medium', status: 'pending', projectId: id });
  assert.equal(added.ok, true, added.error);
  const task = (await db.collection('tasks').where('projectId', '==', id).get()).docs[0];
  login('actionBob'); assert.equal((await tasks.updateTaskStatus(task.id, 'done')).ok, false);
  assert.equal((await files.attachProjectFiles(id, [{ kind: 'file', path: `projects/${id}/actionBob/m1/file.pdf`, name: 'file.pdf', size: 10, mime: 'application/pdf' }])).ok, false);
  login('actionAlice');
  const done = await tasks.updateTaskStatus(task.id, 'done'); assert.equal(done.ok, true, done.error);
  assert.equal((await db.doc(`projectSummaries/${id}`).get()).get('progress'), 50);
  const milestone = await projects.toggleMilestone(id, 'launch', true); assert.equal(milestone.ok, true, milestone.error);
  assert.equal((await db.doc(`clientProjects/${id}`).get()).get('progress'), 100);
  const attached = await files.attachProjectFiles(id, [{ kind: 'file', path: `projects/${id}/actionAlice/m1/file.pdf`, name: 'file.pdf', size: 10, mime: 'application/pdf' }], 'Latest report');
  assert.equal(attached.ok, true, attached.error);
  assert.equal((await ref.collection('files').get()).size, 1);
  const updated = await projects.saveProject(id, { ...draft, memberIds: [] }); assert.equal(updated.ok, true, updated.error);
  assert.deepEqual((await groupRef.get()).get('members'), ['actionAlice']);
  assert.ok((await ref.collection('activity').get()).size >= 5);
  login('actionAdmin', 'admin');
  const deleted = await projects.deleteProject(id); assert.equal(deleted.ok, true, deleted.error);
  assert.equal((await ref.get()).exists, false); assert.equal((await db.doc(`projectSummaries/${id}`).get()).exists, false);
  assert.equal((await task.ref.get()).get('projectId'), undefined); assert.equal((await groupRef.get()).get('archived'), true);
  assert.ok(cleaned.includes(`projects/${id}`));
});

test('employee project creation requires its toggle; creator becomes a lead; inactive sessions are denied', async () => {
  login('actionAdmin', 'admin'); await projects.saveProjectSettings({ employeesCanSeeAll: true, employeesCanCreate: false });
  const draft = { ...projectDraft(), name: 'Employee project', code: 'EMP' };
  login('actionAlice'); assert.equal((await projects.saveProject(null, draft)).ok, false);
  login('actionAdmin', 'admin'); await projects.saveProjectSettings({ employeesCanSeeAll: true, employeesCanCreate: true });
  login('actionAlice'); const created = await projects.saveProject(null, draft); assert.equal(created.ok, true, created.error);
  assert.ok((await db.doc(`projects/${created.data.id}`).get()).get('leadIds').includes('actionAlice'));
  await db.doc('users/actionAlice').update({ status: 'banned' });
  assert.equal((await projects.setProjectStatus(created.data.id, 'active')).ok, false);
  await db.doc('users/actionAlice').update({ status: 'active' });
});

test('group actions restrict edits to group admins and promote the oldest member when the last admin leaves', async () => {
  login('actionAlice');
  const result = await groups.createGroup({ name: 'Private team', description: '', avatar: '👥', members: ['actionBob'] });
  assert.equal(result.ok, true, result.error);
  const id = result.data.id;
  login('actionAdmin', 'admin'); assert.equal((await groups.updateGroup(id, { kind: 'details', name: 'No', description: '', avatar: '👥' })).ok, false);
  assert.equal((await groups.moderateGroup(id, 'archive')).ok, true); // moderation, no message access
  login('actionBob'); assert.equal((await groups.updateGroup(id, { kind: 'promote', uid: 'actionBob' })).ok, false);
  login('actionAlice'); assert.equal((await groups.updateGroup(id, { kind: 'leave' })).ok, true);
  const snap = await db.doc(`conversations/${id}`).get();
  assert.deepEqual(snap.get('members'), ['actionBob']); assert.deepEqual(snap.get('groupAdmins'), ['actionBob']);
  login('actionBob'); const changed = await groups.updateGroup(id, { kind: 'details', name: 'Design', description: 'Work', avatar: '#a9cfff' }); assert.equal(changed.ok, true, changed.error);
  assert.ok((await db.collection(`conversations/${id}/messages`).get()).size >= 3);
});

test('banning a group admin removes membership and hands administration to a remaining member', async () => {
  login('actionBob');
  const created = await groups.createGroup({ name: 'Succession', description: '', avatar: '👥', members: ['actionAlice'] });
  assert.equal(created.ok, true, created.error);
  await db.doc('users/actionBob').update({ status: 'banned' });
  const shared = await import(moduleUrl('lib/admin/shared.ts'));
  await (shared.default ?? shared).syncMemberInfoEverywhere('actionBob');
  const group = await db.doc(`conversations/${created.data.id}`).get();
  assert.deepEqual(group.get('members'), ['actionAlice']);
  assert.deepEqual(group.get('groupAdmins'), ['actionAlice']);
  await db.doc('users/actionBob').update({ status: 'active' });
});
