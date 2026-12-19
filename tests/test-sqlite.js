/* Tests of the SQLite storage backend with a fake "invoke" that behaves like the Rust commands: node tests/test-sqlite.js */
'use strict';
const assert = require('assert');
const Sqlite = require('../js/storage/sqlite.js');
const createMemoryBackend = require('../js/storage/memory.js');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

function fakeRust() {
  const t = new Map();           // "collection\u0000key" -> text
  const calls = [];
  const k = (c, key) => c + '\u0000' + key;
  async function invoke(cmd, a) {
    calls.push(cmd);
    switch (cmd) {
      case 'db_get': return t.has(k(a.collection, a.key)) ? t.get(k(a.collection, a.key)) : null;
      case 'db_get_all': return [...t.entries()].filter(([x]) => x.startsWith(a.collection + '\u0000')).map(([x, v]) => [x.split('\u0000')[1], v]).sort();
      case 'db_put': assert.strictEqual(typeof a.value, 'string'); t.set(k(a.collection, a.key), a.value); return;
      case 'db_put_many': a.items.forEach(([key, v]) => t.set(k(a.collection, key), v)); return;
      case 'db_delete': t.delete(k(a.collection, a.key)); return;
      case 'db_clear': [...t.keys()].filter((x) => x.startsWith(a.collection + '\u0000')).forEach((x) => t.delete(x)); return;
      default: throw new Error('unknown command ' + cmd);
    }
  }
  return { invoke, t, calls };
}

(async function () {
  await test('first run copies notebook and settings from IndexedDB, but not the open book', async () => {
    const idb = createMemoryBackend(), rust = fakeRust();
    await idb.put('entries', { id: 'e1', word: 'ephemeral' });
    await idb.put('entries', { id: 'e2', word: 'run' });
    await idb.put('kv', { sessionLimit: 7 }, 'settings');
    await idb.put('kv', { big: 'book' }, 'doc');
    await idb.put('blobs', { sig: 1 }, 'dict');
    const b = await Sqlite.open(rust.invoke, idb);
    assert.deepStrictEqual((await b.getAll('entries')).map((e) => e.word).sort(), ['ephemeral', 'run']);
    assert.deepStrictEqual(await b.get('kv', 'settings'), { sessionLimit: 7 });
    assert.deepStrictEqual(await b.get('kv', 'doc'), { big: 'book' });         // still served from IndexedDB
    assert.ok(!rust.t.has('kv\u0000doc'));
    assert.deepStrictEqual(await b.get('blobs', 'dict'), { sig: 1 });
    assert.strictEqual((await idb.dump('entries')).length, 2, 'the old copy is left in place');
  });
  await test('the copy happens once: later IndexedDB changes are not copied again', async () => {
    const idb = createMemoryBackend(), rust = fakeRust();
    await idb.put('entries', { id: 'e1', word: 'a' });
    let b = await Sqlite.open(rust.invoke, idb);
    await b.put('entries', { id: 'e1', word: 'changed' });
    await idb.put('entries', { id: 'e1', word: 'a' });
    b = await Sqlite.open(rust.invoke, idb);
    assert.strictEqual((await b.get('entries', 'e1')).word, 'changed');
  });
  await test('an empty first run still records that it has run', async () => {
    const rust = fakeRust();
    await Sqlite.open(rust.invoke, createMemoryBackend());
    assert.ok(rust.t.has('kv\u0000__migratedFromIdb'));
  });
  await test('put, replace, putMany, delete, clear for entries; unicode survives', async () => {
    const rust = fakeRust(), b = await Sqlite.open(rust.invoke, createMemoryBackend());
    await b.put('entries', { id: 'a', word: 'یک' });
    await b.put('entries', { id: 'a', word: 'uno' });
    await b.putMany('entries', [{ id: 'b', word: 'دو' }, { id: 'c', word: 'three' }]);
    await b.delete('entries', 'b');
    assert.deepStrictEqual((await b.getAll('entries')).map((e) => e.word), ['uno', 'three']);
    await b.clear('entries');
    assert.deepStrictEqual(await b.getAll('entries'), []);
  });
  await test('kv values of any JSON type, and missing keys are undefined', async () => {
    const rust = fakeRust(), b = await Sqlite.open(rust.invoke, createMemoryBackend());
    await b.put('kv', true, 'tourSeen'); await b.put('kv', null, 'docPos'); await b.put('kv', 'x', 's');
    assert.strictEqual(await b.get('kv', 'tourSeen'), true);
    assert.strictEqual(await b.get('kv', 'docPos'), null);
    assert.strictEqual(await b.get('kv', 'missing'), undefined);
  });
  await test('wiping clears the notebook and settings in both places and does not bring old data back', async () => {
    const idb = createMemoryBackend(), rust = fakeRust();
    await idb.put('entries', { id: 'e1', word: 'a' });
    await idb.put('kv', { x: 1 }, 'settings'); await idb.put('kv', 'book', 'doc'); await idb.put('blobs', { s: 1 }, 'dict');
    let b = await Sqlite.open(rust.invoke, idb);
    await b.clear('entries'); await b.clear('kv');
    assert.deepStrictEqual(await b.getAll('entries'), []);
    assert.strictEqual(await b.get('kv', 'settings'), undefined);
    assert.strictEqual(await b.get('kv', 'doc'), undefined);
    assert.deepStrictEqual(await b.get('blobs', 'dict'), { s: 1 }, 'the dictionary is kept');
    await idb.put('entries', { id: 'old', word: 'old' });          // would come back if migration ran again
    b = await Sqlite.open(rust.invoke, idb);
    assert.deepStrictEqual(await b.getAll('entries'), []);
  });
  await test('Store uses it when running inside the app, and falls back to IndexedDB if it fails', async () => {
    global.self = global; // store.js reads self
    const rust = fakeRust();
    global.__TAURI__ = { core: { invoke: rust.invoke } };
    global.SqliteBackend = Sqlite;
    global.IndexedDbBackend = { open: async () => createMemoryBackend() };
    delete require.cache[require.resolve('../js/store.js')];
    let Store = require('../js/store.js');
    assert.deepStrictEqual(await Store.init(), { volatile: false, engine: 'sqlite' });
    await Store.putEntry({ id: 'z', word: 'zebra' });
    assert.strictEqual((await Store.getEntries())[0].word, 'zebra');
    assert.ok(rust.calls.includes('db_put'));
    global.__TAURI__ = { core: { invoke: async () => { throw new Error('no database'); } } };
    delete require.cache[require.resolve('../js/store.js')];
    Store = require('../js/store.js');
    assert.deepStrictEqual(await Store.init(), { volatile: false, engine: 'indexeddb' });
  });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
