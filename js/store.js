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

  // Queue and card stores are different transactions on native and web. Persist intent first;
  // reconcile an interrupted write against actual card presence before sending anything.
  var track = null, serial = Promise.resolve(), queueKey = 'syncQueue2';
  function exclusive(fn) {
    var locks = root.navigator && root.navigator.locks;
    var next = serial.then(function () { return locks ? locks.request('lexibox:cards', fn) : fn(); });
    serial = next.catch(function () {});
    return next;
  }
  function snapshot() {
    return track ? { ids: Array.from(track.dirty, ([id,v])=>({id,v})), tombs: Array.from(track.tomb, ([id,at])=>({id,at})) } : {ids:[], tombs:[]};
  }
  async function loadQueue() {
    var q = await Store.getKV(queueKey);
    if (!q) return;
    if (!q.active) { track = null; return; }
    track = { owner:q.owner, ver:q.ver, dirty:new Map(q.dirty), tomb:new Map(q.tomb) };
  }
  function saveQueue(active) {
    return Store.setKV(queueKey, {active:active!==false, owner:track.owner, ver:track.ver, dirty:Array.from(track.dirty), tomb:Array.from(track.tomb)});
  }
  function dirty(id) { track.dirty.set(id, ++track.ver); track.tomb.delete(id); }
  function deleted(id) {
    track.dirty.delete(id);
    track.tomb.set(id, new Date(Math.max(Date.now(), Date.parse(track.tomb.get(id) || '')+1 || 0)).toISOString());
  }
  function changed() { if (Store.changes.onChange) { try { Store.changes.onChange(); } catch (e) {} } }
  function local(items, remove, opts) {
    return exclusive(async function () {
      await loadQueue();
      var mark = track && !(opts && opts.fromSync);
      if (mark) {
        if (remove != null) deleted(remove); else items.forEach(e=>dirty(e.id));
        await saveQueue();
      }
      if (remove != null) await call('delete','entries',remove);
      else await call('putMany','entries',items);
      if (mark) changed();
      if (Store.onCards) Store.onCards();
    });
  }
  function ack(snap) {
    snap.ids.forEach(x=>{ if (track.dirty.get(x.id)===x.v) track.dirty.delete(x.id); });
    snap.tombs.forEach(t=>{ if (track.tomb.get(t.id)===t.at) track.tomb.delete(t.id); });
  }
  async function readState(owner) {
    await loadQueue();
    if (!track || (track.owner && track.owner!==owner)) throw new Error('Account changed. Reload the app.');
    var entries = await Store.getEntries(), ids = new Set(entries.map(e=>e.id)), repaired = false;
    track.tomb.forEach((at,id)=>{ if (ids.has(id)) { dirty(id); repaired=true; } });
    if (repaired) await saveQueue();
    return { entries, snap:snapshot() };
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
    putEntry: function (e, opts) { return local([e],null,opts); },
    putEntries: function (list, opts) { return local(list,null,opts); },
    deleteEntry: function (id, opts) { return local([],id,opts); },
    clearEntries: function () { return exclusive(async function () {
      await loadQueue();
      if (track) { (await Store.getEntries()).forEach(e=>deleted(e.id)); await saveQueue(); }
      await call('clear','entries'); if (track) changed();
      if (Store.onCards) Store.onCards();
    }); },

    getKV: function (k) { return call('get', 'kv', k); },
    setKV: function (k, v) { return call('put', 'kv', v, k).then(function () { if (Store.onKV) Store.onKV(k); }); },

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

    clearAll: function () { return exclusive(async function () {
      track = null; await call('clear','entries'); await call('clear','kv');
      if (Store.onWipe) Store.onWipe();
    }); },
    changes: {
      enable: function (allEntries, owner) {
        return exclusive(async function () {
          var q = await Store.getKV(queueKey);
          if (!q) {
            var old = await Store.getKV('syncDirty'), tomb = await Store.getKV('syncTomb');
            q = {ver:0, dirty:(old||[]).map(id=>[id,0]), tomb:(tomb||[]).map(t=>[t.id,t.at])};
          }
          var same = !q.owner || q.owner === owner;
          track = {owner, ver:q.ver, dirty:new Map(same?q.dirty:[]), tomb:new Map(same?q.tomb:[])};
          if (allEntries) (await Store.getEntries()).forEach(e=>dirty(e.id));
          await saveQueue();
        });
      },
      disable: function (erase) { return exclusive(async function () {
        await loadQueue();
        if (erase) await Store.setKV(queueKey,{active:false,ver:0,dirty:[],tomb:[]});
        else if (track) await saveQueue(false);
        track = null;
      }); },
      enabled: function () { return !!track; },
      snapshot,
      done: function (snap) { return exclusive(async function () {
        await loadQueue(); if (!track) return; ack(snap); await saveQueue();
      }); },
      read: function (owner) { return exclusive(()=>readState(owner)); },
      // Re-read under the same lock as local writes. Never apply a response over a pending edit.
      commit: function (owner, done, decide) { return exclusive(async function () {
        var current = await readState(owner);
        ack(done);
        var delta = decide(current.entries, snapshot());
        if (delta.write.length) await call('putMany','entries',delta.write);
        for (var id of delta.remove) await call('delete','entries',id);
        await saveQueue();
        return !!(delta.write.length || delta.remove.length);
      }); },
      onChange: null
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
