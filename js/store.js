/*!
 * store.js - what the app persists: notebook entries, settings, and the dictionary file + its index.
 * The actual storage is a backend (js/storage/): IndexedDB, or memory if that is unavailable
 * (volatile=true). Another platform (e.g. SQLite in a native app) plugs in with Store.use().
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, require('./storage/memory.js'));
  else root.Store = factory(root, root.MemoryBackend);
})(typeof self !== 'undefined' ? self : this, function (root, createMemoryBackend) {
  'use strict';

  var backendPromise = null;
  var volatile = false;
  var engine = 'none';

  function backend() {
    if (backendPromise) return backendPromise;
    var idbOpen = function () { return root.IndexedDbBackend ? root.IndexedDbBackend.open() : Promise.reject(new Error('No storage backend')); };
    var T = root.__TAURI__, opening;
    if (T && T.core && T.core.invoke && root.SqliteBackend) {
      // Installed app: notebook and settings live in a SQLite file; big files stay in IndexedDB.
      opening = idbOpen().then(function (idb) {
        return root.SqliteBackend.open(T.core.invoke, idb).then(function (b) { engine = 'sqlite'; return b; });
      }).catch(function () { return idbOpen(); });
    } else opening = idbOpen();
    backendPromise = opening.then(function (b) { if (engine === 'none') engine = 'indexeddb'; return b; })
      .catch(function () { volatile = true; engine = 'memory'; return createMemoryBackend(); });
    return backendPromise;
  }

  function call(method, name, a, b) {
    return backend().then(function (db) { return db[method](name, a, b); });
  }

  var Store = {
    // Replace the storage backend. Call before init().
    use: function (b) { backendPromise = Promise.resolve(b); volatile = false; engine = 'custom'; },
    init: function () { return backend().then(function () { return { volatile: volatile, engine: engine }; }); },

    getEntries: function () { return call('getAll', 'entries').then(function (r) { return r || []; }); },
    putEntry: function (e) { return call('put', 'entries', e); },
    putEntries: function (list) { return call('putMany', 'entries', list); },
    deleteEntry: function (id) { return call('delete', 'entries', id); },
    clearEntries: function () { return call('clear', 'entries'); },

    getKV: function (k) { return call('get', 'kv', k); },
    setKV: function (k, v) { return call('put', 'kv', v, k); },

    // The dictionary file (a Blob) and its parsed index are stored separately.
    getDictRecord: function () { return call('get', 'blobs', 'dict'); },
    putDictRecord: function (rec) { return call('put', 'blobs', rec, 'dict'); },
    getDictIndex: function () { return call('get', 'blobs', 'dictIndex'); },
    putDictIndex: function (idx) { return call('put', 'blobs', idx, 'dictIndex'); },

    // Resource files (.mdd): the blobs and their parsed indexes (a map from file signature to index).
    getMedia: function () { return call('get', 'blobs', 'media'); },
    putMedia: function (list) { return call('put', 'blobs', list, 'media'); },
    getMediaIndex: function () { return call('get', 'blobs', 'mediaIndex'); },
    putMediaIndex: function (map) { return call('put', 'blobs', map, 'mediaIndex'); },

    clearAll: function () { return Promise.all([call('clear', 'entries'), call('clear', 'kv')]); },

    // Ask the browser not to evict our data under storage pressure.
    requestPersist: function () {
      if (navigator.storage && navigator.storage.persist) return navigator.storage.persist().catch(function () { return false; });
      return Promise.resolve(false);
    },
    isPersisted: function () {
      if (navigator.storage && navigator.storage.persisted) return navigator.storage.persisted().catch(function () { return false; });
      return Promise.resolve(false);
    },
    isVolatile: function () { return volatile; }
  };

  return Store;
});
