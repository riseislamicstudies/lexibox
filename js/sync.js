/*!
 * sync.js - account and card sync with a LexiBox server (see server/).
 * Offline first: the app always works on its own copy; sync only exchanges changes.
 * Works in the browser and in Node (tests): pass in fetch, Store and Leitner.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CHUNK = 400;           // cards or deletions per request
  var KEY = 'sync';

  function create(deps) {
    var Store = deps.Store, L = deps.Leitner, doFetch = deps.fetch;
    var cfg = null;          // {server, token, email, cursor, lastSync}
    var running = null, again = false;
    var timer = null;
    var api = { status: 'off', error: '', onStatus: null, onApplied: null, onPlan: null };

    function setStatus(s, err) {
      api.status = s; api.error = err || '';
      if (api.onStatus) { try { api.onStatus(s, api.error); } catch (e) { /* ignore */ } }
    }
    function save() { return Store.setKV(KEY, cfg); }

    function cleanServer(s) {
      s = String(s || '').trim();
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
      return s.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/index\.php$/i, '');
    }

    function call(route, body, token, server) {
      var headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      return doFetch((server || cfg.server) + '/index.php?r=' + route, {
        method: 'POST', headers: headers, body: JSON.stringify(body || {})
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var err = new Error(data.error || ('Server answered ' + res.status));
            err.status = res.status;
            err.code = data.code || '';
            throw err;
          }
          return data;
        });
      }, function () {
        var err = new Error('Could not reach the server. Check the address and your connection.');
        err.network = true;
        throw err;
      });
    }

    api.load = function () {
      return Store.getKV(KEY).then(function (c) {
        cfg = c && c.token ? c : null;
        if (cfg) {
          return Store.changes.enable().then(function () { setStatus('idle'); });
        }
        setStatus('off');
      });
    };
    api.account = function () {
      return cfg ? { server: cfg.server, email: cfg.email, lastSync: cfg.lastSync || null, plan: cfg.plan || 'free', until: cfg.until || null, level: cfg.level || null } : null;
    };
    function expired(err) {
      return forget().then(function () { setStatus('off', 'Your sign-in expired. Please sign in again.'); throw err; });
    }
    // A request that works with or without an account (the store list).
    api.request = function (route, body, server) {
      var token = cfg ? cfg.token : null;
      return call(route, body, token, cfg ? cfg.server : cleanServer(server)).catch(function (err) {
        if (err.status === 401 && token) return expired(err);
        throw err;
      });
    };
    // One file of a store item, as a Blob. onProgress gets the number of bytes received so far.
    api.download = function (id, n, onProgress) {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      var url = cfg.server + '/index.php?r=download&id=' + encodeURIComponent(id) + '&n=' + encodeURIComponent(n);
      return doFetch(url, { headers: { Authorization: 'Bearer ' + cfg.token } }).then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            var err = new Error(data.error || ('Server answered ' + res.status));
            err.status = res.status;
            if (res.status === 401) return expired(err);
            throw err;
          });
        }
        if (!res.body || !res.body.getReader) return res.blob();
        var reader = res.body.getReader(), parts = [], got = 0;
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) return new Blob(parts);
            parts.push(r.value); got += r.value.length;
            if (onProgress) onProgress(got);
            return pump();
          });
        }
        return pump();
      });
    };
    api.setLevel = function (level) {
      if (!cfg) return Promise.resolve();
      cfg.level = level;
      return save().then(function () { return call('profile', { level: level }, cfg.token); });
    };

    // Ask the server which plan this account has now (it may have been bought on another device).
    api.refreshPlan = function () {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      return call('me', {}, cfg.token).then(function (r) {
        var changed = (cfg.plan || 'free') !== r.plan;
        cfg.plan = r.plan; cfg.until = r.until || null; cfg.level = r.level || cfg.level || null;
        return save().then(function () {
          if (changed && api.onPlan) api.onPlan(r.plan);
          if (r.plan !== 'free' && api.status === 'upgrade') return api.syncNow().then(function () { return r; });
          return r;
        });
      }, function (err) {
        if (err.status === 401) return forget().then(function () { setStatus('off', 'Your sign-in expired. Please sign in again.'); throw err; });
        throw err;
      });
    };
    api.plans = function () { return call('plans', {}, null, cfg ? cfg.server : (typeof window !== 'undefined' && window.LEXIBOX_SERVER) || ''); };
    // Starts a payment. Resolves with the address of the payment page.
    api.checkout = function (plan, period) {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      return call('checkout', { plan: plan, period: period }, cfg.token).then(function (r) { return r.url; });
    };
    api.cleanServer = cleanServer;

    function enter(mode, server, email, password, deviceName) {
      server = cleanServer(server);
      if (!server) return Promise.reject(new Error('Type the server address first.'));
      return call(mode, { email: email, password: password, deviceName: deviceName || '' }, null, server).then(function (r) {
        return Store.getEntries().then(function (all) {
          cfg = { server: server, token: r.token, email: r.email, cursor: 0, lastSync: null };
          return Store.changes.enable(all).then(save);
        });
      }).then(function () { return api.refreshPlan().catch(function () { /* shown by the sync below */ }); })
        .then(function () { return api.status === 'upgrade' ? null : api.syncNow(); });
    }
    api.register = function (s, e, p, d) { return enter('register', s, e, p, d); };
    api.login = function (s, e, p, d) { return enter('login', s, e, p, d); };

    function forget() {
      cfg = null; clearTimeout(timer);
      return Store.changes.disable().then(function () { return Store.setKV(KEY, null); }).then(function () { setStatus('off'); });
    }
    api.logout = function () {
      var c = cfg;
      if (!c) return Promise.resolve();
      return call('logout', {}, c.token, c.server).catch(function () { /* the token just stays unused */ }).then(forget);
    };
    api.deleteAccount = function (password) {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      return call('delete-account', { password: password }, cfg.token, cfg.server).then(forget);
    };

    // Apply what the server sent. Returns true if local cards changed.
    function apply(res) {
      return Store.getEntries().then(function (local) {
        var byId = {};
        local.forEach(function (e) { byId[e.id] = e; });
        var write = [], back = [], remove = [], changed = false;
        var nBoxes = deps.boxes ? deps.boxes() : 10;
        (res.entries || []).forEach(function (r) {
          r = L.normalizeEntry(r, nBoxes);       // never trust the shape of what comes over the network
          if (!r) return;
          var mine = byId[r.id];
          if (!mine) { write.push(r); return; }
          var m = L.mergeEntry(mine, r);
          var ms = JSON.stringify(m);
          if (ms === JSON.stringify(mine)) return;
          if (ms === JSON.stringify(r)) write.push(m); else back.push(m);   // back: has something the server lacks
        });
        (res.deleted || []).forEach(function (d) {
          var mine = byId[d.id];
          if (!mine) return;
          if ((mine.updated || '') <= d.at) remove.push(d.id);
          else back.push(mine);                       // edited after it was deleted elsewhere: keep, send again
        });
        var p = Promise.resolve();
        if (write.length) { changed = true; p = p.then(function () { return Store.putEntries(write, { fromSync: true }); }); }
        if (back.length) { changed = true; p = p.then(function () { return Store.putEntries(back); }); }
        remove.forEach(function (id) { changed = true; p = p.then(function () { return Store.deleteEntry(id, { fromSync: true }); }); });
        return p.then(function () { return changed; });
      });
    }

    function round() {
      return Store.getEntries().then(function (all) {
        var snap = Store.changes.snapshot();
        var byId = {};
        all.forEach(function (e) { byId[e.id] = e; });
        var ids = snap.ids.filter(function (x) { return byId[x.id]; });
        var skipIds = snap.ids.filter(function (x) { return !byId[x.id]; });     // no longer exists locally
        var send = { ids: ids.slice(0, CHUNK) };
        send.tombs = snap.tombs.slice(0, Math.max(0, CHUNK - send.ids.length));
        var body = {
          cursor: cfg.cursor || 0,
          entries: send.ids.map(function (x) { return byId[x.id]; }),
          deleted: send.tombs
        };
        return call('sync', body, cfg.token).then(function (res) {
          var done = { ids: send.ids.concat(skipIds), tombs: send.tombs };
          return Store.changes.done(done).then(function () { return apply(res); }).then(function (changed) {
            cfg.cursor = res.cursor;
            return save().then(function () {
              var left = snap.ids.length + snap.tombs.length - done.ids.length - done.tombs.length;
              return { changed: changed, more: !!res.more || left > 0 };
            });
          });
        });
      });
    }

    api.syncNow = function () {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      if (running) { again = true; return running; }
      setStatus('syncing');
      var anyChange = false;
      function loop(n) {
        return round().then(function (r) {
          anyChange = anyChange || r.changed;
          if ((r.more || again) && n < 200) { again = false; return loop(n + 1); }
        });
      }
      running = loop(0).then(function () {
        cfg.lastSync = new Date().toISOString();
        return save();
      }).then(function () {
        setStatus('idle');
        if (anyChange && api.onApplied) api.onApplied();
      }, function (err) {
        if (err.status === 402) {
          // The account is on the Free plan: stay signed in, nothing is lost, sync starts after upgrading.
          setStatus('upgrade');
          return null;
        }
        if (err.status === 401) {
          // The token was revoked (password changed elsewhere, account removed): ask to sign in again.
          return forget().then(function () { setStatus('off', 'Your sign-in expired. Please sign in again.'); throw err; });
        }
        setStatus('error', err.message);
        throw err;
      }).then(function (v) { running = null; return v; }, function (e) { running = null; throw e; });
      return running;
    };

    // Call after local changes: waits a few seconds so several changes go together.
    api.schedule = function (ms) {
      if (!cfg || api.status === 'upgrade') return;     // Free plan: nothing to send until upgrading
      clearTimeout(timer);
      timer = setTimeout(function () { api.syncNow().catch(function () { /* shown in the status */ }); }, ms == null ? 4000 : ms);
    };

    return api;
  }

  return { create: create };
});
