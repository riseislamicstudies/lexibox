/* Sync end to end: node tests/test-sync.js  (needs php on the PATH). Two devices talk to a real server. */
'use strict';
const assert = require('assert');
const { spawn } = require('child_process');
const os = require('os'), path = require('path'), fs = require('fs');
const createMemoryBackend = require('../js/storage/memory.js');
const L = require('../js/leitner.js');
const SyncMod = require('../js/sync.js');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function freshStore() {
  // js/store.js keeps one backend per module instance, so every "device" gets its own copy of it.
  const p = require.resolve('../js/store.js');
  delete require.cache[p];
  const S = require('../js/store.js');
  S.use(createMemoryBackend());
  return S;
}
async function device() {
  const Store = freshStore();
  await Store.init();
  const sync = SyncMod.create({ Store, Leitner: L, fetch: (u, o) => fetch(u, o) });
  await sync.load();
  return { Store, sync };
}
const card = (id, word, updated, extra) => Object.assign(L.newEntry ? L.newEntry({ word }, '2026-01-01', updated) : {}, { id, word, updated }, extra || {});
const words = async (d) => (await d.Store.getEntries()).map((e) => e.word).sort();

(async function () {
  const dbFile = path.join(os.tmpdir(), 'lexibox-sync-' + process.pid + '.sqlite');
  try { fs.unlinkSync(dbFile); } catch (e) { /* none */ }
  const port = 8800 + Math.floor(Math.random() * 500);
  const php = spawn('php', ['-S', '127.0.0.1:' + port, path.join(__dirname, '../server/tests/router.php')], {
    env: Object.assign({}, process.env, { LEXIBOX_TEST_DB: dbFile }), stdio: 'ignore'
  });
  const server = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) {
    try { await fetch(server + '/index.php?r=ping'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }

  try {
    const A = await device(), B = await device();
    await A.Store.putEntries([card('a1', 'apple', '2026-01-01T10:00:00.000Z'), card('a2', 'pear', '2026-01-01T10:00:01.000Z')]);

    await test('sign-in problems are reported clearly', async () => {
      await assert.rejects(() => A.sync.login(server, 'nobody@example.com', 'secret-pass-1'), /password|account|No/i);
      await assert.rejects(() => A.sync.login('http://127.0.0.1:1', 'x@example.com', 'secret-pass-1'), /reach/);
    });

    const grant = (email, plan, days) => fetch(server + '/index.php?r=grant', { method: 'POST', body: JSON.stringify({ key: 'test-key', email, plan, days }) }).then((r) => r.json());

    await test('a Free account stays signed in but does not sync until it upgrades', async () => {
      await A.sync.register(server, 'Me@Example.com', 'secret-pass-1', 'phone');
      assert.strictEqual(A.sync.account().email, 'me@example.com');
      assert.strictEqual(A.sync.account().plan, 'free');
      assert.strictEqual(A.sync.status, 'upgrade');
      await A.sync.syncNow();                                   // resolves, does not throw
      assert.strictEqual(A.sync.status, 'upgrade');
      await B.sync.login(server, 'me@example.com', 'secret-pass-1', 'tablet');
      assert.deepStrictEqual(await words(B), []);               // nothing was uploaded
    });

    await test('after upgrading, the same sign-in uploads the existing cards', async () => {
      assert.strictEqual((await grant('me@example.com', 'pro', 30)).plan, 'pro');
      assert.strictEqual((await fetch(server + '/index.php?r=grant', { method: 'POST', body: JSON.stringify({ key: 'wrong', email: 'x', plan: 'pro' }) })).status, 403);
      let seen = null; A.sync.onPlan = (p) => { seen = p; };
      await A.sync.refreshPlan();
      assert.strictEqual(seen, 'pro');
      assert.strictEqual(A.sync.account().plan, 'pro');
      assert.ok(A.sync.account().until);
      assert.ok(A.sync.account().lastSync);
      assert.strictEqual(A.sync.status, 'idle');
    });

    await test('device B signs in and receives the cards', async () => {
      await B.sync.logout();
      await B.sync.login(server, 'me@example.com', 'secret-pass-1', 'tablet');
      assert.deepStrictEqual(await words(B), ['apple', 'pear']);
    });

    await test('a new card and a review travel both ways', async () => {
      await B.Store.putEntry(card('b1', 'banana', '2026-01-02T08:00:00.000Z'));
      const a1 = (await A.Store.getEntries()).find((e) => e.id === 'a1');
      const rev = L.answer(a1, true, L.normalizeSettings({}), '2026-01-03', '2026-01-03T09:00:00.000Z');
      await A.Store.putEntry(rev);
      await B.sync.syncNow(); await A.sync.syncNow(); await B.sync.syncNow();
      assert.deepStrictEqual(await words(A), ['apple', 'banana', 'pear']);
      const onB = (await B.Store.getEntries()).find((e) => e.id === 'a1');
      assert.strictEqual(onB.reps, rev.reps);
      assert.strictEqual(onB.history.length, rev.history.length);
    });

    await test('reviews made on both devices while offline are both kept', async () => {
      const s = L.normalizeSettings({});
      const ea = (await A.Store.getEntries()).find((e) => e.id === 'a2');
      const eb = (await B.Store.getEntries()).find((e) => e.id === 'a2');
      await A.Store.putEntry(L.answer(ea, true, s, '2026-01-04', '2026-01-04T09:00:00.000Z'));
      await B.Store.putEntry(L.answer(eb, false, s, '2026-01-04', '2026-01-04T10:00:00.000Z'));
      await A.sync.syncNow(); await B.sync.syncNow(); await A.sync.syncNow();
      const x = (await A.Store.getEntries()).find((e) => e.id === 'a2');
      const y = (await B.Store.getEntries()).find((e) => e.id === 'a2');
      assert.strictEqual(x.history.length, 2);
      assert.deepStrictEqual(x, y);
    });

    await test('deleting a card on one device removes it on the other', async () => {
      await B.Store.deleteEntry('b1');
      await B.sync.syncNow(); await A.sync.syncNow();
      assert.deepStrictEqual(await words(A), ['apple', 'pear']);
    });

    await test('a card edited after it was deleted elsewhere survives', async () => {
      const e = (await A.Store.getEntries()).find((x) => x.id === 'a1');
      await B.Store.deleteEntry('a1');
      await B.sync.syncNow();
      await A.Store.putEntry(Object.assign({}, e, { updated: '2099-01-01T00:00:00.000Z', note: 'kept' }));
      await A.sync.syncNow(); await B.sync.syncNow();
      assert.ok((await words(B)).includes('apple'));
      assert.ok((await words(A)).includes('apple'));
    });

    await test('many cards go in several parts', async () => {
      const list = [];
      for (let i = 0; i < 1050; i++) list.push(card('m' + i, 'w' + i, '2026-02-01T00:00:00.000Z'));
      await A.Store.putEntries(list);
      await A.sync.syncNow(); await B.sync.syncNow();
      assert.strictEqual((await B.Store.getEntries()).length, 1050 + 2);
    });

    await test('nothing is sent when nothing changed', async () => {
      const before = JSON.stringify(Store_snap(A));
      await A.sync.syncNow();
      assert.strictEqual(JSON.stringify(Store_snap(A)), before);
      assert.strictEqual(A.Store.changes.snapshot().ids.length, 0);
    });
    function Store_snap(d) { return d.Store.changes.snapshot(); }

    await test('sign out stops tracking; sign in again works', async () => {
      await B.sync.logout();
      assert.strictEqual(B.sync.account(), null);
      assert.strictEqual(B.Store.changes.enabled(), false);
      await B.sync.login(server, 'me@example.com', 'secret-pass-1');
      assert.strictEqual((await B.Store.getEntries()).length, 1052);
    });

    await test('a revoked sign-in is noticed and the user is signed out', async () => {
      const C = await device();
      await C.sync.login(server, 'me@example.com', 'secret-pass-1');
      const other = await device();
      await other.sync.login(server, 'me@example.com', 'secret-pass-1');
      await assert.rejects(() => other.sync.deleteAccount('wrong-password'), /password/i);
      await other.sync.deleteAccount('secret-pass-1');
      await assert.rejects(() => C.sync.syncNow());
      assert.strictEqual(C.sync.account(), null);
      assert.ok(/sign in again/i.test(C.sync.error));
      assert.strictEqual((await C.Store.getEntries()).length, 1052);   // local cards stay
    });
  } finally {
    php.kill();
    try { fs.unlinkSync(dbFile); } catch (e) { /* ignore */ }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
