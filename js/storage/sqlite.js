/*!
 * storage/sqlite.js - backend used by the installed app (Windows, Android).
 * The notebook ("entries") and small settings ("kv") are kept in a SQLite file through the Rust
 * commands db_*; everything else (dictionary blobs, and the open book under kv "doc") stays in
 * IndexedDB because those are large. On the first run the notebook and settings are copied over from
 * IndexedDB; the old copy is left untouched.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SqliteBackend = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MIGRATED = '__migratedFromIdb';
  var IDB_ONLY_KV = { doc: true };

  function inSql(name, key) { return name === 'entries' || (name === 'kv' && !IDB_ONLY_KV[key]); }
  function parse(v) { return v == null ? undefined : JSON.parse(v); }

  function create(invoke, idb) {
    return {
      get: function (name, k) {
        if (!inSql(name, k)) return idb.get(name, k);
        return invoke('db_get', { collection: name, key: k }).then(parse);
      },
      getAll: function (name) {
        if (name !== 'entries' && name !== 'kv') return idb.getAll(name);
        return invoke('db_get_all', { collection: name }).then(function (rows) {
          return rows.filter(function (r) { return r[0] !== MIGRATED; }).map(function (r) { return JSON.parse(r[1]); });
        });
      },
      put: function (name, value, key) {
        var k = name === 'entries' ? value.id : key;
        if (!inSql(name, k)) return idb.put(name, value, key);
        return invoke('db_put', { collection: name, key: k, value: JSON.stringify(value === undefined ? null : value) });
      },
      putMany: function (name, values) {
        if (name !== 'entries') return idb.putMany(name, values);
        return invoke('db_put_many', { collection: name, items: values.map(function (v) { return [v.id, JSON.stringify(v)]; }) });
      },
      delete: function (name, k) {
        if (!inSql(name, k)) return idb.delete(name, k);
        return invoke('db_delete', { collection: name, key: k });
      },
      clear: function (name) {
        if (name !== 'entries' && name !== 'kv') return idb.clear(name);
        if (name === 'kv') {
          // keep the "already migrated" marker so wiped data is not copied back from IndexedDB
          return invoke('db_get', { collection: 'kv', key: MIGRATED }).then(function (m) {
            return invoke('db_clear', { collection: 'kv' }).then(function () {
              return m == null ? null : invoke('db_put', { collection: 'kv', key: MIGRATED, value: m });
            });
          }).then(function () { return idb.clear('kv'); });
        }
        return invoke('db_clear', { collection: name }).then(function () { return idb.clear(name); });
      },
      dump: function (name) { return idb.dump(name); }
    };
  }

  function migrate(invoke, idb) {
    return invoke('db_get', { collection: 'kv', key: MIGRATED }).then(function (done) {
      if (done != null) return;
      return idb.dump('entries').then(function (entries) {
        if (!entries.length) return;
        return invoke('db_put_many', { collection: 'entries', items: entries.map(function (p) { return [String(p[0]), JSON.stringify(p[1])]; }) });
      }).then(function () { return idb.dump('kv'); }).then(function (kvs) {
        return kvs.reduce(function (chain, p) {
          if (IDB_ONLY_KV[p[0]]) return chain;
          return chain.then(function () { return invoke('db_put', { collection: 'kv', key: String(p[0]), value: JSON.stringify(p[1] === undefined ? null : p[1]) }); });
        }, Promise.resolve());
      }).then(function () {
        return invoke('db_put', { collection: 'kv', key: MIGRATED, value: JSON.stringify({ at: new Date().toISOString() }) });
      });
    });
  }

  function open(invoke, idb) {
    return migrate(invoke, idb).then(function () { return create(invoke, idb); });
  }

  return { open: open, create: create };
});
