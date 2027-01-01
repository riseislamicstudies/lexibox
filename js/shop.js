/*!
 * shop.js - the first-start screens (language, level, account, review method) and the store of
 * dictionaries and books offered by the server. Everything it needs from the app comes in through init().
 */
(function (root) {
  'use strict';

  var app = null, bazaarPrices = null, catalog = null, kind = '', installed = {}, busy = false, waitingPayment = false;
  var LEVELS = { any: 'Every level', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(text, cls, onClick) {
    var b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  /* ---------------------------------------------------------------- level */

  var level = '';
  function myLevel() { var a = app.sync.account(); return (a && a.level) || level; }
  function setLevel(v) {
    level = v;
    $('set-level').value = v;
    app.Store.setKV('level', v).catch(function () { /* not fatal */ });
    if (v) app.sync.setLevel(v).catch(function () { /* sent again after the next sign in */ });
  }
  // After signing in: a level chosen on this device goes to the account, or the account's level comes here.
  function signedIn() {
    var a = app.sync.account();
    if (!a) return;
    if (a.level && !level) { level = a.level; $('set-level').value = level; app.Store.setKV('level', level).catch(function () { /* not fatal */ }); }
    else if (level && a.level !== level) app.sync.setLevel(level).catch(function () { /* not fatal */ });
    if ($('intro-dialog').open && step === 2) { step = 3; renderIntro(); }
    if ($('shop-dialog').open) load();
  }

  /* ---------------------------------------------------------------- first start */

  var step = 0, STEPS = 5;

  function renderIntro() {
    var title = $('in-title'), text = $('in-text'), body = $('in-body');
    body.textContent = '';
    $('in-dots').innerHTML = new Array(STEPS + 1).join('<i></i>');
    $('in-dots').children[step].className = 'on';
    function next() { step++; renderIntro(); }
    function pick(label, sub, on, fn) {
      var b = el('button', 'pick' + (on ? ' on' : ''));
      b.type = 'button';
      b.appendChild(el('b', null, label));
      if (sub) b.appendChild(el('small', null, sub));
      b.addEventListener('click', fn);
      body.appendChild(b);
      return b;
    }
    text.hidden = false;
    if (step === 0) {             // written in both languages, never translated
      title.setAttribute('data-noi18n', ''); text.setAttribute('data-noi18n', ''); body.setAttribute('data-noi18n', '');
      title.textContent = 'خوش آمدید · Welcome';
      text.textContent = 'زبان برنامه را انتخاب کنید · Choose the app language';
      pick('فارسی', 'پیشنهاد برای سطح مبتدی', I18N.lang === 'fa', function () { I18N.set('fa'); $('set-lang').value = 'fa'; next(); }).dataset.lang = 'fa';
      pick('English', 'The whole app in English', false, function () { I18N.set('en'); $('set-lang').value = 'en'; next(); }).dataset.lang = 'en';
      return;
    }
    title.removeAttribute('data-noi18n'); text.removeAttribute('data-noi18n'); body.removeAttribute('data-noi18n');
    if (step === 1) {
      title.textContent = 'What is your English level?';
      text.textContent = 'We suggest dictionaries and books that fit you. You can change it later.';
      [['beginner', 'Beginner', 'A1-A2: I know basic words and short sentences'], ['intermediate', 'Intermediate', 'B1-B2: I can read simple texts'], ['advanced', 'Advanced', 'C1-C2: I read real books and articles']].forEach(function (l) {
        pick(l[1], l[2], myLevel() === l[0], function () { setLevel(l[0]); next(); }).dataset.level = l[0];
      });
      body.appendChild(button('Skip', 'link', next));
    } else if (step === 2) {
      var a = app.sync.account();
      title.textContent = 'Create a free account';
      if (a) {
        text.textContent = 'You are signed in.';
        body.appendChild(button('Continue', 'primary', next));
      } else {
        text.textContent = 'With an account you get the free dictionaries and books. You can also use the app without one, with your own files.';
        var up = button('Create a free account', 'primary', function () { app.openAccountDialog('up'); }); up.id = 'in-signup';
        var inn = button('I already have an account', '', function () { app.openAccountDialog('in'); }); inn.id = 'in-signin';
        var guest = button('Continue without an account', 'link', next); guest.id = 'in-guest';
        body.appendChild(up); body.appendChild(inn); body.appendChild(guest);
      }
    } else if (step === 3) {
      title.textContent = 'How do you want to review?';
      text.textContent = 'Pick one now. You can change it any time in Settings.';
      var box = el('div');
      box.innerHTML = app.modeCards;                 // static text from app.js
      body.appendChild(box);
      app.markModes(box, app.scheduler());
      Array.prototype.forEach.call(box.querySelectorAll('.mode'), function (b) {
        b.addEventListener('click', function () { app.setScheduler(b.getAttribute('data-mode')); app.markModes(box, b.getAttribute('data-mode')); });
      });
      var go = button('Continue', 'primary', next); go.id = 'in-continue';
      body.appendChild(go);
    } else {
      var signed = !!app.sync.account();
      title.textContent = 'You are ready';
      text.textContent = signed ? 'Choose your first dictionary and book in the store.' : 'Add your own dictionary file, or create an account later to get the free ones.';
      if (signed) { var s = button('Open the store', 'primary', function () { finishIntro(); open(); }); s.id = 'in-store'; body.appendChild(s); }
      var start = button('Start', signed ? '' : 'primary', finishIntro); start.id = 'in-start';
      body.appendChild(start);
      body.appendChild(button('Show me how it works', 'link', function () { finishIntro(); app.openTour(); }));
    }
  }

  function openIntro() {
    step = 0;
    renderIntro();
    $('intro-dialog').showModal();
  }
  function finishIntro() {
    app.Store.setKV('introDone', true).catch(function () { /* not fatal */ });
    if ($('intro-dialog').open) $('intro-dialog').close();
  }

  /* ---------------------------------------------------------------- store */

  function saveInstalled() { return app.Store.setKV('storeInstalled', installed).catch(function () { /* not fatal */ }); }
  // The id of the dictionary or book this item became on this device, if it is still there.
  function localId(item) {
    var x = installed[item.id];
    if (!x) return null;
    return (item.type === 'dict' ? app.hasDict(x) : app.hasBook(x)) ? x : null;
  }
  function msg(t) { $('sh-msg').textContent = t || ''; $('sh-msg').hidden = !t; }
  function money(n) { return Number(n).toLocaleString('en-US'); }

  function card(item) {
    var c = el('div', 'shop-card');
    c.dataset.item = item.id;
    c.appendChild(el('div', 'shop-name', item.title));
    var meta = el('div', 'shop-meta');
    meta.appendChild(el('span', 'pill', item.type === 'dict' ? 'Dictionary' : 'Book'));
    meta.appendChild(el('span', 'pill', LEVELS[item.level] || 'Every level'));
    var size = el('span', null, app.fmtSize(item.files.reduce(function (n, f) { return n + f.size; }, 0))); size.dir = 'ltr'; meta.appendChild(size);
    meta.appendChild(el('span', item.price ? null : 'pill pro', item.price ? (item.owned ? 'Downloaded' : money(item.price) + ' Toman') : 'Free'));
    if (item.price && item.owned) meta.lastChild.textContent = '✓';
    c.appendChild(meta);
    if (item.description) c.appendChild(el('p', 'shop-desc', item.description));
    var have = localId(item), b;
    if (have) b = button(item.type === 'dict' ? 'Use' : 'Read now', '', function () { use(item, have); });
    else if (!app.sync.account()) b = button('Create a free account to download', 'primary', function () { app.openAccountDialog('up'); });
    else if (item.price && !item.owned && root.Bazaar.available()) {
      var shown = bazaarPrices && bazaarPrices[root.Bazaar.product.item(item.id)];
      b = button(shown ? 'Buy · ' + shown : !catalog.bazaar ? 'Payments open soon' : bazaarPrices ? 'Not available yet' : 'Loading…', 'primary', function () { buy(item); });
      b.disabled = !shown;
      if (shown) meta.lastChild.textContent = shown;
    } else if (item.price && !item.owned) {
      b = button('Buy · ' + money(item.price) + ' Toman', 'primary', function () { buy(item); });
      if (!catalog.payments) { b.disabled = true; b.textContent = catalog.bazaar ? 'Buy in the Android app' : 'Payments open soon'; }
    } else b = button('Download', 'primary', function () { download(item); });
    b.classList.add('shop-go');
    c.appendChild(b);
    return c;
  }

  function render() {
    var list = $('sh-list');
    list.textContent = '';
    $('sh-check').hidden = !waitingPayment;
    if (!catalog) return;
    var items = catalog.items.filter(function (i) { return !kind || i.type === kind; });
    if (!items.length) { list.appendChild(el('p', 'hint', 'The store is empty for now.')); return; }
    var mine = myLevel();
    var best = mine ? items.filter(function (i) { return i.level === mine; }) : [];
    var rest = items.filter(function (i) { return best.indexOf(i) < 0; });
    if (best.length) {
      list.appendChild(el('h4', null, 'Recommended for your level'));
      best.forEach(function (i) { list.appendChild(card(i)); });
      if (rest.length) list.appendChild(el('h4', null, 'More'));
    }
    rest.forEach(function (i) { list.appendChild(card(i)); });
  }

  function load() {
    msg(catalog ? '' : 'Loading…');
    return app.sync.request('catalog', {}, root.LEXIBOX_SERVER).then(function (c) {
      catalog = c;
      msg('');
      app.Store.setKV('catalog', c).catch(function () { /* not fatal */ });
      render();
      loadPrices();
    }, function (e) {
      return app.Store.getKV('catalog').catch(function () { return null; }).then(function (c) {
        catalog = catalog || c;
        msg(e.network && catalog ? 'You are offline. Showing the last list.' : 'Could not load the store. Check your connection.');
        render();
      });
    });
  }

  function loadPrices() {
    if (!root.Bazaar.available() || !catalog.bazaar) return;
    var skus = catalog.items.filter(function (i) { return i.price && !i.owned; }).map(function (i) { return root.Bazaar.product.item(i.id); });
    if (!skus.length) return;
    root.Bazaar.prices(skus).then(function (p) { bazaarPrices = p; render(); }, function (e) { bazaarPrices = {}; msg(e.message); render(); });
  }

  function open() {
    if (!$('shop-dialog').open) $('shop-dialog').showModal();
    render();
    load();
  }

  function use(item, id) {
    $('shop-dialog').close();
    if (item.type === 'dict') app.useDictionary(id); else app.openBook(id);
  }

  function buy(item) {
    msg('');
    if (root.Bazaar.available()) {
      root.Bazaar.buy(app.sync, root.Bazaar.product.item(item.id)).then(function (r) { if (r) return load(); }, function (e) { msg(e.message); });
      return;
    }
    app.sync.request('buy', { item: item.id }).then(function (r) {
      waitingPayment = true;
      app.openExternal(r.url);
      msg('The payment page opened in your browser. When you are done, come back here.');
      render();
    }).catch(function (e) { msg(e.message); });
  }

  function checkPayment() {
    return root.Bazaar.restore(app.sync).catch(function (e) { msg(e.message); }).then(load).then(function () {
      if (catalog && !catalog.items.some(function (i) { return i.price && i.owned && !localId(i); })) msg('No payment found yet. If you just paid, wait a few seconds and try again.');
      else waitingPayment = false;
      render();
    });
  }

  function download(item) {
    if (busy) return;
    busy = true;
    var total = item.files.reduce(function (n, f) { return n + f.size; }, 0) || 1;
    var done = 0, blobs = [];
    app.showProgress('Downloading', item.title, 0);
    var chain = Promise.resolve();
    item.files.forEach(function (f, n) {
      chain = chain.then(function () {
        return app.sync.download(item.id, n, function (got) { app.showProgress('Downloading', item.title, Math.min(1, (done + got) / total)); })
          .then(function (blob) { done += f.size; blobs.push({ blob: blob, name: f.name, lastModified: 0, source: 'store' }); });
      });
    });
    chain.then(function () {
      app.hideProgress();
      $('shop-dialog').close();
      return (item.type === 'dict' ? app.installDictionary(blobs) : app.installBook(blobs[0], item.title, 'store:' + item.id)).then(function (id) {
        if (!id) return;
        installed[item.id] = id;
        return saveInstalled();
      });
    }).catch(function (e) {
      app.hideProgress();
      msg(e.message);
      app.toast(e.message || 'Could not open this file.', 6000, true);
    }).then(function () { busy = false; });
  }

  /* ---------------------------------------------------------------- start */

  function init(deps) {
    app = deps;
    Array.prototype.forEach.call(document.querySelectorAll('#shop-dialog [data-kind]'), function (b) {
      b.addEventListener('click', function () {
        kind = b.getAttribute('data-kind');
        Array.prototype.forEach.call(b.parentNode.children, function (x) { x.classList.toggle('on', x === b); });
        render();
      });
    });
    ['btn-store', 'set-store', 'empty-store'].forEach(function (id) { $(id).addEventListener('click', open); });
    $('sh-close').addEventListener('click', function () { $('shop-dialog').close(); });
    $('sh-check').addEventListener('click', checkPayment);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && waitingPayment && $('shop-dialog').open) load(); });
    // closing in any way counts as done: it is not forced on anyone twice
    $('intro-dialog').addEventListener('close', function () { app.Store.setKV('introDone', true).catch(function () { /* not fatal */ }); });
    $('set-lang').value = I18N.lang;
    $('set-lang').addEventListener('change', function () { I18N.set(this.value); });
    $('set-level').addEventListener('change', function () { setLevel(this.value); });
    return Promise.all([app.Store.getKV('level'), app.Store.getKV('storeInstalled'), app.Store.getKV('introDone')]).then(function (v) {
      level = v[0] || '';
      installed = v[1] || {};
      $('set-level').value = myLevel() || '';
      if (!v[2]) openIntro();
    });
  }

  root.Shop = { init: init, open: open, signedIn: signedIn };
})(typeof self !== 'undefined' ? self : this);
