/*!
 * storage/indexeddb.js - storage backend on IndexedDB (see storage/memory.js for the interface).
 * DB_NAME and the object stores must not change without a migration: they hold users' notebooks.
 */
(function (root) {
  'use strict';

  var DB_NAME = 'leitner-dict', DB_VERSION = 1;

  function open() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) return reject(new Error('IndexedDB is not available'));
      var req = root.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      req.onsuccess = function () { resolve(backend(req.result)); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function backend(db) {
    // Runs `work(objectStore)` inside one transaction; resolves with the result of the request it returns.
    function run(name, mode, work) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(name, mode);
        var out = work(tx.objectStore(name));
        tx.oncomplete = function () { resolve(out && 'result' in out ? out.result : undefined); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('Storage transaction failed')); };
      });
    }
    return {
      get: function (name, k) { return run(name, 'readonly', function (s) { return s.get(k); }); },
      getAll: function (name) { return run(name, 'readonly', function (s) { return s.getAll(); }); },
      put: function (name, value, key) { return run(name, 'readwrite', function (s) { return key === undefined ? s.put(value) : s.put(value, key); }); },
      putMany: function (name, values) { return run(name, 'readwrite', function (s) { values.forEach(function (v) { s.put(v); }); }); },
      delete: function (name, k) { return run(name, 'readwrite', function (s) { return s.delete(k); }); },
      clear: function (name) { return run(name, 'readwrite', function (s) { return s.clear(); }); },
      dump: function (name) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(name, 'readonly'), s = tx.objectStore(name);
          var keys = s.getAllKeys(), vals = s.getAll();
          tx.oncomplete = function () { resolve(keys.result.map(function (k, i) { return [k, vals.result[i]]; })); };
          tx.onerror = tx.onabort = function () { reject(tx.error || new Error('Storage read failed')); };
        });
      }
    };
  }

  root.IndexedDbBackend = { open: open };
})(typeof self !== 'undefined' ? self : this);
