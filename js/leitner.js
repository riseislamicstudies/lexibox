/*!
 * leitner.js - pure logic for the notebook: scheduling, Anki export, JSON backup.
 * No DOM, no storage. Works in browsers and Node (so it can be unit-tested).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./fsrs.js'));
  else root.Leitner = factory(root.Fsrs);
})(typeof self !== 'undefined' ? self : this, function (Fsrs) {
  'use strict';

  var BACKUP_FORMAT = 'leitner-dictionary-notebook';
  var BACKUP_VERSION = 1;

  var DEFAULT_SETTINGS = {
    intervals: [1, 2, 4, 8, 16],   // days between reviews for box 1..5
    sessionLimit: 30,              // max cards per review session (0 = unlimited)
    scheduler: 'leitner',          // 'leitner' (boxes) or 'fsrs' (memory model, see fsrs.js)
    retention: 0.9,                // FSRS only: the chance of remembering a card when it comes due
    contextOnFront: false,         // show the context sentence on the front of review/Anki cards
    ankiDeck: 'Dictionary Notebook',
    ankiTag: 'dictionary-notebook'
  };

  /* ------------------------------------------------------------------ dates */

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  // Local calendar date as YYYY-MM-DD.
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function addDays(dateStr, n) {
    var p = dateStr.split('-').map(Number);
    return todayStr(new Date(p[0], p[1] - 1, p[2] + n));
  }

  function isDateStr(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }

  /* ------------------------------------------------------------------ settings */

  // "1, 2, 4, 8, 16" -> [1,2,4,8,16]; returns null if invalid.
  function parseIntervals(text) {
    var parts = String(text || '').split(/[\s,;]+/).filter(Boolean);
    if (parts.length < 1 || parts.length > 10) return null;
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      if (!/^\d+$/.test(parts[i])) return null;
      var n = parseInt(parts[i], 10);
      if (n < 1 || n > 365) return null;
      out.push(n);
    }
    return out;
  }

  function normalizeSettings(s) {
    var out = Object.assign({}, DEFAULT_SETTINGS, s || {});
    if (!Array.isArray(out.intervals) || !out.intervals.length ||
        !out.intervals.every(function (n) { return Number.isInteger(n) && n >= 1 && n <= 365; })) {
      out.intervals = DEFAULT_SETTINGS.intervals.slice();
    }
    out.sessionLimit = Math.max(0, Math.min(1000, parseInt(out.sessionLimit, 10) || 0));
    out.scheduler = out.scheduler === 'fsrs' ? 'fsrs' : 'leitner';
    out.retention = Math.min(0.97, Math.max(0.7, Number(out.retention) || DEFAULT_SETTINGS.retention));
    out.contextOnFront = !!out.contextOnFront;
    out.ankiDeck = String(out.ankiDeck || DEFAULT_SETTINGS.ankiDeck).trim() || DEFAULT_SETTINGS.ankiDeck;
    out.ankiTag = String(out.ankiTag == null ? DEFAULT_SETTINGS.ankiTag : out.ankiTag).trim();
    return out;
  }

  /* ------------------------------------------------------------------ entries */

  // UUID v4. Ids made by older versions ("e...") stay valid: ids are only ever compared as strings.
  function newId() {
    var c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && c.randomUUID) return c.randomUUID();           // secure contexts only
    var b = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(b);
    else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.from(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function labels(e) {
    var out = {};
    for (const k of ['deck','bookTitle','originUrl','bookSig']) if(typeof e[k]==='string'&&e[k])out[k]=e[k].slice(0,k==='originUrl'?2048:512);
    if(Array.isArray(e.tags)&&e.tags.length)out.tags=Array.from(new Set(e.tags.filter(t=>typeof t==='string').map(t=>t.trim().slice(0,48)).filter(Boolean))).slice(0,24);
    if(e.bookPos&&Number.isInteger(e.bookPos.s)&&Number.isInteger(e.bookPos.b))out.bookPos={s:e.bookPos.s,b:e.bookPos.b,a:Number.isSafeInteger(e.bookPos.a)?e.bookPos.a:0};
    return out;
  }
  function newEntry(fields, today, nowIso) {
    today = today || todayStr();
    nowIso = nowIso || new Date().toISOString();
    return {
      id: newId(),
      word: String(fields.word || '').trim(),
      definition: String(fields.definition || '').trim(),
      context: String(fields.context || '').trim(),
      source: String(fields.source || ''), ...labels(fields),
      created: nowIso, updated: nowIso,
      box: 1, due: today, learned: false,
      reps: 0, lapses: 0, lastReview: null, fsrs: null, history: []
    };
  }

  function validFsrs(f) {
    if (!f || typeof f !== 'object' || !isFinite(f.s) || !isFinite(f.d) || !isDateStr(f.last)) return null;
    return { s: Math.max(0.001, +f.s), d: Math.min(10, Math.max(1, +f.d)), last: f.last };
  }

  // Coerce untrusted data (imported file) into a valid entry, or null.
  function normalizeEntry(raw, nBoxes, today) {
    if (!raw || typeof raw !== 'object') return null;
    var word = typeof raw.word === 'string' ? raw.word.trim() : '';
    if (!word || typeof raw.id !== 'string' || !raw.id) return null;
    var box = Number.isInteger(raw.box) ? Math.min(Math.max(raw.box, 1), nBoxes) : 1;
    var learned = !!raw.learned;
    var due = isDateStr(raw.due) ? raw.due : (learned ? null : (today || todayStr()));
    var nowIso = new Date().toISOString();
    return {
      id: raw.id, word: word, ...labels(raw),
      definition: typeof raw.definition === 'string' ? raw.definition : '',
      context: typeof raw.context === 'string' ? raw.context : '',
      source: typeof raw.source === 'string' ? raw.source : '',
      created: typeof raw.created === 'string' ? raw.created : nowIso,
      updated: typeof raw.updated === 'string' ? raw.updated : nowIso,
      box: box, due: due, learned: learned,
      reps: Math.max(0, parseInt(raw.reps, 10) || 0),
      lapses: Math.max(0, parseInt(raw.lapses, 10) || 0),
      lastReview: isDateStr(raw.lastReview) ? raw.lastReview : null,
      fsrs: validFsrs(raw.fsrs),
      history: Array.isArray(raw.history) ? raw.history.filter(function (h) { return h && isDateStr(h.d); }) : []
    };
  }

  /* ------------------------------------------------------------------ scheduling */

  function isDue(entry, today) { return !entry.learned && !!entry.due && entry.due <= today; }

  // Ids of cards to review: most overdue first, shuffled within the same due date.
  function buildQueue(entries, today, limit, rand) {
    rand = rand || Math.random;
    var due = entries.filter(function (e) { return isDue(e, today); });
    var groups = {};
    due.forEach(function (e) { (groups[e.due] = groups[e.due] || []).push(e); });
    var out = [];
    Object.keys(groups).sort().forEach(function (day) {
      var g = groups[day];
      for (var i = g.length - 1; i > 0; i--) {
        var j = Math.floor(rand() * (i + 1)), t = g[i]; g[i] = g[j]; g[j] = t;
      }
      out = out.concat(g);
    });
    if (limit > 0) out = out.slice(0, limit);
    return out.map(function (e) { return e.id; });
  }

  function daysBetween(a, b) {
    var x = a.split('-').map(Number), y = b.split('-').map(Number);
    return Math.round((Date.UTC(y[0], y[1] - 1, y[2]) - Date.UTC(x[0], x[1] - 1, x[2])) / 864e5);
  }

  // Box shown for a card scheduled by FSRS: the highest box whose interval fits (keeps statistics and
  // switching back to Leitner sensible).
  function boxForInterval(days, iv) {
    var box = 1;
    for (var i = 1; i < iv.length; i++) if (days >= iv[i]) box = i + 1;
    return box;
  }

  function answerFsrs(entry, grade, settings, today, at) {
    var iv = settings.intervals, last = iv.length;
    var from = Math.min(Math.max(entry.box || 1, 1), last);
    var e = Object.assign({}, entry);
    e.reps = (entry.reps || 0) + 1;
    e.lastReview = today;
    e.updated = at;
    var prev = validFsrs(entry.fsrs);
    if (!prev && (entry.reps || 0) > 0) {
      // A card that was reviewed with the boxes: start from the interval of its box.
      prev = { s: iv[from - 1], d: 5, last: entry.lastReview || today };
    }
    var elapsed = prev ? Math.max(0, daysBetween(prev.last, today)) : 0;
    var r = Fsrs.review(prev, grade, elapsed, settings.retention);
    e.fsrs = { s: r.s, d: r.d, last: today };
    e.due = addDays(today, r.interval);
    e.learned = false;
    e.box = boxForInterval(r.interval, iv);
    if (grade === 1) e.lapses = (entry.lapses || 0) + 1;
    e.history = (entry.history || []).concat([{ id: newId(), at: at, d: today, ok: grade >= 2, g: grade, from: from, to: e.box }]);
    return e;
  }

  // Returns an updated copy of the entry after the user answered.
  // `ok` is true/false, or a grade 1..4 (Again, Hard, Good, Easy) when the FSRS scheduler is used.
  function answer(entry, ok, settings, today, nowIso) {
    var grade = typeof ok === 'number' ? Math.min(4, Math.max(1, Math.round(ok))) : (ok ? 3 : 1);
    ok = grade >= 2;
    var at = nowIso || new Date().toISOString();
    if (settings.scheduler === 'fsrs') return answerFsrs(entry, grade, settings, today, at);
    var iv = settings.intervals, last = iv.length;
    var from = Math.min(Math.max(entry.box || 1, 1), last);
    var e = Object.assign({}, entry);
    e.reps = (entry.reps || 0) + 1;
    e.lastReview = today;
    e.updated = at;
    if (ok) {
      if (from >= last) { e.learned = true; e.due = null; e.box = last; }
      else { e.box = from + 1; e.due = addDays(today, iv[e.box - 1]); e.learned = false; }
    } else {
      e.box = 1; e.learned = false; e.lapses = (entry.lapses || 0) + 1; e.due = addDays(today, iv[0]);
    }
    e.history = (entry.history || []).concat([{ id: newId(), at: at, d: today, ok: !!ok, from: from, to: e.learned ? 'learned' : e.box }]);
    return e;
  }

  function resetProgress(entry, today, nowIso) {
    return Object.assign({}, entry, { box: 1, due: today, learned: false, fsrs: null, updated: nowIso || new Date().toISOString() });
  }

  function stats(entries, today, nBoxes) {
    var boxes = [];
    for (var i = 0; i < nBoxes; i++) boxes.push(0);
    var s = { total: entries.length, due: 0, learned: 0, boxes: boxes, nextDue: null };
    entries.forEach(function (e) {
      if (e.learned) { s.learned++; return; }
      var b = Math.min(Math.max(e.box || 1, 1), nBoxes);
      s.boxes[b - 1]++;
      if (isDue(e, today)) s.due++;
      else if (e.due && (!s.nextDue || e.due < s.nextDue)) s.nextDue = e.due;
    });
    return s;
  }

  /* ------------------------------------------------------------------ text -> HTML (for Anki and review) */

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function nl2br(s) { return s.replace(/\r\n?|\n/g, '<br>'); }
  function textToHtml(s) { return nl2br(escapeHtml(s)); }
  function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // Context sentence as HTML with the headword in bold (exact whole-word match, case-insensitive).
  function contextHtml(context, word) {
    var text = String(context || ''), w = String(word || '').trim();
    if (!w) return textToHtml(text);
    var re = new RegExp('(^|[^\\p{L}\\p{N}])(' + escapeRegExp(w) + ')(?=$|[^\\p{L}\\p{N}])', 'giu');
    var out = '', last = 0, m;
    while ((m = re.exec(text))) {
      var start = m.index + m[1].length;
      out += textToHtml(text.slice(last, start)) + '<b>' + escapeHtml(m[2]) + '</b>';
      last = start + m[2].length;
    }
    return out + textToHtml(text.slice(last));
  }

  /* ------------------------------------------------------------------ Anki export */

  function csvField(s) { return '"' + String(s).replace(/\t/g, ' ').replace(/"/g, '""') + '"'; }

  // Front / Back HTML for one card (used by the Anki export).
  function cardFaces(entry, settings) {
    var word = escapeHtml(entry.word);
    var def = textToHtml(entry.definition || '');
    var ctx = entry.context ? contextHtml(entry.context, entry.word) : '';
    if (settings.contextOnFront && ctx) {
      return { front: '<b>' + word + '</b><br><br><i>' + ctx + '</i>', back: def };
    }
    return { front: '<b>' + word + '</b>', back: def + (ctx ? (def ? '<br><br>' : '') + '<i>' + ctx + '</i>' : '') };
  }

  /**
   * Tab-separated text file for Anki / AnkiDroid ("Import" -> text file).
   * Columns: 1 GUID, 2 Front, 3 Back, 4 Tags. Every field is quoted, newlines are <br>.
   * The GUID makes re-importing update existing notes instead of creating duplicates.
   */
  function toAnkiTSV(entries, settings) {
    settings = normalizeSettings(settings);
    var deck = settings.ankiDeck.replace(/[\r\n\t]/g, ' ');
    var tag = settings.ankiTag.replace(/\s+/g, '-');
    var lines = [
      '#separator:tab', '#html:true', '#guid column:1', '#notetype:Basic',
      '#deck:' + deck, '#tags column:4'
    ];
    entries.forEach(function (e) {
      var f = cardFaces(e, settings);
      lines.push([csvField(e.id), csvField(f.front), csvField(f.back), csvField([tag,...(e.tags||[]).map(t=>t.replace(/\s+/g,'-'))].filter(Boolean).join(' '))].join('\t'));
    });
    return lines.join('\n') + '\n';
  }

  /* ------------------------------------------------------------------ JSON backup */

  function toBackup(entries, settings, dictionaryInfo, nowIso) {
    return {
      format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: nowIso || new Date().toISOString(),
      dictionary: dictionaryInfo || null, settings: normalizeSettings(settings), entries: entries
    };
  }

  // Parses and validates a backup file. Throws Error with a readable message.
  function parseBackup(text, today) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('This file is not valid JSON.'); }
    if (!data || data.format !== BACKUP_FORMAT || !Array.isArray(data.entries)) {
      throw new Error('This is not a notebook backup file from this app.');
    }
    if (data.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of the app.');
    var settings = normalizeSettings(data.settings);
    var entries = [], skipped = 0;
    data.entries.forEach(function (raw) {
      var e = normalizeEntry(raw, settings.intervals.length, today);
      if (e) entries.push(e); else skipped++;
    });
    return { entries: entries, settings: settings, skipped: skipped };
  }

  // Merge imported entries into existing ones by id; the more recently updated copy wins.
  /*
   * Merge two versions of the same card (from two devices). The version changed last decides the
   * schedule and the text; the review history of both is kept (an event is the same event if it has the
   * same id), so a review done on another device is never lost. The server (server/lib/merge.php) does
   * exactly the same; tests/merge-vectors.json is checked by both.
   */
  function eventKey(h) { return h.id || ((h.at || '') + '|' + (h.d || '') + '|' + (h.ok ? 1 : 0)); }
  function eventTime(h) { return h.at || h.d || ''; }
  function tieKey(e) { return String(e.reps || 0).padStart(9, '0') + '|' + (e.due || '') + '|' + (e.box || 0); }

  function mergeEntry(a, b) {
    var ua = a.updated || '', ub = b.updated || '';
    var winner = ub > ua ? b : ua > ub ? a : (tieKey(b) > tieKey(a) ? b : a);
    var out = Object.assign({}, winner);
    var seen = {}, hist = [];
    (a.history || []).concat(b.history || []).forEach(function (h) {
      var k = eventKey(h);
      if (!seen[k]) { seen[k] = true; hist.push(h); }
    });
    hist.sort(function (x, y) {
      var tx = eventTime(x), ty = eventTime(y);
      if (tx !== ty) return tx < ty ? -1 : 1;
      var kx = eventKey(x), ky = eventKey(y);
      return kx < ky ? -1 : kx > ky ? 1 : 0;
    });
    out.history = hist;
    // Unique events give a lower bound; older imports can lack history.
    out.reps = Math.max(hist.length, a.reps || 0, b.reps || 0);
    var misses = hist.filter(function (h) { return h.ok === false; }).length;
    out.lapses = Math.max(misses, a.lapses || 0, b.lapses || 0);
    out.updated = ua > ub ? ua : ub;
    var la = a.lastReview || '', lb = b.lastReview || '';
    out.lastReview = (la > lb ? la : lb) || null;
    return out;
  }

  function mergeEntries(existing, incoming) {
    var byId = new Map();
    existing.forEach(function (e) { byId.set(e.id, e); });
    var added = 0, updated = 0, kept = 0;
    var toWrite = [];
    incoming.forEach(function (e) {
      var cur = byId.get(e.id);
      if (!cur) { byId.set(e.id, e); toWrite.push(e); added++; }
      else if ((e.updated || '') > (cur.updated || '')) { byId.set(e.id, e); toWrite.push(e); updated++; }
      else kept++;
    });
    return { entries: Array.from(byId.values()), toWrite: toWrite, added: added, updated: updated, kept: kept };
  }

  return {
    BACKUP_FORMAT: BACKUP_FORMAT, DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    todayStr: todayStr, addDays: addDays, isDateStr: isDateStr,
    parseIntervals: parseIntervals, normalizeSettings: normalizeSettings,
    newEntry: newEntry, normalizeEntry: normalizeEntry,
    isDue: isDue, buildQueue: buildQueue, answer: answer, resetProgress: resetProgress, stats: stats,
    escapeHtml: escapeHtml, textToHtml: textToHtml, contextHtml: contextHtml, cardFaces: cardFaces,
    toAnkiTSV: toAnkiTSV, toBackup: toBackup, parseBackup: parseBackup, mergeEntries: mergeEntries, mergeEntry: mergeEntry
  };
});
