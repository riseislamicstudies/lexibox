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
    function save() { return Store.setKV(KEY, Object.assign({},cfg)); }

    function cleanServer(s) {
      s = String(s || '').trim();
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
      return s.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/index\.php$/i, '');
    }

    function call(route, body, token, server) {
      var headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      var controller = typeof AbortController!=='undefined' ? new AbortController() : null;
      var timeout = controller && setTimeout(()=>controller.abort(),60000);
      return doFetch((server || cfg.server) + '/index.php?r=' + route, {
        signal:controller ? controller.signal : undefined, method: 'POST', headers: headers, body: JSON.stringify(body || {})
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
      }).finally(()=>clearTimeout(timeout));
    }

    api.load = function () {
      return Store.getKV(KEY).then(function (c) {
        cfg = c && c.token ? c : null;
        if (cfg) {
          return Store.changes.enable(null,owner(cfg)).then(function () { setStatus('idle'); });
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
        if (err.status === 401 && token && cfg && token===cfg.token) return expired(err);
        throw err;
      });
    };
    // One file of a store item, as a Blob. onProgress gets the number of bytes received so far.
    api.download = function (id, n, onProgress) {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      var session = cfg;
      var url = cfg.server + '/index.php?r=download&id=' + encodeURIComponent(id) + '&n=' + encodeURIComponent(n);
      return doFetch(url, { headers: { Authorization: 'Bearer ' + cfg.token } }).then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            var err = new Error(data.error || ('Server answered ' + res.status));
            err.status = res.status;
            if (res.status === 401 && cfg===session) return expired(err);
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
      var session = cfg;
      return call('me', {}, cfg.token).then(function (r) {
        guard(session);
        var changed = (cfg.plan || 'free') !== r.plan;
        cfg.plan = r.plan; cfg.until = r.until || null; cfg.level = r.level || cfg.level || null;
        return save().then(function () {
          if (changed && api.onPlan) api.onPlan(r.plan);
          if (r.plan !== 'free' && api.status === 'upgrade') return api.syncNow().then(function () { return r; });
          return r;
        });
      }, function (err) {
        if (err.status === 401 && session===cfg) return forget().then(function () { setStatus('off', 'Your sign-in expired. Please sign in again.'); throw err; });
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
        if (!r.token || !r.email) throw new Error('Invalid login response.');
        return Store.getEntries().then(function (all) {
          cfg = { server: server, token: r.token, email: r.email, cursor: 0, lastSync: null };
          return Store.changes.enable(all,owner(cfg)).then(save);
        });
      }).then(function () { return api.refreshPlan().catch(function () { /* shown by the sync below */ }); })
        .then(function () { return api.status === 'upgrade' ? null : api.syncNow(); });
    }
    api.register = function (s, e, p, d) { return enter('register', s, e, p, d); };
    api.login = function (s, e, p, d) { return enter('login', s, e, p, d); };

    function forget(erase) {
      api.errors=[];
      cfg = null; clearTimeout(timer);
      return Store.changes.disable(erase===true).then(function () { return Store.setKV(KEY, null); }).then(function () { setStatus('off'); });
    }
    api.logout = function () {
      var c = cfg;
      if (!c) return Promise.resolve();
      return call('logout', {}, c.token, c.server).catch(function () { /* the token just stays unused */ }).then(forget);
    };
    api.deleteAccount = function (password) {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      return call('delete-account', { password: password }, cfg.token, cfg.server).then(()=>forget(true));
    };

    function owner(c) { return JSON.stringify([c.server,c.email]); }
    function guard(c) { if (cfg !== c) throw new Error('Account changed; sync stopped.'); }
    api.errors = [];
    function apply(res, local, pending) {
      var blocked = new Set(pending.ids.concat(pending.tombs).map(x=>x.id));
      var byId = new Map(local.map(e=>[e.id,e])), write = [], remove = [];
      var n = deps.boxes ? deps.boxes() : 10;
      for (var raw of res.entries) {
        var r = L.normalizeEntry(raw,n);
        if (!r || !Number.isFinite(Date.parse(raw.updated)) || (raw.history && r.history.length!==raw.history.length)) throw new Error('Invalid server card. Sync paused without advancing.');
        if (blocked.has(r.id)) continue;
        var mine = byId.get(r.id);
        var m = mine ? L.mergeEntry(r,mine) : r;
        if (JSON.stringify(m)!==JSON.stringify(mine)) write.push(m);
      }
      for (var d of res.deleted) {
        if (!d || !d.id || !Number.isFinite(Date.parse(d.at))) throw new Error('Invalid server deletion.');
        var old = byId.get(d.id);
        if (!blocked.has(d.id) && old && old.updated<=d.at) remove.push(d.id);
      }
      return {write,remove};
    }

    async function run(c) {
      var rejected = new Map(), limit = CHUNK, changed = false;
      function reject(x,error) { rejected.set(x.id, {id:x.id,error,kind:x.at?'Delete':'Card'}); }
      try {
        for (var page=0; ;page++) {
          guard(c);
          if (page>=1000) throw new Error('More changes remain. Sync again to continue.');
          again = false;
          var {entries,snap} = await Store.changes.read(owner(c));
          var local = new Map(entries.map(e=>[e.id,e]));
          var body = {protocol:2, cursor:c.cursor||0, entries:[], deleted:[]};
          var send = {entries:[],deleted:[]}, size=0, more=false;
          for (var x of snap.ids.concat(snap.tombs)) {
            if (rejected.has(x.id)) continue;
            var kind = x.at ? 'deleted' : 'entries', data = x.at ? x : local.get(x.id);
            if (!data) { reject(x,'Missing local record; restore it from backup.'); continue; }
            var length = JSON.stringify(data).length;
            if (length>200000) { reject(x,'Card exceeds 200 KB.'); continue; }
            if (size+length>1500000 || send.entries.length+send.deleted.length>=limit) { more=true; break; }
            size+=length; send[kind].push(x); body[kind].push(data);
          }
          guard(c);
          var res;
          try { res = await call('sync',body,c.token,c.server); }
          catch (e) {
            var batch = send.entries.concat(send.deleted);
            if (e.status!==413 || !batch.length) throw e;
            if (batch.length===1) reject(batch[0],e.message); else limit=Math.floor(batch.length/2);
            continue;
          }
          guard(c);
          if (!res || !res.ack || !Array.isArray(res.errors) || !Number.isSafeInteger(res.cursor) || res.cursor<body.cursor ||
              !Array.isArray(res.entries) || !Array.isArray(res.deleted) || typeof res.more!=='boolean' || (res.more && res.cursor===body.cursor)) {
            throw new Error('Invalid sync response. Check the server version. Local changes retained.');
          }
          var done = {ids:[],tombs:[]};
          for (var k of ['entries','deleted']) {
            if (!Array.isArray(res.ack[k])) throw new Error('Missing server acknowledgments.');
            var ok = new Set(res.ack[k]);
            send[k].forEach(function (x,i) {
              var err = res.errors.find(y=>y.kind===k && y.index===i);
              if (!err && ok.has(x.id)) done[k==='entries'?'ids':'tombs'].push(x);
              else reject(x,err && err.error || 'Not acknowledged by server.');
            });
          }
          var applied = await Store.changes.commit(owner(c),done,function (all,pending) {
            guard(c); return apply(res,all,pending);
          });
          changed = changed || applied;
          guard(c);
          c.cursor = res.cursor;
          await save();
          if (more || res.more || again) continue;
          if (api.extra) await api.extra(c.email);
          if (!again) break;
        }
        guard(c);
        if (rejected.size) throw new Error(rejected.size+' unsynced item(s). See Account for details.');
        c.lastSync = new Date().toISOString();
        await save();
      } finally {
        if (cfg===c) {
          api.errors = Array.from(rejected.values());
          if (changed && api.onApplied) await api.onApplied();
        }
      }
    }

    api.syncNow = function () {
      if (!cfg) return Promise.reject(new Error('You are not signed in.'));
      if (running) { again = true; return running; }
      clearTimeout(timer);
      var c = cfg;
      running = Promise.resolve().then(async function () {
        do { await run(c); } while (again && cfg===c);
        if (cfg===c) setStatus('idle');
      }).catch(function (err) {
        if (cfg!==c) throw err;
        if (err.status===402) { setStatus('upgrade'); return; }
        if (err.status===401) return expired(err);
        setStatus('error',err.message); throw err;
      }).finally(function () { running=null; });
      setStatus('syncing');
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
