/*!
 * app.js - user interface: lookup, selection, notebook, review, settings.
 * Depends on: config.js, leitner.js, mdict.js, store.js, render.js (all loaded before this file).
 */
(function () {
  'use strict';

  var L = window.Leitner, MD = window.MDict, Store = window.Store, Render = window.Render;
  var CONFIG = window.APP_CONFIG || {};
  var APP_VERSION = '2.0.0-rc1';

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var state = {
    dicts: [], dictId: null, books: [], bookId: null,
    tab: 'lookup',
    dict: null, dictRec: null,
    settings: L.normalizeSettings({}),
    entries: [],
    lastBackup: null,
    current: null,        // { key, indexes } of the entry on screen
    chunkEls: [],         // chunk elements of the entry on screen
    pick: null,           // { mode: 'chunks', start, end } | { mode: 'text', text }
    cardCtx: null,        // { entry } while the card dialog is open
    session: null,        // review session
    context: '',          // sentence around the word tapped in the reader; prefilled as the context of new cards
    doc: null,            // the document open in the reader
    media: [],            // stored .mdd records for the current dictionary
    mediaReady: false,    // media were set up during this start already
    dictStyle: true       // use the dictionary's own styling, images and sounds
  };

  /* ================================================================ small UI helpers */

  // Replays a CSS animation that is driven by a class.
  function restart(node, cls) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); }
  function reducedMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var toastTimer = null;
  function toast(msg, ms, isError) {
    var t = $('toast');
    t.textContent = msg;
    t.style.background = isError ? '#8c1d18' : '';
    t.style.color = isError ? '#fff' : '';
    t.classList.remove('leaving');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.add('leaving');
      toastTimer = setTimeout(function () { t.hidden = true; t.classList.remove('leaving'); }, 190);
    }, ms || 2600);
  }

  function showProgress(title, text, frac) {
    var d = $('progress-dialog');
    $('pg-title').textContent = title;
    $('pg-text').textContent = text || '';
    var bar = $('pg-bar');
    if (frac == null) bar.removeAttribute('value'); else bar.value = Math.round(frac * 100);
    if (!d.open) d.showModal();
  }
  function hideProgress() { var d = $('progress-dialog'); if (d.open) d.close(); }

  function daysUntil(due, today) {
    var a = due.split('-').map(Number), b = today.split('-').map(Number);
    return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 864e5);
  }
  function friendlyDue(due, today) {
    var n = daysUntil(due, today);
    if (n <= 0) return n === 0 ? 'due today' : 'overdue';
    return n === 1 ? 'tomorrow' : 'in ' + n + ' days';
  }
  function byId(id) {
    for (var i = 0; i < state.entries.length; i++) if (state.entries[i].id === id) return state.entries[i];
    return null;
  }
  function replaceEntry(e) {
    for (var i = 0; i < state.entries.length; i++) if (state.entries[i].id === e.id) { state.entries[i] = e; return; }
    state.entries.push(e);
  }

  /* ================================================================ tabs */

  function showTab(name) {
    state.tab = name;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (s) { s.classList.toggle('active', s.id === 'tab-' + name); });
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    syncReading();
    renderBar();
    if (name === 'lookup') Reader.relayout();
    if (name === 'notebook') renderNotebook();
    if (name === 'review') renderReview();
    if (name === 'settings') renderSettings();
    $('main').scrollTop = 0;
  }

  function renderBadges() {
    var st = L.stats(state.entries, L.todayStr(), state.settings.intervals.length);
    var b = $('badge-due');
    var txt = st.due > 99 ? '99+' : String(st.due);
    var changed = b.textContent !== txt;
    b.hidden = st.due === 0;
    b.textContent = txt;
    if (changed && st.due) restart(b, 'pop');
  }

  /* ================================================================ dictionary loading */

  function dictName() {
    if (!state.dict) return '';
    return state.dict.meta.title || (state.dictRec && state.dictRec.name) || '';
  }

  function useDictionary(dict, rec) {
    state.dict = dict;
    state.dictRec = rec;
    $('dict-title').textContent = dictName();
    var le = libEntry(state.dictId);
    if (le && le.title !== dictName()) { le.title = dictName(); saveLib(); }
    renderDictLists();
    $('q').disabled = false;
    $('empty-state').hidden = true;
    $('lookup-hint').hidden = false;
    $('lookup-hint').textContent = 'Type a word above. Tap a paragraph of a definition to pick it, or long-press to select your own text, then add it to your notebook.';
    $('entry-wrap').hidden = true;
    state.current = null;
    clearPick();
  }

  function setNoDict(msg) {
    state.dict = null;
    state.dictRec = null;
    $('dict-title').textContent = '';
    $('q').disabled = true;
    $('entry-wrap').hidden = true;
    $('lookup-hint').hidden = true;
    $('empty-msg').textContent = msg || 'No dictionary is loaded yet.';
    $('empty-state').hidden = false;
  }

  function progressCb(title) {
    return function (frac, label) { showProgress(title, (label || '') + ' - this happens only once.', frac); };
  }

  /* ---- the library of dictionaries ---- */

  function newId() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID().slice(0, 8); } catch (e) { /* fall through */ }
    return Math.random().toString(36).slice(2, 10);
  }
  function libEntry(id) { for (var i = 0; i < state.dicts.length; i++) if (state.dicts[i].id === id) return state.dicts[i]; return null; }
  function saveLib() {
    return Promise.all([Store.setKV('dicts', state.dicts), Store.setKV('dictActive', state.dictId)]).catch(function () { /* not fatal */ });
  }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(n > 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }

  // Parses a blob, stores the file and its index on the device, adds it to the library and starts using it.
  // Returns {existing: true} when the same file was already in the library (it is just switched to).
  async function installDictionary(blob, info) {
    var sig = [info.source, info.bundledVersion || '', info.name, blob.size, info.lastModified || 0].join('|');
    var have = state.dicts.filter(function (d) { return d.sig === sig; })[0];
    if (have && !info.force) { await activateDictionary(have.id); return { existing: true }; }
    showProgress('Preparing dictionary', 'Starting...', 0);
    try {
      var dict = await MD.open(blob, { onProgress: progressCb('Preparing dictionary') });
      if (dict.meta.isMdd) throw new Error('That is a resource (.mdd) file. Choose it together with the .mdx file, or use "Add media files".');
      var id = info.id || (have && have.id) || newId();
      var rec = { name: info.name, size: blob.size, source: info.source, bundledVersion: info.bundledVersion || null, sig: sig, blob: blob };
      try {
        await Store.putDictRecord(rec, id);
        await Store.putDictIndex({ sig: rec.sig, data: dict.exportIndex() }, id);
      } catch (e) {
        toast('The dictionary works now but could not be saved on this device (storage full?).', 6000, true);
      }
      var entry = { id: id, name: info.name, title: dict.meta.title || '', size: blob.size, source: info.source, sig: sig, added: new Date().toISOString() };
      var at = state.dicts.map(function (d) { return d.id; }).indexOf(id);
      if (at >= 0) state.dicts[at] = entry; else state.dicts.push(entry);
      state.dictId = id;
      await saveLib();
      useDictionary(dict, rec);
      return { existing: false };
    } finally { hideProgress(); }
  }

  async function openStoredDictionary(rec) {
    var dict = null;
    try {
      var idx = await Store.getDictIndex(state.dictId);
      if (idx && idx.sig === rec.sig) dict = MD.fromIndex(rec.blob, idx.data);
    } catch (e) { dict = null; }
    if (!dict) {
      showProgress('Preparing dictionary', 'Starting...', 0);
      try {
        dict = await MD.open(rec.blob, { onProgress: progressCb('Preparing dictionary') });
        try { await Store.putDictIndex({ sig: rec.sig, data: dict.exportIndex() }, state.dictId); } catch (e) { /* not fatal */ }
      } finally { hideProgress(); }
    }
    useDictionary(dict, rec);
  }

  // Switch to another dictionary of the library.
  async function activateDictionary(id) {
    if (id === state.dictId && state.dict) return;
    var rec = null;
    try { rec = await Store.getDictRecord(id); } catch (e) { rec = null; }
    if (!rec) {
      state.dicts = state.dicts.filter(function (d) { return d.id !== id; });
      await saveLib(); renderDictLists();
      toast('That dictionary file is no longer on this device. It was removed from the list.', 5000, true);
      return;
    }
    state.dictId = id;
    try {
      await openStoredDictionary(rec);
      await loadStoredMedia();
    } catch (e) { toast('Could not open this dictionary: ' + (e && e.message ? e.message : e), 6000, true); return; }
    await saveLib();
    renderSettings();
    refreshEntry();
  }

  async function removeDictionary(id) {
    var e = libEntry(id);
    if (!e || !window.confirm(I18N.t('Remove “' + (e.title || e.name) + '” from this device? Your notebook is not affected.'))) return;
    try { await Store.deleteDictionary(id); } catch (err) { /* not fatal */ }
    state.dicts = state.dicts.filter(function (d) { return d.id !== id; });
    if (id === state.dictId) {
      state.dictId = null;
      if (state.dicts.length) { await saveLib(); await activateDictionary(state.dicts[0].id); }
      else { await saveLib(); await setMedia([], []); setNoDict('Choose a dictionary file to get started.'); }
    } else await saveLib();
    renderDictLists();
    renderSettings();
  }

  // The list is drawn in two places: the quick picker and Settings.
  function renderDictLists() {
    ['dict-pick-list', 'dict-list'].forEach(function (lid) {
      var ul = $(lid);
      if (!ul) return;
      ul.textContent = '';
      state.dicts.forEach(function (d) {
        var on = d.id === state.dictId;
        var li = el('li', 'lib-row' + (on ? ' on' : ''));
        var b = el('button', 'lib-main');
        b.type = 'button';
        b.appendChild(el('span', 'lib-dot', on ? '✓' : ''));
        var t = el('span', 'lib-text');
        t.appendChild(el('span', 'lib-name', d.title || d.name));
        t.appendChild(el('span', 'lib-sub', d.name + ' · ' + fmtSize(d.size)));
        b.appendChild(t);
        b.addEventListener('click', function () {
          if ($('dict-dialog').open) $('dict-dialog').close();
          activateDictionary(d.id);
        });
        li.appendChild(b);
        if (lid === 'dict-list') {
          var x = el('button', 'lib-x', '×');
          x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + (d.title || d.name));
          x.addEventListener('click', function () { removeDictionary(d.id); });
          li.appendChild(x);
        }
        ul.appendChild(li);
      });
    });
    var t = $('dict-title');
    t.disabled = state.dicts.length === 0;
  }

  async function fetchBundled() {
    var res = await fetch(CONFIG.BUNDLED_DICT, { cache: 'no-cache' });
    if (!res.ok) throw new Error('The bundled dictionary was not found (' + res.status + ').');
    return res.blob();
  }

  /* ---- resource files (.mdd): styles, images, audio ---- */

  function mediaRec(blob, info) {
    return {
      name: info.name, size: blob.size, source: info.source || 'custom', bundledVersion: info.bundledVersion || null,
      sig: [info.source || 'custom', info.bundledVersion || '', info.name, blob.size, info.lastModified || 0].join('|'), blob: blob
    };
  }

  // Parses (or reloads the saved index of) every record and returns the .mdd dictionaries.
  async function openMediaRecs(recs) {
    var saved = {};
    try { saved = (await Store.getMediaIndex(state.dictId)) || {}; } catch (e) { saved = {}; }
    var fresh = {}, dicts = [], dirty = false;
    for (var i = 0; i < recs.length; i++) {
      var rec = recs[i], d = null;
      if (saved[rec.sig]) { try { d = MD.fromIndex(rec.blob, saved[rec.sig]); } catch (e) { d = null; } }
      if (!d) {
        showProgress('Preparing media', rec.name, 0);
        try { d = await MD.open(rec.blob, { onProgress: progressCb('Preparing media') }); } finally { hideProgress(); }
        dirty = true;
      }
      if (!d.meta.isMdd) throw new Error(rec.name + ' is not an .mdd resource file.');
      fresh[rec.sig] = d.exportIndex();
      dicts.push(d);
    }
    if (dirty || Object.keys(saved).length !== recs.length) { try { await Store.putMediaIndex(fresh, state.dictId); } catch (e) { /* not fatal */ } }
    return dicts;
  }

  async function setMedia(recs, dicts) {
    state.media = recs;
    state.mediaReady = true;
    Media.set(dicts);
    renderSettings();
  }

  async function loadStoredMedia() {
    var recs = [];
    try { recs = (await Store.getMedia(state.dictId)) || []; } catch (e) { recs = []; }
    if (!recs.length) { await setMedia([], []); return; }
    try { await setMedia(recs, await openMediaRecs(recs)); }
    catch (e) { toast('Media files could not be opened: ' + (e && e.message ? e.message : e), 6000, true); await setMedia([], []); }
  }

  // files: [{ blob, name, lastModified, source, bundledVersion }]. replace=true drops the media of the old dictionary.
  async function installMedia(files, replace) {
    var recs = files.map(function (f) { return mediaRec(f.blob, f); });
    var keep = replace ? [] : state.media.filter(function (r) { return !recs.some(function (n) { return n.name === r.name; }); });
    var all = keep.concat(recs);
    var dicts = await openMediaRecs(all);            // also checks that they are .mdd files
    try { await Store.putMedia(all, state.dictId); } catch (e) { toast('The media files work now but could not be saved on this device.', 6000, true); }
    await setMedia(all, dicts);
  }

  async function clearMedia() {
    try { await Store.putMedia([], state.dictId); await Store.putMediaIndex({}, state.dictId); } catch (e) { /* not fatal */ }
    await setMedia([], []);
  }

  async function installBundled() {
    var blob = await fetchBundled();
    await installDictionary(blob, {
      name: CONFIG.BUNDLED_DICT.split('/').pop(), source: 'bundled', bundledVersion: CONFIG.BUNDLED_DICT_VERSION, id: 'main', force: true
    });
    var list = CONFIG.BUNDLED_MEDIA || [], files = [];
    try {
      for (var i = 0; i < list.length; i++) {
        var res = await fetch(list[i], { cache: 'no-cache' });
        if (!res.ok) throw new Error('The bundled media file ' + list[i] + ' was not found (' + res.status + ').');
        files.push({ blob: await res.blob(), name: list[i].split('/').pop(), source: 'bundled', bundledVersion: CONFIG.BUNDLED_DICT_VERSION });
      }
      if (files.length) await installMedia(files, true); else await clearMedia();
    } catch (e) { toast('Dictionary ready, but its media could not be loaded: ' + (e && e.message ? e.message : e), 6000, true); await clearMedia(); }
  }

  async function loadDictionary() {
    var lib = null, rec = null;
    try { lib = await Store.getKV('dicts'); } catch (e) { lib = null; }
    if (!Array.isArray(lib)) {                       // first start with the library: adopt the single dictionary of older versions
      lib = [];
      try {
        var old = await Store.getDictRecord('main');
        if (old) lib.push({ id: 'main', name: old.name, title: '', size: old.size, source: old.source, sig: old.sig, added: new Date().toISOString() });
      } catch (e) { /* none */ }
    }
    state.dicts = lib;
    var active = null;
    try { active = await Store.getKV('dictActive'); } catch (e) { active = null; }
    if (!libEntry(active)) active = lib.length ? lib[0].id : null;
    state.dictId = active;
    if (active) { try { rec = await Store.getDictRecord(active); } catch (e) { rec = null; } }
    var stale = rec && rec.source === 'bundled' && CONFIG.BUNDLED_DICT && rec.bundledVersion !== CONFIG.BUNDLED_DICT_VERSION;
    try {
      if ((!lib.length || stale) && CONFIG.BUNDLED_DICT) {
        showProgress('Downloading dictionary', 'Only needed the first time.', null);
        try { await installBundled(); return; }
        catch (e) {
          hideProgress();
          if (!rec) throw e;          // offline with an older copy: keep using it
        }
      }
      if (rec) { await openStoredDictionary(rec); await loadStoredMedia(); renderDictLists(); return; }
      renderDictLists();
      setNoDict(CONFIG.BUNDLED_DICT ? '' : 'Choose a dictionary file to get started.');
    } catch (e) {
      hideProgress();
      setNoDict((e && e.message ? e.message : 'The dictionary could not be loaded.') + ' You can choose a dictionary file from your phone instead.');
    }
  }

  async function chooseDictionaryFile(input) {
    var files = Array.prototype.slice.call(input.files || []);
    input.value = '';
    if (!files.length) return;
    var mdds = files.filter(function (f) { return /\.mdd$/i.test(f.name); });
    var mdx = files.filter(function (f) { return !/\.mdd$/i.test(f.name); });
    if (mdx.length > 1) { toast('Choose one .mdx file at a time (you can select several .mdd files with it).', 6000, true); return; }
    function asMedia(list) { return list.map(function (f) { return { blob: f, name: f.name, lastModified: f.lastModified }; }); }
    if (mdx.length) {
      var res = null;
      try {
        res = await installDictionary(mdx[0], { name: mdx[0].name, source: 'custom', lastModified: mdx[0].lastModified });
      } catch (e) {
        toast('Could not open this file: ' + (e && e.message ? e.message : e), 7000, true);
        return;
      }
      try {
        if (mdds.length) await installMedia(asMedia(mdds), true); else if (!res || !res.existing) await clearMedia();
      } catch (e) { toast('The dictionary is ready, but a media file could not be used: ' + (e && e.message ? e.message : e), 7000, true); await clearMedia(); }
      toast('Dictionary ready: ' + dictName() + (state.media.length ? ' with ' + state.media.length + ' media file' + (state.media.length > 1 ? 's' : '') : ''));
      showTab('lookup');
    } else await addMediaFiles(mdds);
  }

  async function addMediaFiles(list) {
    if (!list.length) return;
    var bad = list.filter(function (f) { return !/\.mdd$/i.test(f.name); });
    if (bad.length) { toast('Media files end in .mdd. Skipped: ' + bad[0].name, 5000, true); list = list.filter(function (f) { return /\.mdd$/i.test(f.name); }); if (!list.length) return; }
    try {
      await installMedia(list.map(function (f) { return { blob: f, name: f.name, lastModified: f.lastModified }; }), false);
      toast('Media ready: ' + state.media.length + ' file' + (state.media.length > 1 ? 's' : ''));
      refreshEntry();
    } catch (e) { toast('Could not use this file: ' + (e && e.message ? e.message : e), 7000, true); }
  }

  // Draw the current entry again (after media or the styling setting changed).
  function refreshEntry() {
    if (state.current) showEntries(state.current.indexes, $('entry-note').textContent);
  }

  /* ================================================================ lookup */

  var suggestTimer = null;
  function updateSuggestions() {
    var ul = $('suggest'), q = $('q').value;
    ul.textContent = '';
    if (!state.dict || !q.trim()) { ul.hidden = true; return; }
    var list = state.dict.suggest(q, 12);
    list.forEach(function (s) {
      var li = el('li', null, s.key);
      li.addEventListener('click', function () { $('q').value = s.key; Reader.closeDrawer(); lookupWord(s.key, ''); });
      ul.appendChild(li);
    });
    ul.hidden = list.length === 0;
  }

  // ctx: the sentence the word came from (undefined keeps the current one, '' clears it)
  async function lookupWord(raw, ctx) {
    if (ctx !== undefined) state.context = ctx;
    await findWord(raw);
    if (document.body.classList.contains('reading')) Reader.showSheet();
  }

  async function findWord(raw) {
    if (!state.dict) return;
    var w = String(raw || '').replace(/[‘’]/g, "'").trim();
    if (!w) return;
    $('suggest').hidden = true;
    var idxs = state.dict.lookup(w), note = '';
    if (!idxs.length) {
      var vs = MD.variants(w);
      for (var i = 0; i < vs.length && !idxs.length; i++) {
        idxs = state.dict.lookup(vs[i]);
        if (idxs.length) note = 'Showing “' + vs[i] + '” for “' + w + '”.';
      }
    }
    if (!idxs.length) {
      var sug = state.dict.suggest(w, 1);
      if (sug.length) { idxs = state.dict.lookup(sug[0].key); note = 'No exact match for “' + w + '”. Showing the closest entry.'; }
    }
    if (!idxs.length) {
      $('entry-wrap').hidden = true;
      $('lookup-hint').hidden = false;
      $('lookup-hint').textContent = 'No entry found for “' + w + '”.';
      state.current = null;
      clearPick();
      return;
    }
    await showEntries(idxs, note);
  }

  async function showEntries(idxs, note) {
    var htmls = [];
    try {
      for (var i = 0; i < idxs.length; i++) htmls.push(await state.dict.entryHtml(idxs[i]));
    } catch (e) {
      toast('Could not read this entry: ' + (e && e.message ? e.message : e), 6000, true);
      return;
    }
    var styled = state.dictStyle;
    var built = Render.build(htmls, { styled: styled, has: Media.has });
    if (styled) { try { await Media.applyStyles(built.styles); } catch (e) { /* plain entry */ } }
    var view = $('entry-view');
    view.textContent = '';
    view.appendChild(built.node);
    if (styled) Media.resolveImages(built.node);
    state.current = { key: state.dict.keys[idxs[0]], indexes: idxs };
    state.chunkEls = Array.prototype.slice.call(view.querySelectorAll('.chunk'));
    clearPick();
    $('entry-word').textContent = state.current.key;
    var n = $('entry-note');
    n.hidden = !note;
    n.textContent = note || '';
    $('raw-source').textContent = htmls.join('\n\n---- next entry ----\n\n');
    $('raw-wrap').open = false;
    $('entry-wrap').hidden = false;
    restart($('entry-wrap'), 'enter');
    $('lookup-hint').hidden = true;
    $('main').scrollTop = 0;
    var sb = document.querySelector('.sheet-body');
    if (sb) sb.scrollTop = 0;
  }

  /* ================================================================ selection (paragraphs or free text) */

  function highlight() {
    var p = state.pick;
    state.chunkEls.forEach(function (c, i) {
      c.classList.toggle('picked', !!p && p.mode === 'chunks' && i >= p.start && i <= p.end);
    });
  }

  function renderBar() {
    var bar = $('actionbar'), p = state.pick;
    if (!p || state.tab !== 'lookup') { bar.hidden = true; document.body.classList.remove('has-bar'); return; }
    bar.hidden = false;
    document.body.classList.add('has-bar');
    var prev = $('ab-prev'), next = $('ab-next');
    if (p.mode === 'chunks') {
      var n = p.end - p.start + 1;
      $('ab-text').textContent = n === 1 ? 'Paragraph selected' : n + ' paragraphs selected';
      prev.hidden = next.hidden = false;
      prev.disabled = p.end <= p.start;
      next.disabled = p.end >= state.chunkEls.length - 1;
    } else {
      $('ab-text').textContent = 'Selected text (' + p.text.length + ' characters)';
      prev.hidden = next.hidden = true;
    }
  }

  function setPick(p) { state.pick = p; highlight(); renderBar(); }
  function pickChunk(i) { setPick({ mode: 'chunks', start: i, end: i }); }

  function extendPick(delta) {
    var p = state.pick;
    if (!p || p.mode !== 'chunks') return;
    var end = p.end + delta;
    if (end < p.start || end > state.chunkEls.length - 1) return;
    p.end = end;
    setPick(p);
    var target = state.chunkEls[delta > 0 ? end : p.start];
    if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
  }

  function clearPick() {
    state.pick = null;
    highlight();
    renderBar();
    var s = window.getSelection && window.getSelection();
    if (s && s.rangeCount) s.removeAllRanges();
  }

  function pickedText() {
    var p = state.pick;
    if (!p) return '';
    if (p.mode === 'text') return p.text;
    return state.chunkEls.slice(p.start, p.end + 1).map(Render.textOf).join('\n');
  }

  var selTimer = null;
  function onSelectionChange() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;       // collapsed: keep the last pick so the Add button still works
    var view = $('entry-view');
    if (!view.contains(sel.anchorNode) || !view.contains(sel.focusNode)) return;
    var text = sel.toString().replace(/[ \t\r\f\v ]+/g, ' ').replace(/ *\n */g, '\n').trim();
    if (text) setPick({ mode: 'text', text: text });
  }

  /* ================================================================ add / edit card dialog */

  function cardMeta(e) {
    var today = L.todayStr();
    var parts = [];
    parts.push(e.learned ? 'Learned' : 'Box ' + e.box + ' · ' + (e.due ? friendlyDue(e.due, today) : ''));
    parts.push('reviewed ' + (e.reps || 0) + ' time' + (e.reps === 1 ? '' : 's'));
    if (e.lapses) parts.push(e.lapses + ' lapse' + (e.lapses === 1 ? '' : 's'));
    parts.push('added ' + String(e.created).slice(0, 10));
    return parts.join(' · ');
  }

  function updateDup() {
    var w = $('cd-word').value.trim().toLowerCase();
    var self = state.cardCtx && state.cardCtx.entry;
    var hit = null;
    if (w) state.entries.forEach(function (e) { if (e.word.toLowerCase() === w && (!self || e.id !== self.id)) hit = e; });
    var d = $('cd-dup');
    d.hidden = !hit;
    if (hit) d.textContent = 'This word is already in your notebook (' + (hit.learned ? 'learned' : 'box ' + hit.box) + '). You can still add another card, for example for a different meaning.';
  }

  function openCardDialog(opts) {
    var ent = opts.entry || null;
    state.cardCtx = { entry: ent };
    window.Studio?.prepare(ent,opts);
    $('cd-title').textContent = ent ? 'Edit card' : 'Add to notebook';
    $('cd-word').value = ent ? ent.word : (opts.word || '');
    $('cd-def').value = ent ? ent.definition : (opts.definition || '');
    $('cd-ctx').value = ent ? ent.context : state.context;
    $('cd-delete').hidden = $('cd-reset').hidden = !ent;
    var meta = $('cd-meta');
    meta.hidden = !ent;
    if (ent) meta.textContent = cardMeta(ent);
    $('cd-error').hidden = true;
    updateDup();
    $('card-dialog').showModal();
    if (!ent) ($('cd-def').value ? $('cd-ctx') : $('cd-def')).focus();
  }

  function cardError(msg) { var e = $('cd-error'); e.textContent = msg; e.hidden = false; }

  /* ---- desktop: the main window and the quick lookup bar ---- */

  var tauriLabel = '';
  try { tauriLabel = window.__TAURI_INTERNALS__.metadata.currentWindow.label || ''; } catch (e) { tauriLabel = ''; }
  var BAR = tauriLabel === 'bar' || /[?&]bar=1\b/.test(location.search);
  var channel = null;
  try { channel = 'BroadcastChannel' in window ? new BroadcastChannel('lexibox') : null; } catch (e) { channel = null; }
  function invokeNative(cmd, args) {
    try { return (window.__lexiboxInvoke || window.__TAURI__.core.invoke)(cmd, args || {}); } catch (e) { return Promise.reject(e); }
  }
  function isDesktopApp() { return !!(window.__TAURI__ && window.__TAURI__.core) && !window.LexiBoxNative; }

  // The bar does not write the notebook itself (two windows would fight over the sync state): the main window does.
  async function putCard(entry) {
    if (BAR) {
      if (!channel) throw new Error('The main LexiBox window is not reachable.');
      channel.postMessage({ type: 'put-card', entry: entry });
      return;
    }
    await Store.putEntry(entry);
  }

  async function onChannelMessage(ev) {
    var m = ev.data || {};
    if (m.type !== 'put-card' || BAR || !m.entry || !m.entry.id) return;
    try {
      await Store.putEntry(m.entry);
      var at = -1;
      state.entries.forEach(function (e, i) { if (e.id === m.entry.id) at = i; });
      if (at >= 0) state.entries[at] = m.entry; else state.entries.push(m.entry);
      renderBadges();
      if (state.tab === 'notebook') renderNotebook();
      toast('“' + m.entry.word + '” was added from the quick bar.');
    } catch (e) { toast('Could not save the card from the quick bar: ' + e.message, 5000, true); }
  }

  var lastClip = '', barReady = false;
  // Each time the bar comes to the front: pick up the dictionary chosen in the main window and look up the clipboard.
  async function barRefresh() {
    try {
      var active = await Store.getKV('dictActive');
      var lib = await Store.getKV('dicts');
      if (Array.isArray(lib)) state.dicts = lib;
      if (active && active !== state.dictId && libEntry(active)) await activateDictionary(active);
      state.entries = await Store.getEntries();
      renderBadges();
    } catch (e) { /* keep what is shown */ }
    var text = '';
    try { text = String(await invokeNative('clipboard_text')).trim(); } catch (e) { text = ''; }
    var flat = text.replace(/\s+/g, ' ');
    if (flat && flat !== lastClip && flat.length <= 60 && flat.split(' ').length <= 3 && state.dict) {
      lastClip = flat;
      $('q').value = flat;
      lookupWord(flat, '');
      $('q').focus();
      $('q').select();
    } else {
      $('q').focus();
      $('q').select();
    }
  }

  function initBar() {
    document.body.classList.add('bar-mode');
    document.documentElement.classList.add('bar-mode');
    var pinned = true;
    // Typing replaces the old result with suggestions; an empty box collapses the window to just the search pill.
    $('q').addEventListener('input', function () {
      $('entry-wrap').hidden = true;
      $('lookup-hint').hidden = true;
    });
    // The window is only as tall as its content (the native side resizes it).
    var fitting = 0, lastH = 0;
    function fit() {
      fitting = 0;
      var h = Math.ceil(document.body.getBoundingClientRect().height);
      if (h === lastH) return;
      lastH = h;
      invokeNative('bar_resize', { height: h }).catch(function () { /* browser */ });
    }
    if ('ResizeObserver' in window) new ResizeObserver(function () { if (!fitting) fitting = requestAnimationFrame(fit); }).observe(document.body);
    $('bar-pin').addEventListener('click', function () {
      pinned = !pinned;
      this.classList.toggle('on', pinned);
      this.setAttribute('aria-pressed', pinned);
      invokeNative('bar_pin', { pinned: pinned }).catch(function () { /* browser */ });
    });
    $('bar-main').addEventListener('click', function () { invokeNative('show_main').catch(function () { /* browser */ }); });
    $('bar-hide').addEventListener('click', function () { invokeNative('bar_hide').catch(function () { /* browser */ }); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      invokeNative('bar_hide').catch(function () { /* browser */ });
    });
    var busy = false;
    window.addEventListener('focus', function () {
      if (busy || !barReady) return;
      busy = true;
      barRefresh().then(function () { busy = false; }, function () { busy = false; });
    });
  }

  /* ---- keyboard shortcuts ---- */

  function typing(e) {
    var t = e.target && e.target.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || (e.target && e.target.isContentEditable);
  }
  function focusSearch() {
    if (document.querySelector('dialog[open]')) return;
    if (state.doc) Reader.openDrawer(); else showTab('lookup');
    $('q').focus();
    $('q').select();
  }
  function initShortcuts() {
    document.addEventListener('keydown', function (e) {
      var k = e.key;
      var mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && (k === 'k' || k === 'K')) { e.preventDefault(); focusSearch(); return; }
      if (mod && !e.altKey && k === 'Enter') {
        var add = $('btn-add-word');
        if (add && add.offsetParent !== null && !add.disabled) { e.preventDefault(); add.click(); }
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && !document.querySelector('dialog[open]')) {
        var tabs = { '1': 'lookup', '2': 'review', '3': 'notebook', '4': 'settings' };
        if (tabs[k]) { e.preventDefault(); if (state.doc && k === '1') Reader.closeDrawer(); showTab(tabs[k]); return; }
        if (k === 'o' || k === 'O') { e.preventDefault(); openOpenDialog(); return; }
        if (k === 'l' || k === 'L') { e.preventDefault(); openLibrary(); return; }
        if (k === 'd' || k === 'D') { e.preventDefault(); if (state.dicts.length) { renderDictLists(); $('dict-dialog').showModal(); } return; }
      }
      if (typing(e) || mod || e.altKey) return;
      if (k === '/') { e.preventDefault(); focusSearch(); }
      else if (k === '?' || k === 'F1') { e.preventDefault(); if (!document.querySelector('dialog[open]')) $('keys-dialog').showModal(); }
    });
    $('btn-keys').addEventListener('click', function () { $('keys-dialog').showModal(); });
    $('keys-close').addEventListener('click', function () { $('keys-dialog').close(); });
    if (isDesktopApp()) {
      document.body.classList.add('desktop');
      $('desktop-panel').hidden = BAR;
      $('btn-bar').addEventListener('click', function () { invokeNative('bar_toggle').catch(function () { /* ignore */ }); });
    }
    if (channel) channel.onmessage = onChannelMessage;
  }

  async function saveCard() {
    var word = $('cd-word').value.trim(), def = $('cd-def').value.trim(), ctx = $('cd-ctx').value.trim();
    if (!word) return cardError('Please enter the word.');
    if (!def) return cardError('Please add a definition: select text in the entry first, or type it here.');
    var ent = state.cardCtx && state.cardCtx.entry, now = new Date().toISOString(), saved;
    try {
      if (ent) {
        saved = Object.assign({}, ent, { word: word, definition: def, context: ctx, updated: now });
        window.Studio?.decorate(saved);
        await putCard(saved);
        replaceEntry(saved);
        toast('Card saved');
      } else {
        saved = L.newEntry({ word: word, definition: def, context: ctx, source: dictName() }, L.todayStr(), now);
        window.Studio?.decorate(saved);
        await putCard(saved);
        state.entries.push(saved);
        toast('Added to notebook');
        clearPick();
      }
    } catch (e) { return cardError('Could not save: ' + (e && e.message ? e.message : e)); }
    $('card-dialog').close();
    renderBadges();
    if (state.tab === 'notebook') renderNotebook();
  }

  async function deleteCard() {
    var ent = state.cardCtx && state.cardCtx.entry;
    if (!ent || !window.confirm(I18N.t('Delete the card “' + ent.word + '”?'))) return;
    await Store.deleteEntry(ent.id);
    state.entries = state.entries.filter(function (e) { return e.id !== ent.id; });
    $('card-dialog').close();
    renderBadges();
    renderNotebook();
    toast('Card deleted');
  }

  async function resetCard() {
    var ent = state.cardCtx && state.cardCtx.entry;
    if (!ent) return;
    var r = L.resetProgress(ent, L.todayStr());
    await Store.putEntry(r);
    replaceEntry(r);
    state.cardCtx.entry = r;
    $('cd-meta').textContent = cardMeta(r);
    renderBadges();
    renderNotebook();
    toast('Progress reset: back to box 1');
  }

  async function pasteContext() {
    try {
      var t = await navigator.clipboard.readText();
      if (t && t.trim()) $('cd-ctx').value = t.trim(); else toast('The clipboard is empty.');
    } catch (e) {
      toast('Could not read the clipboard. Long-press the box and choose Paste.', 4500);
      $('cd-ctx').focus();
    }
  }

  /* ================================================================ notebook + export */

  function renderNotebook() {
    var today = L.todayStr(), iv = state.settings.intervals;
    var s = L.stats(state.entries, today, iv.length);
    $('nb-summary').textContent = s.total === 0
      ? 'No cards yet. Look up a word and add it.'
      : s.total + ' card' + (s.total === 1 ? '' : 's') + ' · ' + s.due + ' due today · ' + s.learned + ' learned';
    var bx = $('nb-boxes');
    bx.textContent = '';
    s.boxes.forEach(function (count, i) {
      var d = el('div', 'box');
      d.appendChild(el('b', null, String(count)));
      var sp = el('span');
      sp.appendChild(document.createTextNode('Box ' + (i + 1)));
      sp.appendChild(document.createElement('br'));
      sp.appendChild(document.createTextNode(iv[i] + (iv[i] === 1 ? ' day' : ' days')));
      d.appendChild(sp);
      bx.appendChild(d);
    });
    var changed = state.entries.filter(function (e) { return !state.lastBackup || e.updated > state.lastBackup; }).length;
    var info = state.lastBackup
      ? 'Last backup: ' + state.lastBackup.slice(0, 10) + (changed ? ' (' + changed + ' card' + (changed === 1 ? '' : 's') + ' changed since).' : '. Nothing changed since.')
      : 'No backup yet. Your notebook is stored only on this device, so download a backup now and then.';
    $('nb-backup-info').textContent = info;
    renderList();
  }

  function renderList() {
    var today = L.todayStr();
    var q = $('nb-filter').value.trim().toLowerCase();
    var list = state.entries.slice().sort(function (a, b) { return a.created < b.created ? 1 : a.created > b.created ? -1 : 0; });
    if (q) list = list.filter(function (e) { return (e.word + ' ' + e.definition + ' ' + e.context).toLowerCase().indexOf(q) >= 0; });
    if(window.Studio) list=Studio.filter(list);
    var CAP = 300, ul = $('nb-list');
    ul.textContent = '';
    list.slice(0, CAP).forEach(function (e) {
      var li = el('li');
      var row = el('div', 'row');
      row.appendChild(el('b', null, e.word));
      if(e.deck) row.appendChild(el('small','lxdeck',e.deck));
      row.appendChild(el('span', 'tag', e.learned ? 'learned ✓' : 'Box ' + e.box + ' · ' + (e.due ? friendlyDue(e.due, today) : '')));
      li.appendChild(row);
      li.appendChild(el('div', 'snip', e.definition.replace(/\s+/g, ' ').slice(0, 160)));
      li.addEventListener('click', function () { openCardDialog({ entry: e }); });
      ul.appendChild(li);
    });
    var more = $('nb-more');
    more.hidden = list.length <= CAP;
    more.textContent = 'Showing the newest ' + CAP + ' of ' + list.length + ' cards. Use the filter to find others.';
  }

  // Saves a text file. In the installed app a "Save as" screen opens (blob links do not work in its
  // WebView); in a browser it is a normal download. Resolves true when the file was written,
  // false when the user cancelled.
  function download(name, text, type) {
    var N = window.LexiBoxNative;
    if (N && N.saveText) {
      // Android app: Android's own "Save as" screen and file writing.
      return new Promise(function (resolve, reject) {
        window.__lexiboxSaved = function (status) {
          window.__lexiboxSaved = null;
          if (status === 'ok') resolve(true);
          else if (status === 'cancel') resolve(false);
          else reject(new Error(String(status).replace(/^error: /, '')));
        };
        N.saveText(name, String(type || '').split(';')[0], text);
      });
    }
    var T = window.__TAURI__;
    if (T && T.core && T.core.invoke) return T.core.invoke('save_text_file', { fileName: name, text: text });
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
    return Promise.resolve(true);
  }

  async function exportBackup() {
    if (!state.entries.length) { toast('There are no cards to back up yet.'); return; }
    var now = new Date().toISOString();
    var info = state.dict ? { title: state.dict.meta.title, file: state.dictRec && state.dictRec.name, entries: state.dict.size() } : null;
    var saved;
    try {
      saved = await download('dictionary-notebook-' + L.todayStr() + '.json',
        JSON.stringify(L.toBackup(state.entries, state.settings, info, now), null, 2), 'application/json');
    } catch (e) { toast('Could not save the backup: ' + (e && e.message || e), 6000, true); return; }
    if (!saved) return;
    state.lastBackup = now;
    try { await Store.setKV('lastBackup', now); } catch (e) { /* not fatal */ }
    renderNotebook();
    toast(window.LexiBoxNative ? 'Backup saved in your Downloads folder.' : 'Backup saved');
  }

  async function exportAnki() {
    if (!state.entries.length) { toast('There are no cards to export yet.'); return; }
    try {
      if (!await download('anki-import-' + L.todayStr() + '.txt', L.toAnkiTSV(state.entries, state.settings), 'text/plain;charset=utf-8')) return;
    } catch (e) { toast('Could not save the file: ' + (e && e.message || e), 6000, true); return; }
    toast('Exported ' + state.entries.length + ' cards. In AnkiDroid, choose Import and pick this file.', 6000);
  }

  async function importBackup(input) {
    var file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      var res = L.parseBackup(await file.text(), L.todayStr());
      var wasEmpty = state.entries.length === 0;
      var m = L.mergeEntries(state.entries, res.entries);
      await Store.putEntries(m.toWrite);
      state.entries = m.entries;
      if (wasEmpty) { state.settings = res.settings; await Store.setKV('settings', state.settings); }
      renderBadges();
      renderNotebook();
      toast('Restored: ' + m.added + ' new, ' + m.updated + ' updated, ' + m.kept + ' unchanged' + (res.skipped ? ', ' + res.skipped + ' skipped' : '') + '.', 6000);
    } catch (e) { toast(e && e.message ? e.message : 'Could not read this file.', 6000, true); }
  }

  /* ================================================================ review */

  function show(id, on) { $(id).hidden = !on; }

  function renderReview() {
    var s = state.session;
    if (s && !s.done) { show('rv-idle', false); show('rv-done', false); show('rv-session', true); renderCard(); return; }
    if (s && s.done) { show('rv-idle', false); show('rv-session', false); show('rv-done', true); return; }
    show('rv-session', false); show('rv-done', false); show('rv-idle', true);
    var today = L.todayStr(), st = L.stats(state.entries, today, state.settings.intervals.length), lim = state.settings.sessionLimit;
    var start = $('rv-start');
    start.disabled = st.due === 0;
    if (st.total === 0) {
      $('rv-summary').textContent = 'Your notebook is empty. Add words from the Dictionary tab.';
      $('rv-next').textContent = '';
    } else if (st.due === 0) {
      $('rv-summary').textContent = 'Nothing is due today.';
      $('rv-next').textContent = st.nextDue ? 'Next cards are due ' + friendlyDue(st.nextDue, today) + ' (' + st.nextDue + ').'
        : (st.learned === st.total ? 'All cards are learned.' : '');
    } else {
      $('rv-summary').textContent = st.due + ' card' + (st.due === 1 ? '' : 's') + ' due today' + (lim && st.due > lim ? ' (' + lim + ' in this session)' : '') + '.';
      $('rv-next').textContent = '';
    }
  }

  function startReview(subset) {
    var ids = L.buildQueue(Array.isArray(subset)?subset:state.entries, L.todayStr(), state.settings.sessionLimit);
    if (!ids.length) { renderReview(); return; }
    state.session = {
      queue: ids.map(function (id) { return { id: id, retry: false }; }),
      pos: 0, firstTry: 0, forgot: 0, total: ids.length, revealed: false, done: false
    };
    renderReview();
  }

  function renderCard() {
    var s = state.session;
    while (s.pos < s.queue.length && !byId(s.queue[s.pos].id)) s.pos++;
    if (s.pos >= s.queue.length) { finishSession(); return; }
    var item = s.queue[s.pos], e = byId(item.id);
    $('rv-progress').textContent = 'Card ' + (s.pos + 1) + ' of ' + s.queue.length + (item.retry ? ' · again' : '');

    var front = $('rv-front');
    front.textContent = '';
    front.appendChild(el('div', 'rv-word', e.word));
    window.Studio?.audio(front,e);
    var ctxFront = state.settings.contextOnFront && e.context;
    if (ctxFront) { var c = el('div', 'rv-ctx'); c.innerHTML = L.contextHtml(e.context, e.word); front.appendChild(c); }

    var back = $('rv-back');
    back.textContent = '';
    back.appendChild(el('div', 'rv-def', e.definition));
    if (e.context && !ctxFront) { var c2 = el('div', 'rv-back-ctx'); c2.innerHTML = L.contextHtml(e.context, e.word); back.appendChild(c2); }
    back.appendChild(el('div', 'rv-meta', item.retry ? 'Second look: this will not change the schedule.' : (e.learned ? 'Learned' : 'Box ' + e.box)));

    s.revealed = false;
    $('rv-hard').hidden = $('rv-easy').hidden = !isFsrs();
    $('rv-answer').classList.toggle('four', isFsrs());
    show('rv-back', false); show('rv-answer', false); show('rv-show', true);
    $('rv-bar-fill').style.width = Math.round(s.pos / s.queue.length * 100) + '%';
    var card = document.querySelector('.rv-card');
    card.classList.remove('rv-out', 'no');
    restart(card, 'rv-in');
  }

  function revealAnswer() {
    var s = state.session;
    if (!s || s.done || s.revealed || s.busy) return;
    s.revealed = true;
    show('rv-back', true); show('rv-show', false); show('rv-answer', true);
  }

  // `grade` is true/false, or 1..4 (Forgot, Hard, Remembered, Easy) with the FSRS schedule.
  async function answerCard(grade) {
    var ok = grade === true || grade >= 2;
    var s = state.session;
    if (!s || s.done || !s.revealed || s.busy) return;
    s.busy = true;
    var item = s.queue[s.pos], e = byId(item.id);
    if (e && !item.retry) {
      var upd = L.answer(e, grade, state.settings, L.todayStr());
      replaceEntry(upd);
      try { await Store.putEntry(upd); } catch (err) { toast('Could not save progress: ' + err.message, 5000, true); }
      if (ok) s.firstTry++; else s.forgot++;
    }
    if (!ok) s.queue.push({ id: item.id, retry: true });
    s.pos++;
    renderBadges();
    if (!reducedMotion()) {
      var card = document.querySelector('.rv-card');
      card.classList.remove('rv-in');
      card.classList.toggle('no', !ok);
      card.classList.add('rv-out');
      $('rv-bar-fill').style.width = Math.round(s.pos / s.queue.length * 100) + '%';
      await wait(200);
    }
    s.busy = false;
    if (state.session !== s) return;
    renderCard();
  }

  function isFsrs() { return state.settings.scheduler === 'fsrs'; }

  function finishSession() {
    var s = state.session;
    s.done = true;
    var st = L.stats(state.entries, L.todayStr(), state.settings.intervals.length);
    var txt = 'You went through ' + s.total + ' card' + (s.total === 1 ? '' : 's') + ': ' + s.firstTry + ' remembered first time' +
      (s.forgot ? ', ' + s.forgot + ' to practise again' + (isFsrs() ? '.' : ' (back in box 1).') : '.');
    if (st.due) txt += ' ' + st.due + ' more still due today.';
    $('rv-done-text').textContent = txt;
    show('rv-session', false); show('rv-idle', false); show('rv-done', true);
    renderBadges();
  }

  function endSession() { state.session = null; renderBadges(); renderReview(); }

  /* ================================================================ settings */

  function markModes(root, mode) {
    Array.prototype.forEach.call(root.querySelectorAll('.mode'), function (b) {
      var on = b.getAttribute('data-mode') === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function renderSettings() {
    var s = state.settings;
    $('set-intervals').value = s.intervals.join(', ');
    $('set-limit').value = s.sessionLimit;
    markModes(document, s.scheduler);
    $('set-retention').value = Math.round(s.retention * 100);
    $('set-retention-wrap').hidden = s.scheduler !== 'fsrs';
    $('set-ctx-front').checked = s.contextOnFront;
    $('set-deck').value = s.ankiDeck;
    $('set-tag').value = s.ankiTag;
    var dl = $('dict-info');
    dl.textContent = '';
    function row(k, v) { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v)); }
    if (state.dict) {
      var m = state.dict.meta, r = state.dictRec || {};
      row('Title', m.title || '(none)');
      row('Entries', String(state.dict.size()));
      row('Format', 'MDX ' + m.version + ', ' + m.encoding);
      row('File', (r.name || '') + (r.size ? ' (' + (r.size / 1048576).toFixed(1) + ' MB)' : ''));
      row('Source', r.source === 'bundled' ? 'bundled with the app' : 'chosen by you');
      row('Media', state.media.length ? state.media.map(function (m) { return m.name; }).join(', ') : 'none');
    } else row('Status', 'No dictionary loaded');
    $('btn-clear-media').hidden = !state.media.length;
    $('set-dict-style').checked = state.dictStyle;
    $('btn-bundled').hidden = !CONFIG.BUNDLED_DICT;
    Store.isPersisted().then(function (p) {
      $('storage-info').textContent = 'App version ' + APP_VERSION + '. ' + (Store.isVolatile()
        ? 'Storage is NOT available in this mode.'
        : (p ? 'Storage is marked persistent: the browser will not clear it automatically.' : 'The browser may clear stored data if the phone runs very low on space, so keep a backup.'));
    });
  }

  async function saveSettings(patch) {
    state.settings = L.normalizeSettings(Object.assign({}, state.settings, patch));
    try { await Store.setKV('settings', state.settings); } catch (e) { toast('Could not save settings.', 4000, true); }
    renderBadges();
  }

  /* ================================================================ account and sync */

  var sync = null;

  function fmtTime(iso) {
    if (!iso) return 'never';
    try { return new Date(iso).toLocaleString(); } catch (e) { return iso; }
  }

  function renderAccount() {
    if (!sync) return;
    var a = sync.account();
    $('acc-out').hidden = !!a;
    $('acc-in').hidden = !a;
    if (a) {
      $('acc-who').textContent = a.email;
      $('acc-avatar').textContent = (a.email.charAt(0) || '?').toUpperCase();
      $('acc-last').textContent = fmtTime(a.lastSync);
      var st = $('acc-status');
      var msg = { syncing: 'Syncing…', idle: 'Synced', upgrade: 'Sync needs the Pro plan', error: 'Could not sync: ' + sync.error }[sync.status] || '';
      st.textContent = msg;
      st.className = 'acc-status ' + (sync.status || '');
      $('acc-sync').disabled = sync.status === 'syncing';
      var pro = a.plan === 'pro' || a.plan === 'max';
      $('acc-plan').textContent = a.plan.charAt(0).toUpperCase() + a.plan.slice(1);
      $('acc-plan').className = 'pill' + (pro ? ' pro' : '');
      $('acc-until').textContent = pro && a.until ? 'until ' + new Date(a.until).toLocaleDateString() : '';
      $('acc-upgrade').textContent = pro ? 'Renew' : 'Upgrade';
    }
    renderPromo();
  }

  // The invitation on the home page: only while signed out, and only until it was dismissed.
  var promoDismissed = true;
  function renderPromo() {
    $('acc-promo').hidden = !sync || !!sync.account() || promoDismissed;
  }

  /* ---------------------------------------------------------------- plans and payment */

  var planInfo = null, planPeriod = 'month';
  var bazaarPrices = null;      // Android: product id -> price as Cafe Bazaar shows it

  function openExternal(url) {
    var N = window.LexiBoxNative, T = window.__TAURI__;
    if (N && N.openUrl) { N.openUrl(url); return; }
    if (T && T.core && T.core.invoke) { T.core.invoke('open_external', { url: url }).catch(function () { window.open(url, '_blank'); }); return; }
    window.open(url, '_blank', 'noopener');
  }
  function fmtToman(n) { try { return Number(n).toLocaleString('en-US'); } catch (e) { return String(n); } }

  function renderPlans() {
    var pro = planInfo && planInfo.prices && planInfo.prices.pro;
    var a = sync && sync.account();
    var has = a && (a.plan === 'pro' || a.plan === 'max');
    var price = pro && pro[planPeriod];
    var off = planInfo && planInfo.discounts && planInfo.discounts.pro && planInfo.discounts.pro[planPeriod];
    $('pd-price').textContent = price ? fmtToman(price) : '-';
    $('pd-off').hidden = !(price && off);
    $('pd-was').textContent = price && off ? fmtToman(off.base) : '';
    $('pd-pct').textContent = price && off ? off.percent + '% off' : '';
    $('pd-quarter').hidden=!(pro?.quarter||planInfo?.prices?.max?.quarter);
    $('pd-quarter').classList.toggle('on',planPeriod==='quarter');
    var maxPrice = planInfo?.prices?.max?.[planPeriod];
    $('plan-max').classList.toggle('soon',!maxPrice);
    $('max-pay').disabled=!(maxPrice&&planInfo.payments);
    $('max-pay').textContent=maxPrice ? fmtToman(maxPrice)+' '+(I18N.lang==='fa'?'تومان':'Toman') : 'Coming soon';
    $('max-soon').hidden=!!maxPrice;
    var maxOff = maxPrice && planInfo.discounts?.max?.[planPeriod];
    $('max-off').hidden=!maxOff;
    $('max-was').textContent=maxOff ? fmtToman(maxOff.base) : '';
    $('max-pct').textContent=maxOff ? maxOff.percent+'% off' : '';
    $('pd-per').textContent = planPeriod==='quarter'?(I18N.lang==='fa'?'تومان / سه ماه':'Toman / 3 months'):planPeriod === 'year' ? 'Toman / year' : 'Toman / month';
    $('pd-month').classList.toggle('on', planPeriod === 'month');
    $('pd-year').classList.toggle('on', planPeriod === 'year');
    $('pd-save').textContent = pro && pro.month && pro.year && pro.year < pro.month * 12 ? 'save ' + Math.round(100 - pro.year * 100 / (pro.month * 12)) + '%' : '';
    $('pd-pay').disabled = !(planInfo && planInfo.payments && price);
    $('pd-pay').textContent = !planInfo ? 'Loading…' : !planInfo.payments ? 'Payments open soon' : has ? 'Renew with Zarinpal' : 'Pay with Zarinpal';
    if (Bazaar.available()) renderBazaarPlans(!!price, !!maxPrice, has);
    else if (planInfo && !planInfo.payments && planInfo.bazaar) {
      $('pd-pay').textContent = 'Buy in the Android app';
      if (maxPrice) $('max-pay').textContent = 'Buy in the Android app';
    }
    $('pd-free-btn').textContent = has ? 'Free plan' : 'Current plan';
    $('plan-free').classList.toggle('best', !has);
    $('pd-lead').hidden = !(sync && sync.status === 'upgrade');
  }
  // Inside the Android app everything is sold by Cafe Bazaar, at the price set in its panel.
  function renderBazaarPlans(pro, max, has) {
    var on = planInfo && planInfo.bazaar && bazaarPrices;
    var proPrice = on && bazaarPrices[Bazaar.product.plan('pro', planPeriod)];
    var maxPrice = on && max && bazaarPrices[Bazaar.product.plan('max', planPeriod)];
    $('pd-off').hidden = $('max-off').hidden = true;
    $('pd-price').textContent = proPrice || '-';
    $('pd-per').textContent = planPeriod === 'quarter' ? '/ 3 months' : planPeriod === 'year' ? '/ year' : '/ month';
    $('pd-save').textContent = '';
    $('pd-pay').disabled = !(pro && proPrice);
    $('pd-pay').textContent = !planInfo ? 'Loading…' : !planInfo.bazaar ? 'Payments open soon' : !bazaarPrices ? 'Loading…' : !proPrice ? 'Not available yet' : has ? 'Renew with Cafe Bazaar' : 'Buy with Cafe Bazaar';
    $('max-pay').disabled = !maxPrice;
    if (max) $('max-pay').textContent = maxPrice || 'Not available yet';
  }
  async function loadBazaarPrices() {
    if (!Bazaar.available() || !planInfo || !planInfo.bazaar) return;
    var skus = [];
    ['pro', 'max'].forEach(function (plan) {
      Object.keys((planInfo.prices && planInfo.prices[plan]) || {}).forEach(function (p) { skus.push(Bazaar.product.plan(plan, p)); });
    });
    try { bazaarPrices = await Bazaar.prices(skus); } catch (e) { bazaarPrices = {}; planMsg(e.message); }
    renderPlans();
  }
  // Something was paid for but the app never heard the end of it (closed, no network): give it now.
  function restorePurchases() {
    return Bazaar.restore(sync).then(function (n) { if (n) return sync.refreshPlan().then(renderAccount); }).catch(function () { /* tried again later */ });
  }

  function planMsg(text) { $('pd-msg').textContent = text || ''; $('pd-msg').hidden = !text; }

  async function openPlanDialog() {
    planMsg('');
    renderPlans();
    if (!$('plan-dialog').open) $('plan-dialog').showModal();
    try { planInfo = await sync.plans(); } catch (e) { planInfo = null; planMsg('Could not load the prices. Check your connection.'); }
    renderPlans();
    await loadBazaarPrices();
  }
  async function checkPlan(quiet) {
    try {
      if (!quiet && Bazaar.available()) await Bazaar.restore(sync);
      var r = await sync.refreshPlan();
      renderAccount();
      if (r.plan !== 'free') { $('plan-dialog').close(); toast('Your ' + r.plan.toUpperCase() + ' plan is active. Thank you!'); }
      else if (!quiet) planMsg('No payment found yet. If you just paid, wait a few seconds and try again.');
    } catch (e) { if (!quiet) planMsg(e.message); }
  }
  async function startPayment(plan) {
    if(sync.account()?.plan && sync.account().plan!=='free' && sync.account().plan!==plan && !confirm(I18N.lang==='fa'?'طرح جدید جایگزین طرح فعلی می‌شود و روزهای باقی‌مانده منتقل نمی‌شود. ادامه می‌دهید؟':'A different plan replaces the current term without carrying over days. Continue?'))return;
    planMsg('');
    $('max-pay').disabled=$('pd-pay').disabled = true;
    try {
      if (Bazaar.available()) {
        if (await Bazaar.buy(sync, Bazaar.product.plan(plan, planPeriod))) await checkPlan(false);
      } else {
        openExternal(await sync.checkout(plan, planPeriod)); planMsg('The payment page opened in your browser. When you are done, come back here.'); $('pd-msg').className = 'hint';
      }
    }
    catch (e) { $('pd-msg').className = 'form-err'; planMsg(e.message); }
    renderPlans();
  }

  var accMode = 'in';
  function setAccMode(m) {
    accMode = m;
    $('acc-tab-in').classList.toggle('on', m === 'in');
    $('acc-tab-up').classList.toggle('on', m === 'up');
    $('acc-tab-in').setAttribute('aria-selected', m === 'in');
    $('acc-tab-up').setAttribute('aria-selected', m === 'up');
    $('acc-submit').textContent = m === 'in' ? 'Sign in' : 'Create account';
    $('acc-pass').setAttribute('autocomplete', m === 'in' ? 'current-password' : 'new-password');
    $('acc-pass-hint').hidden = m === 'in';
    $('acc-err').hidden = true;
  }
  function openAccountDialog(mode) {
    setAccMode(mode || 'in');
    $('acc-pass').value = '';
    $('acc-pass').type = 'password';
    $('acc-show').textContent = 'Show';
    if (!$('acc-dialog').open) $('acc-dialog').showModal();
  }

  async function submitAccount(ev) {
    ev.preventDefault();
    var btn = $('acc-submit'), err = $('acc-err');
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = accMode === 'in' ? 'Signing in…' : 'Creating…';
    try {
      var f = accMode === 'in' ? sync.login : sync.register;
      await f($('acc-email').value, $('acc-pass').value, deviceName());
      $('acc-pass').value = '';
      $('acc-dialog').close();
      if (sync.status === 'upgrade') toast(accMode === 'in' ? 'Signed in.' : 'Account created.');
      else toast(accMode === 'in' ? 'Signed in. Your notebook is syncing.' : 'Account created. Your cards are being uploaded.');
      Shop.signedIn();
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    }
    btn.disabled = false;
    btn.textContent = accMode === 'in' ? 'Sign in' : 'Create account';
    renderAccount();
  }

  async function accountAction(fn, busy, done) {
    var btns = ['acc-sync', 'acc-logout', 'acc-delete'].map($);
    btns.forEach(function (b) { b.disabled = true; });
    toast(busy, 60000);
    try { await fn(); toast(done); }
    catch (e) { toast(e.message, 6000, true); }
    btns.forEach(function (b) { b.disabled = false; });
    renderAccount();
  }

  function deviceName() {
    var ua = navigator.userAgent || '';
    return /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /iPhone|iPad/i.test(ua) ? 'iOS' : 'Browser';
  }

  async function initSync() {
    sync = Sync.create({ Store: Store, Leitner: L, boxes: function () { return state.settings.intervals.length; }, fetch: function (u, o) { return fetch(u, o); } });
    // the server is part of the app: accounts always use LEXIBOX_SERVER (js/config.js)
    var login = sync.login, register = sync.register;
    sync.login = function (e, p, d) { return login(window.LEXIBOX_SERVER || '', e, p, d); };
    sync.register = function (e, p, d) { return register(window.LEXIBOX_SERVER || '', e, p, d); };
    sync.onStatus = renderAccount;
    sync.onApplied = async function () {
      state.entries = await Store.getEntries();
      renderBadges();
      if (state.tab === 'notebook') renderNotebook();
      if (state.tab === 'review' && !state.session) renderReview();
    };
    Store.changes.onChange = function () { sync.schedule(); };
    try { promoDismissed = !!(await Store.getKV('promoDismissed')); } catch (e) { promoDismissed = false; }
    try { await sync.load(); } catch (e) { /* stays signed out */ }
    renderAccount();
    var kick = function () {
      if (!sync.account() || navigator.onLine === false) return;
      // the plan may have changed (bought, expired): ask first, then sync
      sync.refreshPlan().then(restorePurchases).catch(function () { /* offline or old server */ }).then(function () { if (sync.account() && sync.status !== 'upgrade') return sync.syncNow(); }).catch(function () { /* shown in the status */ });
    };
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') kick(); });
    window.addEventListener('online', kick);
    kick();
    $('acc-open').addEventListener('click', function () { openAccountDialog('in'); });
    $('acc-upgrade').addEventListener('click', openPlanDialog);
    $('pd-close').addEventListener('click', function () { $('plan-dialog').close(); });
    $('pd-month').addEventListener('click', function () { planPeriod = 'month'; renderPlans(); });
    $('pd-year').addEventListener('click', function () { planPeriod = 'year'; renderPlans(); });
    $('pd-quarter').onclick=()=>{planPeriod='quarter';renderPlans()};
    $('max-pay').onclick=()=>startPayment('max');
    $('pd-pay').onclick=()=>startPayment('pro');
    $('pd-check').addEventListener('click', function () { checkPlan(false); });
    // coming back from the payment page: look again
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && $('plan-dialog').open) checkPlan(true); });
    sync.onPlan = renderAccount;
    $('promo-go').addEventListener('click', function () { openAccountDialog('in'); });
    $('promo-x').addEventListener('click', function () {
      promoDismissed = true; renderPromo();
      Store.setKV('promoDismissed', true).catch(function () { /* not fatal */ });
    });
    $('acc-tab-in').addEventListener('click', function () { setAccMode('in'); });
    $('acc-tab-up').addEventListener('click', function () { setAccMode('up'); });
    $('acc-show').addEventListener('click', function () {
      var hide = $('acc-pass').type === 'text';
      $('acc-pass').type = hide ? 'password' : 'text';
      this.textContent = hide ? 'Show' : 'Hide';
    });
    $('acc-cancel').addEventListener('click', function () { $('acc-dialog').close(); });
    $('acc-form').addEventListener('submit', submitAccount);
    $('acc-sync').addEventListener('click', function () {
      if (sync.status === 'upgrade') { openPlanDialog(); return; }
      accountAction(function () { return sync.syncNow().then(function () { if (sync.status === 'upgrade') openPlanDialog(); }); }, 'Syncing…', 'Synced.');
    });
    $('acc-logout').addEventListener('click', function () {
      if (!window.confirm(I18N.t('Sign out on this device? Your cards stay here; they just stop syncing.'))) return;
      accountAction(function () { return sync.logout(); }, 'Signing out…', 'Signed out.');
    });
    $('acc-delete').addEventListener('click', function () {
      var pw = window.prompt(I18N.t('This permanently deletes your account and all cards stored on the server. Cards on this device stay. Type your password to confirm:'));
      if (!pw) return;
      accountAction(function () { return sync.deleteAccount(pw); }, 'Deleting the account…', 'Account deleted.');
    });
  }

  async function wipeData() {
    if (!window.confirm(I18N.t('Delete ALL cards and settings from this device (and sign out)? Download a backup first if you may need them. The dictionary is kept.'))) return;
    if (sync && sync.account()) { try { await sync.logout(); } catch (e) { /* signed out locally anyway */ } renderAccount(); }
    for (var bi = 0; bi < state.books.length; bi++) { try { await Store.deleteBook(state.books[bi].id); } catch (e) { /* ignore */ } }
    state.books = []; state.bookId = null;
    if (state.doc) { Reader.close(); state.doc = null; syncReading(); }
    await Store.clearAll();
    await saveLib();             // the dictionaries stay on the device, so they stay in the list
    renderLibrary();
    state.entries = [];
    state.settings = L.normalizeSettings({});
    state.lastBackup = null;
    state.session = null;
    renderBadges();
    renderSettings();
    toast('All notebook data deleted.');
  }

  /* ================================================================ wiring */

  function bindUI() {
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
      b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
    });

    // lookup
    $('search-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var on = $('suggest').querySelector('li.on');
      var w = on ? on.textContent : $('q').value;
      if (on) $('q').value = w;
      Reader.closeDrawer();
      lookupWord(w, '');
      if (BAR) $('q').select(); else $('q').blur();
    });
    $('q').addEventListener('input', function () { clearTimeout(suggestTimer); suggestTimer = setTimeout(updateSuggestions, 60); });
    $('q').addEventListener('focus', function () { if ($('q').value.trim()) updateSuggestions(); });
    // Up and Down move through the suggestions; Enter looks up the highlighted one.
    $('q').addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var items = $('suggest').children, n = items.length;
      if ($('suggest').hidden || !n) return;
      e.preventDefault();
      var cur = -1;
      for (var i = 0; i < n; i++) if (items[i].classList.contains('on')) cur = i;
      var next = e.key === 'ArrowDown' ? (cur + 1) % n : (cur <= 0 ? n - 1 : cur - 1);
      if (cur >= 0) items[cur].classList.remove('on');
      items[next].classList.add('on');
      items[next].scrollIntoView({ block: 'nearest' });
    });
    $('file-dict-empty').addEventListener('change', function () { chooseDictionaryFile(this); });
    $('file-dict-pick').addEventListener('change', function () { if ($('dict-dialog').open) $('dict-dialog').close(); chooseDictionaryFile(this); });
    $('dict-title').addEventListener('click', function () { renderDictLists(); $('dict-dialog').showModal(); });
    $('dict-pick-close').addEventListener('click', function () { $('dict-dialog').close(); });

    // pronunciation buttons from the .mdd: play instead of picking the paragraph
    $('entry-view').addEventListener('click', function (e) {
      var snd = e.target.closest && e.target.closest('.dict-sound');
      if (!snd) return;
      e.preventDefault();
      e.stopPropagation();
      Media.play(snd.getAttribute('data-sound')).then(function (ok) { if (!ok) toast('This sound could not be played.'); });
    }, true);

    $('entry-view').addEventListener('click', function (e) {
      var link = e.target.closest ? e.target.closest('a.dict-link') : null;
      if (link) {
        e.preventDefault();
        var w = link.getAttribute('data-word');
        if (w) { $('q').value = w; lookupWord(w); }
        return;
      }
      var sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim()) return;   // the user is selecting text
      var chunk = e.target.closest ? e.target.closest('.chunk') : null;
      if (chunk) pickChunk(parseInt(chunk.getAttribute('data-chunk'), 10));
    });
    document.addEventListener('selectionchange', function () { clearTimeout(selTimer); selTimer = setTimeout(onSelectionChange, 120); });

    $('actionbar').addEventListener('mousedown', function (e) { e.preventDefault(); });   // keep a text selection alive
    $('ab-prev').addEventListener('click', function () { extendPick(-1); });
    $('ab-next').addEventListener('click', function () { extendPick(1); });
    $('ab-clear').addEventListener('click', clearPick);
    $('ab-add').addEventListener('click', function () {
      if (state.current) openCardDialog({ word: state.current.key, definition: pickedText() });
    });
    $('btn-add-word').addEventListener('click', function () {
      if (state.current) openCardDialog({ word: state.current.key, definition: pickedText() });
    });

    // card dialog
    $('card-form').addEventListener('submit', function (e) { e.preventDefault(); saveCard(); });
    $('cd-cancel').addEventListener('click', function () { $('card-dialog').close(); });
    $('cd-delete').addEventListener('click', deleteCard);
    $('cd-reset').addEventListener('click', resetCard);
    $('cd-paste').addEventListener('click', pasteContext);
    $('cd-word').addEventListener('input', updateDup);
    $('progress-dialog').addEventListener('cancel', function (e) { e.preventDefault(); });

    // notebook
    $('btn-backup').addEventListener('click', exportBackup);
    $('btn-anki').addEventListener('click', exportAnki);
    $('file-backup').addEventListener('change', function () { importBackup(this); });
    $('nb-filter').addEventListener('input', renderList);

    // review
    $('rv-start').addEventListener('click', startReview);
    $('rv-show').addEventListener('click', revealAnswer);
    $('rv-ok').addEventListener('click', function () { answerCard(isFsrs() ? 3 : true); });
    $('rv-forgot').addEventListener('click', function () { answerCard(isFsrs() ? 1 : false); });
    $('rv-hard').addEventListener('click', function () { answerCard(2); });
    $('rv-easy').addEventListener('click', function () { answerCard(4); });
    $('rv-quit').addEventListener('click', endSession);
    $('rv-back-home').addEventListener('click', endSession);
    document.addEventListener('keydown', function (e) {
      if (state.tab !== 'review' || !state.session || state.session.done) return;
      var t = e.target && e.target.tagName;
      if (t === 'INPUT' || t === 'TEXTAREA') return;
      if (e.key === ' ' || e.key === 'Enter') { if (!state.session.revealed) { e.preventDefault(); revealAnswer(); } }
      else if (isFsrs() && '1234'.indexOf(e.key) >= 0 && e.key) answerCard(+e.key);
      else if (e.key === '1') answerCard(false);
      else if (e.key === '2') answerCard(true);
    });

    // settings
    $('file-dict').addEventListener('change', function () { chooseDictionaryFile(this); });
    $('file-media').addEventListener('change', function () { var l = Array.prototype.slice.call(this.files || []); this.value = ''; addMediaFiles(l); });
    $('btn-clear-media').addEventListener('click', async function () { await clearMedia(); toast('Media files removed.'); refreshEntry(); });
    $('set-dict-style').addEventListener('change', function () {
      state.dictStyle = this.checked;
      Store.setKV('dictStyle', state.dictStyle).catch(function () { /* not fatal */ });
      Media.reset();
      refreshEntry();
    });
    $('btn-bundled').addEventListener('click', async function () {
      try { await installBundled(); toast('Bundled dictionary loaded.'); showTab('lookup'); }
      catch (e) { hideProgress(); toast('Could not load the bundled dictionary: ' + e.message, 6000, true); }
    });
    $('set-intervals').addEventListener('change', function () {
      var iv = L.parseIntervals(this.value);
      if (!iv) {
        toast('Use 1 to 10 whole numbers between 1 and 365, for example 1, 2, 4, 8, 16.', 5000, true);
        this.value = state.settings.intervals.join(', ');
        return;
      }
      this.value = iv.join(', ');
      saveSettings({ intervals: iv });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#tab-settings .mode'), function (b) {
      b.addEventListener('click', function () { saveSettings({ scheduler: b.getAttribute('data-mode') }); renderSettings(); });
    });
    $('set-retention').addEventListener('change', function () {
      saveSettings({ retention: (parseInt(this.value, 10) || 90) / 100 }); renderSettings();
    });
    $('set-limit').addEventListener('change', function () { saveSettings({ sessionLimit: this.value }); });
    $('set-ctx-front').addEventListener('change', function () { saveSettings({ contextOnFront: this.checked }); });
    $('set-deck').addEventListener('change', function () { saveSettings({ ankiDeck: this.value }); this.value = state.settings.ankiDeck; });
    $('set-tag').addEventListener('change', function () { saveSettings({ ankiTag: this.value }); this.value = state.settings.ankiTag; });
    $('btn-wipe').addEventListener('click', wipeData);

    var deferredInstall = null;
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; $('btn-install').hidden = false; });
    $('btn-install').addEventListener('click', async function () {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (e) { /* ignore */ }
      deferredInstall = null;
      this.hidden = true;
    });
  }

  /* ================================================================ intro tutorial */

  var MODE_CARDS =
    '<div class="modes" role="radiogroup" aria-label="Review method">' +
    '<button type="button" class="mode" role="radio" data-mode="leitner"><span class="mode-t">Boxes <em>Default</em></span><span class="mode-d">Simple and predictable. Remember a card and it moves up a box.</span></button>' +
    '<button type="button" class="mode" role="radio" data-mode="fsrs"><span class="mode-t">Smart (FSRS)</span><span class="mode-d">Adapts to each card from how well you remember it. Usually fewer reviews.</span></button>' +
    '</div>';

  var TOUR = [
    { title: 'Welcome', html:
      '<p><b>Look up</b> words in your own dictionary, <b>save</b> the ones you want to learn, and <b>review</b> them at the right time.</p>' +
      '<p>Everything stays on your phone and works <b>offline</b>.</p>' },
    { title: 'Look up a word', html:
      '<p><b>Type</b> in the search box, or <b>tap any word</b> while reading.</p>' +
      '<p>Forms like <i>ran</i> or <i>running</i> find their base word. In other apps, <b>select a word</b> and choose Dictionary Notebook.</p>' },
    { title: 'Read your books', html:
      '<p>Open an <b>EPUB, DOCX, Markdown, HTML</b> or text file, or <b>paste</b> text.</p>' +
      '<p>Every book is kept in your <b>Library</b> with your <b>place saved</b>. Swipe or tap the page edges to turn pages.</p>' },
    { title: 'Save what matters', html:
      '<p>Tap a paragraph of the definition to <b>pick</b> it. <b>+ ¶</b> adds the next paragraph.</p>' +
      '<div class="tour-entry"><div class="picked">1. to move quickly on foot</div><div class="picked">2. to manage a business</div><div>3. to flow, as water does</div></div>' +
      '<p>Tap <b>Add</b>. The sentence you were reading becomes the card’s <b>context</b>.</p>' },
    { title: 'How do you want to review?', modes: true, html:
      '<p>Pick one now. You can <b>change it any time</b> in Settings.</p>' + MODE_CARDS },
    { title: 'Keep it safe', html:
      '<p>Your notebook lives on this device. Download a <b>backup</b> now and then, or <b>sign in</b> to sync it between devices.</p>' +
      '<p class="tour-credit">Developed by Hosein Sheibah · <a href="https://sheibah.ir" target="_blank" rel="noopener">Sheibah.ir</a></p>' }
  ];
  var tourStep = 0;

  function renderTour() {
    var last = tourStep === TOUR.length - 1;
    $('tour-title').textContent = TOUR[tourStep].title;
    $('tour-body').innerHTML = TOUR[tourStep].html;   // static text defined above
    if (TOUR[tourStep].modes) {
      var box = $('tour-body');
      markModes(box, state.settings.scheduler);
      Array.prototype.forEach.call(box.querySelectorAll('.mode'), function (b) {
        b.addEventListener('click', function () { saveSettings({ scheduler: b.getAttribute('data-mode') }); markModes(box, b.getAttribute('data-mode')); });
      });
    }
    $('tour-dots').innerHTML = TOUR.map(function (_, i) { return '<i' + (i === tourStep ? ' class="on"' : '') + '></i>'; }).join('');
    $('tour-back').hidden = tourStep === 0;
    $('tour-skip').textContent = last ? 'Not now' : 'Skip';
    $('tour-next').textContent = last ? 'Try the demo' : 'Next';
  }

  function openTour() {
    tourStep = 0;
    renderTour();
    if (!$('tour-dialog').open) $('tour-dialog').showModal();
  }

  function bindTour() {
    $('tour-next').addEventListener('click', function () {
      if (tourStep < TOUR.length - 1) { tourStep++; renderTour(); } else { $('tour-dialog').close(); startDemo(); }
    });
    $('tour-back').addEventListener('click', function () { if (tourStep > 0) { tourStep--; renderTour(); } });
    $('tour-skip').addEventListener('click', function () { $('tour-dialog').close(); });
    // closing in any way (finish, skip, Esc) counts as seen
    $('tour-dialog').addEventListener('close', function () {
      Store.setKV('tourSeen', true).catch(function () { /* not fatal */ });
    });
    $('btn-tour').addEventListener('click', openTour);
  }

  /* ================================================================ reader: opening books and shared text */

  function syncReading() {
    document.body.classList.toggle('reading', !!state.doc && state.tab === 'lookup');
  }

  function setTopbarVar() {
    var tb = document.querySelector('.topbar');
    if (tb) document.documentElement.style.setProperty('--topbar-h', tb.offsetHeight + 'px');
  }

  /* ---- the reading library: every book keeps its own place ---- */

  function bookEntry(id) { for (var i = 0; i < state.books.length; i++) if (state.books[i].id === id) return state.books[i]; return null; }
  function saveBooks() {
    return Promise.all([Store.setKV('books', state.books), Store.setKV('bookActive', state.bookId)]).catch(function () { /* not fatal */ });
  }

  // opts.sig tells "the same book again" (file name, size, date); opts.transient: not kept in the library (the demo).
  async function startReading(doc, pos, opts) {
    opts = opts || {};
    state.doc = doc;
    state.context = '';
    if (opts.transient) {
      state.bookId = null;
      await saveBooks();
    } else {
      var sig = [doc.title, doc.total, opts.sig || ''].join('|');
      var b = state.books.filter(function (x) { return x.sig === sig; })[0];
      try {
        if (!b) {
          b = { id: newId(), sig: sig, title: doc.title || 'Untitled', added: new Date().toISOString(), progress: 0, pos: { s: 0, b: 0 } };
          await Store.putBook(b.id, doc);
          state.books.push(b);
        }
        if (!pos) pos = b.pos;
        b.opened = new Date().toISOString();
        state.bookId = b.id;
        await saveBooks();
      } catch (e) { toast('The book could not be saved for next time: ' + e.message, 5000, true); }
    }
    showTab('lookup');
    Reader.load(doc, pos);
    renderLibrary();
  }

  async function openBook(id) {
    var b = bookEntry(id);
    if (!b) return;
    var doc = null;
    try { doc = await Store.getBook(id); } catch (e) { doc = null; }
    if (!doc) {
      state.books = state.books.filter(function (x) { return x.id !== id; });
      await saveBooks(); renderLibrary();
      toast('That book is no longer stored on this device. It was removed from the list.', 5000, true);
      return;
    }
    if (coach.on) coachStop();
    await startReading(doc, b.pos, { sig: b.sig.split('|').slice(2).join('|') });
  }

  async function removeBook(id) {
    var b = bookEntry(id);
    if (!b || !window.confirm(I18N.t('Remove “' + b.title + '” from your library? Its reading place is forgotten.'))) return;
    try { await Store.deleteBook(id); } catch (e) { /* not fatal */ }
    state.books = state.books.filter(function (x) { return x.id !== id; });
    if (state.bookId === id) { Reader.close(); state.doc = null; state.bookId = null; syncReading(); }
    await saveBooks();
    renderLibrary();
  }

  function recordPosition(pos) {
    var b = bookEntry(state.bookId);
    if (!b) return;
    b.pos = pos;
    b.progress = Reader.getProgress();
    saveBooks();
    renderLibrary();
  }

  function renderLibrary() {
    var ul = $('lib-list');
    if (!ul) return;
    ul.textContent = '';
    var list = state.books.slice().sort(function (a, b) { return (b.opened || '').localeCompare(a.opened || ''); });
    $('lib-empty').hidden = list.length > 0;
    list.forEach(function (b) {
      var pct = Math.round((b.progress || 0) * 100);
      var li = el('li', 'lib-row' + (b.id === state.bookId ? ' on' : ''));
      var btn = el('button', 'lib-main');
      btn.type = 'button';
      var t = el('span', 'lib-text');
      t.appendChild(el('span', 'lib-name', b.title));
      var bar = el('span', 'lib-bar');
      var fill = el('i'); fill.style.width = pct + '%'; bar.appendChild(fill);
      t.appendChild(bar);
      t.appendChild(el('span', 'lib-sub', (pct >= 99 ? 'Finished' : pct + '% read') + (b.id === state.bookId ? ' · open now' : '')));
      btn.appendChild(t);
      btn.addEventListener('click', function () { if ($('library-dialog').open) $('library-dialog').close(); Reader.closeDrawer(); openBook(b.id); });
      li.appendChild(btn);
      var x = el('button', 'lib-x', '×');
      x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + b.title);
      x.addEventListener('click', function () { removeBook(b.id); });
      li.appendChild(x);
      ul.appendChild(li);
    });
    var cur = $('btn-lib');
    if (cur) cur.querySelector('.n').textContent = state.books.length ? String(state.books.length) : '';
  }

  function openLibrary() {
    Reader.closeDrawer();
    renderLibrary();
    $('library-dialog').showModal();
  }

  async function loadBooks() {
    var list = null;
    try { list = await Store.getKV('books'); } catch (e) { list = null; }
    state.books = Array.isArray(list) ? list : [];
    try {
      var old = await Store.getKV('doc');                 // single book of older versions
      if (old && old.sections && old.sections.length && !state.books.length) {
        var oldPos = await Store.getKV('docPos');
        var b = { id: newId(), sig: [old.title, old.total, ''].join('|'), title: old.title || 'Untitled', added: new Date().toISOString(), opened: new Date().toISOString(), progress: 0, pos: oldPos || { s: 0, b: 0 } };
        await Store.putBook(b.id, old);
        state.books.push(b);
        await Store.setKV('bookActive', b.id);
        await Store.setKV('books', state.books);
      }
      if (old) { await Store.setKV('doc', null); await Store.setKV('docPos', null); }
    } catch (e) { /* the saved book is optional */ }
    renderLibrary();
  }

  async function openDocFile(file) {
    if (!file) return;
    showProgress('Opening book', file.name, null);
    var doc = null, err = null;
    try { doc = await Docs.open(file); } catch (e) { err = e; }
    hideProgress();
    if (err) { toast(err.message || 'This file could not be opened.', 6000, true); return; }
    await startReading(doc, null, { sig: [file.name, file.size, file.lastModified].join('|') });
  }

  function openOpenDialog() {
    Reader.closeDrawer();
    $('od-text').value = '';
    $('od-read').disabled = true;
    $('open-dialog').showModal();
  }

  async function readPasted() {
    var t = $('od-text').value;
    if (!t.trim()) return;
    $('open-dialog').close();
    try { await startReading(Docs.fromText(t, 'Pasted text'), null, { sig: 'text|' + t.length + '|' + t.slice(0, 80) }); } catch (e) { toast(e.message, 5000, true); }
  }

  async function pasteFromClipboard() {
    try {
      var t = await navigator.clipboard.readText();
      if (!t || !t.trim()) { toast('The clipboard is empty.'); return; }
      $('od-text').value = t;
      $('od-read').disabled = false;
    } catch (e) {
      toast('Clipboard access was blocked. Long-press in the box and choose Paste instead.', 5000, true);
    }
  }

  // Closing keeps the book and its place in the library.
  async function closeBook() {
    if (!state.doc) return;
    Reader.close();
    if (coach.on) coachStop();
    state.doc = null;
    state.bookId = null;
    state.context = '';
    await saveBooks();
    renderLibrary();
    syncReading();
  }

  // One to three shared words are looked up; anything longer opens as text in the reader.
  async function handleShared(text, title) {
    var t = String(text || '').trim();
    if (!t) return;
    var flat = t.replace(/\s+/g, ' ').replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
    if (flat.split(' ').length <= 3) {
      $('q').value = flat;
      await lookupWord(flat, '');
      return;
    }
    try {
      var name = title && title.trim() && title.trim() !== flat ? title.trim() : 'Shared text';
      await startReading(Docs.fromText(t, name), null, { sig: 'text|' + t.length + '|' + t.slice(0, 80) });
    } catch (e) { toast(e.message, 5000, true); }
  }

  /* ================================================================ store and first start (js/shop.js) */

  function initShop() {
    return Shop.init({
      Store: Store, sync: sync, toast: toast, showProgress: showProgress, hideProgress: hideProgress, fmtSize: fmtSize,
      openAccountDialog: openAccountDialog, openExternal: openExternal, openTour: openTour,
      modeCards: MODE_CARDS, markModes: markModes,
      scheduler: function () { return state.settings.scheduler; },
      setScheduler: function (m) { saveSettings({ scheduler: m }); renderSettings(); },
      hasDict: function (id) { return !!libEntry(id); },
      hasBook: function (id) { return !!bookEntry(id); },
      useDictionary: function (id) { activateDictionary(id); showTab('lookup'); },
      openBook: function (id) { Reader.closeDrawer(); openBook(id); },
      installDictionary: async function (files) {
        var mdx = files.filter(function (f) { return /\.mdx$/i.test(f.name); })[0];
        var mdds = files.filter(function (f) { return /\.mdd$/i.test(f.name); });
        if (!mdx) throw new Error('Could not open this file.');
        var res = await installDictionary(mdx.blob, { name: mdx.name, source: 'store', lastModified: 0 });
        try { if (mdds.length) await installMedia(mdds, true); else if (!res.existing) await clearMedia(); }
        catch (e) { toast('The dictionary is ready, but a media file could not be used: ' + e.message, 7000, true); await clearMedia(); }
        toast('Dictionary ready: ' + dictName());
        showTab('lookup');
        return state.dictId;
      },
      installBook: async function (f, title, sig) {
        var doc = await Docs.open(new File([f.blob], f.name));
        doc.title = title;
        await startReading(doc, null, { sig: sig });
        return state.bookId;
      }
    });
  }

  /* ================================================================ guided demo */

  var DEMO_MD = [
    '# A Walk in the Morning', '',
    '*A short demo text. Tap any word to look it up.*', '',
    'Maya woke early and walked down to the harbour. The air was cool, and a faint mist hung over the water. She had always found the quiet hour before sunrise strangely comforting.', '',
    '## The market', '',
    'By the time she reached the market, the stalls were opening one by one. A vendor was arranging oranges into a careful pyramid, and the smell of fresh bread drifted from the bakery on the corner. "You are up with the gulls," he said with a smile.', '',
    'She bought a warm loaf and a small bag of figs, then wandered on between crates of silver fish and baskets of herbs. Every stall had its own noise: scales clanking, knives tapping, a radio playing somewhere behind a curtain.', '',
    '## The lighthouse', '',
    'At the far end of the quay stood the old lighthouse, its paint peeling after countless storms. Maya climbed the narrow stairs slowly, counting each step. At the top the wind was fierce, but the view was worth every breath.', '',
    '> The sea was calm, and the horizon looked almost within reach.', '',
    'Below her, the first boats were leaving the harbour. She ate a fig, watched the light turn from grey to gold, and decided that mornings like this deserved to be remembered.', '',
    '## What she carried home', '',
    '- a warm loaf of bread', '- a bag of sweet figs', '- one quiet, unhurried hour', '',
    'On the way back she stopped to listen to the gulls, and thought how few words she would need to describe the morning, yet how many she would keep trying to find.', ''
  ].join('\n');

  var COACH = [
    { ev: 'word', text: 'Tap any word in the text to look it up.' },
    { ev: 'grip', text: 'The definition rises from the bottom. Drag the handle at its top to change its height, or press the arrow to hide it.', tag: 'grip' },
    { ev: 'dialog', text: 'Tap “Add to notebook”. The sentence you tapped is saved as the card’s context. You can Cancel if you don’t want this card.', tag: 'add' },
    { ev: 'drawer', text: 'Need another word? Swipe down, or tap the tab at the top, to show the search box and options.', tag: 'drawer', hideSheet: true },
    { ev: 'page', text: 'Swipe sideways, or tap the empty edges of the page, to turn it.', startPos: true },
    { ev: null, text: 'That’s it! Use Open in the search panel to read your own file or pasted text, and Clear to empty the reader.', last: true }
  ];
  var coach = { on: false, step: 0, pos: null, timer: 0 };

  function coachShow() {
    var st = COACH[coach.step];
    $('coach-text').textContent = st.text;
    $('coach-n').textContent = st.last ? 'Demo complete' : 'Demo · step ' + (coach.step + 1) + ' of ' + (COACH.length - 1);
    $('coach-next').textContent = st.last ? 'Done' : 'Skip step';
    $('coach-end').hidden = !!st.last;
    document.body.setAttribute('data-coach', st.tag || '');
    var c = $('coach');
    c.hidden = false;
    restart(c, 'coach-in');
    if (st.hideSheet) Reader.hideSheet();
    if (st.startPos) coach.pos = JSON.stringify(Reader.getPos());
  }
  function coachNext() {
    if (!coach.on) return;
    clearTimeout(coach.timer);
    if (COACH[coach.step].last) { coachStop(); return; }
    coach.step++;
    coachShow();
  }
  function coachStop() {
    coach.on = false;
    clearTimeout(coach.timer);
    $('coach').hidden = true;
    document.body.removeAttribute('data-coach');
    Store.setKV('demoSeen', true).catch(function () { /* not fatal */ });
  }
  function coachEvent(name, pos) {
    if (!coach.on || COACH[coach.step].ev !== name) return;
    if (name === 'page' && JSON.stringify(pos) === coach.pos) return;
    var at = coach.step;
    clearTimeout(coach.timer);
    coach.timer = setTimeout(function () { if (coach.on && coach.step === at) coachNext(); }, name === 'word' ? 900 : 450);
  }

  async function startDemo() {
    var doc = null;
    try { doc = await Docs.open(new File([DEMO_MD], 'demo.md', { type: 'text/markdown' })); } catch (e) { toast(e.message, 5000, true); return; }
    await startReading(doc, null, { transient: true });
    coach.on = true;
    coach.step = 0;
    coachShow();
  }

  function bindReader() {
    Reader.init({
      onWord: function (word, sentence) { lookupWord(word, sentence); coachEvent('word'); },
      onDrawer: function () { coachEvent('drawer'); },
      onPosition: function (pos) { recordPosition(pos); coachEvent('page', pos); },
      onPrefs: function (p) { Store.setKV('readerPrefs', p).catch(function () { /* not fatal */ }); }
    });
    $('btn-open-doc').addEventListener('click', openOpenDialog);
    $('rd-btn-open').addEventListener('click', openOpenDialog);
    $('btn-lib').addEventListener('click', openLibrary);
    $('rd-btn-lib').addEventListener('click', openLibrary);
    $('lib-add').addEventListener('click', function () { $('library-dialog').close(); openOpenDialog(); });
    $('lib-close').addEventListener('click', function () { $('library-dialog').close(); });
    $('od-file').addEventListener('click', function () { $('file-doc').click(); });
    $('od-text').addEventListener('input', function () { $('od-read').disabled = !this.value.trim(); });
    $('od-read').addEventListener('click', readPasted);
    $('od-paste').addEventListener('click', pasteFromClipboard);
    $('od-cancel').addEventListener('click', function () { $('open-dialog').close(); });
    $('file-doc').addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; if ($('open-dialog').open) $('open-dialog').close(); openDocFile(f); });
    $('rd-btn-close').addEventListener('click', function () { Reader.closeDrawer(); closeBook(); });
    $('btn-demo').addEventListener('click', startDemo);
    $('coach-next').addEventListener('click', function () { coachNext(); });
    $('coach-end').addEventListener('click', coachStop);
    $('sheet-grip').addEventListener('pointerup', function () { coachEvent('grip'); });
    $('card-dialog').addEventListener('close', function () { coachEvent('dialog'); });
    window.addEventListener('resize', setTopbarVar);
    setTopbarVar();
  }

  /* ================================================================ back button (Android back, browser back)
     The page keeps one extra history entry. Pressing back lands on the entry below it, which closes the
     top-most open thing (dialog, search box, definition panel, other tab) and puts the entry back.
     With nothing left to close, the first press shows a hint and the second one leaves the app. */

  var backArmed = false;
  function closeTopLayer() {
    var dlg = document.querySelector('dialog[open]');
    if (dlg) { if (dlg.id !== 'progress-dialog') dlg.close(); return true; }
    if (document.body.classList.contains('search-open')) { Reader.closeDrawer(); return true; }
    if (document.body.classList.contains('sheet-open')) { Reader.hideSheet(); return true; }
    if (state.tab !== 'lookup') { showTab('lookup'); return true; }
    return false;
  }
  function pushBackEntry() { try { history.pushState({ lexibox: 'top' }, ''); } catch (e) { /* ignore */ } }
  function backPressed() {
    if (closeTopLayer()) return;
    if (backArmed) { window.__TAURI__.core.invoke('exit_app'); return; }
    backArmed = true;
    toast('Press back again to exit', 2000);
    setTimeout(function () { backArmed = false; }, 2200);
  }
  function initBack() {
    var T = window.__TAURI__;
    if (T && T.core && T.app && T.app.onBackButtonPress) {
      // Installed app on Android: take over the back button (history entries are not reliable in its WebView).
      T.app.onBackButtonPress(backPressed).catch(function () { /* the browser way below is not used then */ });
      return;
    }
    try { history.replaceState({ lexibox: 'base' }, ''); } catch (e) { return; }
    pushBackEntry();
    window.addEventListener('popstate', function () {
      if (closeTopLayer()) { pushBackEntry(); return; }
      if (backArmed) { pushBackEntry(); return; }
      backArmed = true;
      toast('Press back again to exit', 2000);
      setTimeout(function () { if (backArmed) { backArmed = false; pushBackEntry(); } }, 2200);
    });
  }

  /* ================================================================ text sent by the Android "selection menu" */

  function nativeText() {
    var N = window.LexiBoxNative;
    if (!N || !N.takePending) return;
    var t = N.takePending();
    if (!t) return;
    Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function (d) { if (d.id !== 'progress-dialog') d.close(); });
    Reader.closeDrawer();
    showTab('lookup');
    var flat = t.replace(/\s+/g, ' ').replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
    if (flat.split(' ').length <= 3) {
      var ctx = '';
      try { ctx = sentenceWith(N.clipboardText ? N.clipboardText() : '', flat); } catch (e) { /* no context */ }
      $('q').value = flat;
      lookupWord(flat, ctx);
    } else handleShared(t, '');
  }

  // The sentence of `text` that contains `word` (whole word, any case), or ''.
  function sentenceWith(text, word) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 3000 || !word) return '';
    var re = new RegExp('(^|[^\\p{L}\\p{N}])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'iu');
    var parts = text.match(/[^.!?…]+[.!?…]*["”’')\]]*/g) || [text];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (p && re.test(p)) return p.length > 400 ? '' : p;
    }
    return '';
  }
  window.__lexiboxNativeText = nativeText;

  /* ================================================================ boot */

  async function boot() {
    initBack();
    bindUI();
    bindTour();
    bindReader();
    initShortcuts();
    if (BAR) initBar();
    if ('serviceWorker' in navigator) navigator.serviceWorker?.register('sw.js').catch(function () { /* offline install is optional */ });
    var st = await Store.init();
    if (st.volatile) $('storage-warning').hidden = false;
    try {
      state.settings = L.normalizeSettings(await Store.getKV('settings'));
      state.lastBackup = (await Store.getKV('lastBackup')) || null;
      state.dictStyle = (await Store.getKV('dictStyle')) !== false;
      state.entries = await Store.getEntries();
    } catch (e) { toast('Could not read your saved notebook: ' + e.message, 7000, true); }
    renderBadges();
    Store.requestPersist();
    await loadDictionary();
    if (BAR) { barReady = true; barRefresh(); return; }     // the quick bar only looks words up; the main window owns books, sync and the tour
    try {
      Reader.setPrefs(await Store.getKV('readerPrefs'));
      await loadBooks();
      var last = await Store.getKV('bookActive');
      if (last && bookEntry(last)) await openBook(last);
    } catch (e) { /* the saved book is optional */ }
    var params = new URLSearchParams(location.search);
    var q = params.get('q'), shared = params.get('text');
    if (q && state.dict) { $('q').value = q; lookupWord(q, ''); }
    else if (shared) await handleShared(shared, params.get('title'));
    if (q || shared) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } }
    nativeText();
    await initSync();
    window.LX={state,Store,L,Reader,toast,sync,saveSettings,showTab,lookup:lookupWord,openBook,openDoc:startReading,startReading,openDocFile,openCardDialog,saveBooks,renderList,download,startReview,renderSettings,openPlanDialog,openAccountDialog,recordPosition,
      refresh(){ renderBadges(); if(state.tab==='notebook')renderNotebook(); if(state.tab==='review'&&!state.session)renderReview(); }};
    window.dispatchEvent(new Event('lx:ready'));
    try { await initShop(); } catch (e) { /* the app works without it */ }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
