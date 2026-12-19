/*!
 * storage/memory.js - storage backend that keeps everything in memory.
 * Used when IndexedDB is unavailable, and by the Node tests.
 *
 * Backend interface (every method returns a Promise). Collections are 'entries', 'kv' and 'blobs':
 *   get(name, key)          value or undefined
 *   getAll(name)            array of values
 *   put(name, value, key)   'entries' is keyed by value.id and ignores `key`
 *   putMany(name, values)   all or nothing; for 'entries' only
 *   delete(name, key)
 *   clear(name)
 *   dump(name)              [[key, value], ...] (used to copy data from one backend to another)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MemoryBackend = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  return function createMemoryBackend() {
    var data = { entries: new Map(), kv: new Map(), blobs: new Map() };
    function keyOf(name, value, key) { return name === 'entries' ? value.id : key; }
    function done(v) { return Promise.resolve(v); }
    return {
      get: function (name, k) { return done(data[name].get(k)); },
      getAll: function (name) { return done(Array.from(data[name].values())); },
      put: function (name, value, key) { data[name].set(keyOf(name, value, key), value); return done(); },
      putMany: function (name, values) { values.forEach(function (v) { data[name].set(keyOf(name, v), v); }); return done(); },
      delete: function (name, k) { data[name].delete(k); return done(); },
      clear: function (name) { data[name].clear(); return done(); },
      dump: function (name) { return done(Array.from(data[name].entries())); }   // [[key, value], ...]
    };
  };
});
