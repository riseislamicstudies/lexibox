/*!
 * bazaar.js - Cafe Bazaar in-app purchase (the Android app only).
 * A purchase is: buy in Bazaar, let our server check it, and only then use it up ("consume").
 * If anything fails on the way, restore() finds the purchase again, so paid money is never lost.
 */
(function (root) {
  'use strict';

  var waiting = {}, seq = 0, running = null;

  function native() { var n = root.LexiBoxNative; return n && n.bazaarBuy ? n : null; }
  root.__lexiboxBazaar = function (text) {
    var r;
    try { r = JSON.parse(text); } catch (e) { return; }
    var w = waiting[r.id];
    if (w) { delete waiting[r.id]; w(r); }
  };

  function ask(method, args) {
    var n = native();
    if (!n) return Promise.reject(new Error('Cafe Bazaar is not available here.'));
    return new Promise(function (resolve, reject) {
      var id = 'b' + (++seq);
      waiting[id] = function (r) {
        if (r.status !== 'error') return resolve(r);
        var e = new Error(r.error === 'BazaarNotFoundException' ? 'Install Cafe Bazaar to buy.'
          : r.error === 'BazaarNotSupportedException' ? 'Update Cafe Bazaar to buy.'
          : 'Cafe Bazaar could not finish this. Open Bazaar, sign in there and try again.');
        e.detail = r.message;
        reject(e);
      };
      n[method].apply(n, [id].concat(args));
    });
  }

  var product = {
    plan: function (plan, period) { return 'lexibox_' + plan + '_' + period; },
    item: function (id) { return 'lexibox_item_' + id; }
  };

  // Our server checks the purchase and records it; then Bazaar may forget it.
  function redeem(sync, purchase) {
    return sync.request('bazaar', { sku: purchase.sku, token: purchase.token }).then(function (r) {
      return ask('bazaarConsume', [purchase.token]).catch(function () { /* consumed at the next restore */ }).then(function () { return r; });
    });
  }

  // Resolves with null when the customer closed Bazaar's payment screen.
  function buy(sync, sku) {
    return ask('bazaarBuy', [sku]).then(function (r) {
      return r.status === 'cancel' ? null : redeem(sync, r.purchase);
    }, function (e) {
      // Bazaar refuses to sell what is paid for but not used up yet: finish that one instead.
      return restore(sync).then(function (n) { if (n) return { ok: true }; throw e; }, function () { throw e; });
    });
  }

  // Gives purchases that were paid but never reached the server. Resolves with how many were given.
  function restore(sync) {
    if (!native() || !sync || !sync.account()) return Promise.resolve(0);
    if (running) return running;
    running = ask('bazaarPurchases', []).then(function (r) {
      var given = 0, failed = null;
      return (r.purchases || []).reduce(function (chain, p) {
        return chain.then(function () {
          return redeem(sync, p).then(function () { given++; }, function (e) { failed = e; });
        });
      }, Promise.resolve()).then(function () {
        if (!given && failed) throw failed;
        return given;
      });
    });
    var done = function () { running = null; };
    running.then(done, done);
    return running;
  }

  function prices(skus) { return ask('bazaarPrices', [skus.join(',')]).then(function (r) { return r.prices || {}; }); }

  root.Bazaar = { available: function () { return !!native(); }, buy: buy, restore: restore, prices: prices, product: product };
})(typeof self !== 'undefined' ? self : this);
