const { beforeEach, after, test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const moduleUrl = file => pathToFileURL(path.resolve(file)).href;
const writes = [], canvases = [];
let webp, impossible, closed;
const originals = ['window', 'document', 'createImageBitmap'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
const firestore = Object.fromEntries(['arrayRemove', 'arrayUnion', 'collection', 'deleteField', 'getDoc', 'runTransaction', 'serverTimestamp', 'setDoc', 'updateDoc'].map(name => [name, () => ({ name })]));
firestore.doc = (parent, ...parts) => ({ path: [parent.path, ...parts].filter(Boolean).join('/') });
firestore.writeBatch = () => ({ update() {}, set: (ref, value) => writes.push([ref.path, value]), commit: async () => {} });
mock.module(moduleUrl(require.resolve('firebase/firestore')), { namedExports: firestore, defaultExport: firestore });
mock.module(moduleUrl('lib/firebase/client.ts'), { namedExports: { db: () => ({}) } });
mock.module(moduleUrl('lib/activity.ts'), { namedExports: { recordMessageSent: async () => {} } });
mock.module(moduleUrl('lib/admin/chat-push.ts'), { namedExports: { pushChatMessage: async () => ({ ok: true }) } });
let prepareImage, imagePreviewSource, sendMessage, validImageThumbnail;
beforeEach(async () => {
  writes.length = 0; canvases.length = 0; webp = true; impossible = false; closed = 0;
  const createImageBitmap = async () => ({ width: 3200, height: 1800, close: () => { closed++; } });
  const document = { createElement: tag => {
    assert.equal(tag, 'canvas');
    const canvas = { width: 0, height: 0,
      getContext: () => ({ drawImage() {}, fillRect() {} }),
      toDataURL(type) {
        if (impossible) return 'data:,';
        const mime = type === 'image/webp' && !webp ? 'image/png' : type;
        // Deliberately make 240px noisy previews exceed the budget to exercise resizing.
        const size = this.width >= 200 ? 12000 : this.width >= 100 ? 8000 : 200;
        return `data:${mime};base64,${'A'.repeat(size)}`;
      },
      toBlob(callback, type) { callback(new Blob(['compressed'], { type })); },
    };
    canvases.push(canvas);
    return canvas;
  } };
  for (const [key, value] of Object.entries({ window: { createImageBitmap }, createImageBitmap, document })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const load = async file => { const m = await import(moduleUrl(file)); return m.default ?? m; };
  ({ prepareImage, imagePreviewSource } = await load('lib/attachments.ts'));
  ({ sendMessage } = await load('lib/chat.ts'));
  ({ validImageThumbnail } = await load('lib/files.ts'));
});
after(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  }
});

test('image preparation bounds the thumbnail, reserves the tiny blur, and releases decoded pixels', async () => {
  const prepared = await prepareImage(new File(['source'], 'photo.png', { type: 'image/png' }));
  assert.equal(validImageThumbnail(prepared.thumbnail), true);
  assert.ok(prepared.thumbnail.length <= 10000);
  assert.deepEqual(canvases.slice(0, 2).map(c => c.width), [240, 160]);
  assert.ok(prepared.blur.length < prepared.thumbnail.length);
  assert.equal(prepared.width, 1600);
  assert.equal(prepared.height, 900);
  assert.equal(closed, 1);
});

test('preview encoding falls back to JPEG when WebP is unavailable and preserves full GIFs', async () => {
  webp = false;
  const gif = new File(['animated-source'], 'photo.gif', { type: 'image/gif' });
  const prepared = await prepareImage(gif);
  assert.match(prepared.thumbnail, /^data:image\/jpeg;base64,/);
  assert.equal(prepared.blob, gif);
  assert.equal(prepared.mime, 'image/gif');
  assert.equal(closed, 1);
});

test('failed preview encoding releases decoded pixels and reports a useful error', async () => {
  impossible = true;
  await assert.rejects(prepareImage(new File(['source'], 'photo.png', { type: 'image/png' })), /compress.*preview/);
  assert.equal(closed, 1);
});

test('chat serialization persists bounded previews and rejects unsafe or oversized values before writing', async () => {
  const attachment = { kind: 'image', path: 'chat/team/alice/m1/photo.webp', name: 'photo.webp', size: 1000, mime: 'image/webp', thumbnail: 'data:image/webp;base64,AAAA' };
  const sender = { uid: 'alice', name: 'Alice', role: 'employee' };
  await sendMessage('team', sender, { id: 'm1', text: '', attachments: [attachment] }, { exists: true });
  assert.equal(writes[0][1].attachments[0].thumbnail, attachment.thumbnail);
  for (const thumbnail of ['https://external.test/photo.jpg', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,AAAA', `data:image/jpeg;base64,${'A'.repeat(10000)}`, 25]) {
    assert.equal(validImageThumbnail(thumbnail), false);
    await assert.rejects(sendMessage('team', sender, { id: 'm1', text: '', attachments: [{ ...attachment, thumbnail }] }, { exists: true }), /Invalid image thumbnail/);
  }
  assert.equal(writes.length, 1);
});

test('new photo tiles supply only their compressed source to the URL hook; legacy images retain access', () => {
  const thumbnail = 'data:image/webp;base64,AAAA';
  const a = { path: 'chat/team/alice/m1/photo.webp', thumbnail };
  assert.deepEqual(imagePreviewSource(a), { path: undefined, local: thumbnail });
  assert.equal(a.path, 'chat/team/alice/m1/photo.webp'); // Original remains available to the lightbox.
  assert.deepEqual(imagePreviewSource({ ...a, local: 'blob:upload' }), { path: undefined, local: 'blob:upload' });
  assert.deepEqual(imagePreviewSource({ path: a.path }), { path: a.path, local: undefined });
});
