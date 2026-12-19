/* Storage tests: node tests/test-store.js. Any new backend should pass the same checks. */
'use strict';
const assert = require('assert');
const createMemoryBackend = require('../js/storage/memory.js');
const Store = require('../js/store.js');
const L = require('../js/leitner.js');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

(async function () {
  await test('without IndexedDB it falls back to memory and says so', async () => {
    assert.strictEqual((await Store.init()).volatile, true);
  });
  await test('use() plugs in another backend', async () => {
    Store.use(createMemoryBackend());
    assert.strictEqual((await Store.init()).volatile, false);
  });
  await test('entries: put, replace by id, putMany, delete, clear', async () => {
    await Store.putEntry({ id: 'a', word: 'one' });
    await Store.putEntry({ id: 'a', word: 'uno' });
    await Store.putEntries([{ id: 'b', word: 'two' }, { id: 'c', word: 'three' }]);
    await Store.deleteEntry('b');
    assert.deepStrictEqual((await Store.getEntries()).map((e) => e.word), ['uno', 'three']);
    await Store.clearEntries();
    assert.deepStrictEqual(await Store.getEntries(), []);
  });
  await test('clearAll removes entries and settings but keeps the dictionary', async () => {
    await Store.putEntry({ id: 'a' });
    await Store.setKV('settings', { sessionLimit: 5 });
    await Store.putDictRecord({ sig: 'x' });
    await Store.clearAll();
    assert.deepStrictEqual(await Store.getEntries(), []);
    assert.strictEqual(await Store.getKV('settings'), undefined);
    assert.deepStrictEqual(await Store.getDictRecord(), { sig: 'x' });
  });
  await test('new ids are UUIDs and each review is its own identified event', async () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const s = L.normalizeSettings();
    let e = L.newEntry({ word: 'w' }, '2026-01-01');
    assert.match(e.id, uuid);
    e = L.answer(e, true, s, '2026-01-01', '2026-01-01T08:00:00.000Z');
    e = L.answer(e, false, s, '2026-01-02', '2026-01-02T09:00:00.000Z');
    assert.match(e.history[0].id, uuid);
    assert.notStrictEqual(e.history[0].id, e.history[1].id);
    assert.strictEqual(e.history[1].at, '2026-01-02T09:00:00.000Z');
  });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
