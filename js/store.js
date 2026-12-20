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

  function dk(base, id) { return !id || id === 'main' ? base : base + ':' + id; }

  var track = null;    // {dirty: Map(id -> version), tomb: Map(id -> time), ver}

  function persistTrack() {
    if (!track) return Promise.resolve();
    return Promise.all([
      call('put', 'kv', Array.from(track.dirty.keys()), 'syncDirty'),
      call('put', 'kv', Array.from(track.tomb.entries()).map(function (p) { return { id: p[0], at: p[1] }; }), 'syncTomb')
    ]);
  }
  function changed() { if (Store.changes.onChange) { try { Store.changes.onChange(); } catch (e) { /* ignore */ } } }
  function markDirty(ids, opts) {
    if (!track || (opts && opts.fromSync)) return Promise.resolve();
    ids.forEach(function (id) { track.dirty.set(id, ++track.ver); track.tomb.delete(id); });
    return persistTrack().then(changed);
  }
  function markDeleted(id, opts) {
    if (!track || (opts && opts.fromSync)) return Promise.resolve();
    track.dirty.delete(id);
    track.tomb.set(id, new Date().toISOString());
    return persistTrack().then(changed);
  }

  function call(method, name, a, b) {
    return backend().then(function (db) { return db[method](name, a, b); });
  }

  var Store = {
    // Replace the storage backend. Call before init().
    use: function (b) { backendPromise = Promise.resolve(b); volatile = false; engine = 'custom'; },
    init: function () { return backend().then(function () { return { volatile: volatile, engine: engine }; }); },

    getEntries: function () { return call('getAll', 'entries').then(function (r) { return r || []; }); },
    // opts.fromSync: the change came from the server, so it is not a local change to send back.
    putEntry: function (e, opts) {
      return call('put', 'entries', e).then(function () { return markDirty([e.id], opts); });
    },
    putEntries: function (list, opts) {
      return call('putMany', 'entries', list).then(function () { return markDirty(list.map(function (e) { return e.id; }), opts); });
    },
    deleteEntry: function (id, opts) {
      return call('delete', 'entries', id).then(function () { return markDeleted(id, opts); });
    },
    clearEntries: function () { return call('clear', 'entries'); },

    getKV: function (k) { return call('get', 'kv', k); },
    setKV: function (k, v) { return call('put', 'kv', v, k); },

    /*
     * Dictionaries (several can be kept). A dictionary file (a Blob) and its parsed index are stored
     * separately. The id "main" (or none) uses the original keys, so older installs need no migration.
     */
    getDictRecord: function (id) { return call('get', 'blobs', dk('dict', id)); },
    putDictRecord: function (rec, id) { return call('put', 'blobs', rec, dk('dict', id)); },
    getDictIndex: function (id) { return call('get', 'blobs', dk('dictIndex', id)); },
    putDictIndex: function (idx, id) { return call('put', 'blobs', idx, dk('dictIndex', id)); },

    // Resource files (.mdd): the blobs and their parsed indexes (a map from file signature to index).
    getMedia: function (id) { return call('get', 'blobs', dk('media', id)); },
    putMedia: function (list, id) { return call('put', 'blobs', list, dk('media', id)); },
    getMediaIndex: function (id) { return call('get', 'blobs', dk('mediaIndex', id)); },
    putMediaIndex: function (map, id) { return call('put', 'blobs', map, dk('mediaIndex', id)); },
    deleteDictionary: function (id) {
      return Promise.all(['dict', 'dictIndex', 'media', 'mediaIndex'].map(function (b) { return call('delete', 'blobs', dk(b, id)); }));
    },

    // Books of the reading library: the parsed book (blob store, so it never goes to SQLite).
    getBook: function (id) { return call('get', 'blobs', 'book:' + id); },
    putBook: function (id, doc) { return call('put', 'blobs', doc, 'book:' + id); },
    deleteBook: function (id) { return call('delete', 'blobs', 'book:' + id); },

    clearAll: function () { track = null; return Promise.all([call('clear', 'entries'), call('clear', 'kv')]); },

    /*
     * Which cards changed on this device since the last sync (used by js/sync.js). Only recorded
     * while tracking is on, i.e. while the user is signed in.
     */
    changes: {
      // Start recording. With allEntries (first sync after signing in) every card counts as changed.
      enable: function (allEntries) {
        return Promise.all([call('get', 'kv', 'syncDirty'), call('get', 'kv', 'syncTomb')]).then(function (r) {
          track = { dirty: new Map(), tomb: new Map(), ver: 0 };
          (r[0] || []).forEach(function (id) { track.dirty.set(id, 0); });
          (r[1] || []).forEach(function (t) { track.tomb.set(t.id, t.at); });
          (allEntries || []).forEach(function (e) { track.dirty.set(e.id, 0); });
          return persistTrack();
        });
      },
      disable: function () {
        track = null;
        return Promise.all([call('delete', 'kv', 'syncDirty'), call('delete', 'kv', 'syncTomb')]);
      },
      enabled: function () { return !!track; },
      // What to send now. Pass the result to done() once the server has accepted it.
      snapshot: function () {
        if (!track) return { ids: [], tombs: [] };
        return {
          ids: Array.from(track.dirty.entries()).map(function (p) { return { id: p[0], v: p[1] }; }),
          tombs: Array.from(track.tomb.entries()).map(function (p) { return { id: p[0], at: p[1] }; })
        };
      },
      done: function (snap) {
        if (!track) return Promise.resolve();
        snap.ids.forEach(function (x) { if (track.dirty.get(x.id) === x.v) track.dirty.delete(x.id); });
        snap.tombs.forEach(function (t) { if (track.tomb.get(t.id) === t.at) track.tomb.delete(t.id); });
        return persistTrack();
      },
      onChange: null     // set to a function: called after a local change was recorded
    },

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
