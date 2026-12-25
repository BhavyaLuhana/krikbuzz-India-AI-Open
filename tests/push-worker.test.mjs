import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const workerPath = fileURLToPath(new URL('../web/dist/sw.js', import.meta.url));
const workerSource = await readFile(workerPath, 'utf8');

function createWorker({ windows = [], onOpenWindow = () => {} } = {}) {
  const listeners = new Map();
  const notifications = [];
  const context = vm.createContext({
    self: {
      location: { origin: 'https://krikbuzz.test' },
      addEventListener(type, callback) {
        listeners.set(type, callback);
      },
      registration: {
        showNotification(title, options) {
          notifications.push({ title, options });
          return Promise.resolve();
        }
      },
      clients: {
        matchAll: async () => windows,
        openWindow: async url => {
          onOpenWindow(url);
          return { url };
        }
      }
    }
  });
  vm.runInContext(workerSource, context, { filename: workerPath });
  return { listeners, notifications };
}

function dispatchPush(worker, data) {
  const pending = [];
  worker.listeners.get('push')({
    data: data === undefined ? null : { json: () => data },
    waitUntil(promise) { pending.push(promise); }
  });
  return Promise.all(pending);
}

test('push displays wicket title, body, and sequence tag', async () => {
  const worker = createWorker();
  await dispatchPush(worker, { type: 'wicket', seq: 123, title: 'Wicket!', body: 'Mumbai 24/2' });

  assert.equal(worker.notifications.length, 1);
  assert.equal(worker.notifications[0].title, 'Wicket!');
  assert.equal(worker.notifications[0].options.body, 'Mumbai 24/2');
  assert.equal(worker.notifications[0].options.tag, 'wicket-123');
});

test('push ignores missing and invalid payloads', async () => {
  const worker = createWorker();
  await dispatchPush(worker);
  await dispatchPush(worker, null);

  const pending = [];
  worker.listeners.get('push')({
    data: { json() { throw new SyntaxError('invalid JSON'); } },
    waitUntil(promise) { pending.push(promise); }
  });
  await Promise.all(pending);
  assert.equal(worker.notifications.length, 0);
});

test('notification click closes and focuses an existing same-origin root tab', async () => {
  const sameOrigin = { url: 'https://krikbuzz.test/' };
  const otherOrigin = { url: 'https://elsewhere.test/' };
  const focused = [];
  const worker = createWorker({ windows: [otherOrigin, sameOrigin] });
  sameOrigin.focus = async () => { focused.push(sameOrigin); };
  let closed = false;
  const pending = [];

  worker.listeners.get('notificationclick')({
    notification: { close() { closed = true; } },
    waitUntil(promise) { pending.push(promise); }
  });
  await Promise.all(pending);

  assert.equal(closed, true);
  assert.deepEqual(focused, [sameOrigin]);
});

test('notification click opens root when there is no same-origin tab', async () => {
  const opened = [];
  const worker = createWorker({
    windows: [{ url: 'https://elsewhere.test/' }],
    onOpenWindow: url => opened.push(url)
  });

  const pending = [];
  worker.listeners.get('notificationclick')({
    notification: { close() {} },
    waitUntil(promise) { pending.push(promise); }
  });
  await Promise.all(pending);
  assert.deepEqual(opened, ['/']);
});
