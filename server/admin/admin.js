/* LexiBox admin panel: upload with a progress bar (in pieces) and live discount numbers.
   The panel also works without this file, except for uploads above the host's limit. */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- upload */

  var form = document.getElementById('upload');
  if (form && window.FormData && window.XMLHttpRequest) {
    var input = form.querySelector('input[type=file]'), button = form.querySelector('button');
    var box = document.getElementById('up-status'), bar = document.getElementById('up-bar'), text = document.getElementById('up-text');
    var token = form.querySelector('input[name=csrf]').value;
    var PIECE = 1024 * 1024, busy = false;
    input.multiple = true;
    window.addEventListener('beforeunload', function (e) { if (busy) { e.preventDefault(); e.returnValue = ''; } });

    var iso = function (s) { return '\u2066' + s + '\u2069'; };      // keeps English parts readable in Persian text
    var mb = function (n) { return iso((n / 1048576).toFixed(1) + ' MB'); };

    // Sends one piece. done(answer) on success, done(null, message, mayRetry) on failure.
    var send = function (file, offset, last, moved, done) {
      var data = new FormData();
      data.append('csrf', token);
      data.append('action', 'chunk');
      data.append('name', file.name);
      data.append('offset', offset);
      data.append('total', file.size);
      if (last) data.append('last', '1');
      data.append('chunk', file.slice(offset, offset + PIECE), 'piece');
      var x = new XMLHttpRequest();
      x.open('POST', '?p=store');
      x.upload.onprogress = function (e) { if (e.lengthComputable) moved(Math.min(file.size - offset, e.loaded)); };
      x.onload = function () {
        var res = null;
        try { res = JSON.parse(x.responseText); } catch (e) { /* not our answer */ }
        if (res && x.status === 200 && !res.error) done(res);
        else done(null, (res && res.error) || 'سرور جواب درستی نداد (' + x.status + ').', !res || x.status >= 500);
      };
      x.onerror = x.ontimeout = function () { done(null, 'اتصال قطع شد.', true); };
      x.timeout = 180000;
      x.send(data);
    };

    form.addEventListener('submit', function (e) {
      var files = Array.prototype.slice.call(input.files || []);
      if (!files.length) return;
      e.preventDefault();
      busy = true; button.disabled = true; input.disabled = true; box.hidden = false; text.className = 'muted';
      var all = files.reduce(function (n, f) { return n + f.size; }, 0), before = 0, i = 0, tries = 0;

      var show = function (file, sent) {
        var total = Math.min(all, before + sent), pct = all ? Math.floor(total * 100 / all) : 0;
        bar.value = pct * 10;
        text.textContent = pct + '٪ — ' + mb(total) + ' از ' + mb(all) + ' — ' + iso(file.name);
      };
      var fail = function (message) {
        busy = false; button.disabled = false; input.disabled = false;
        text.className = 'msg err';
        text.textContent = message + ' دوباره «آپلود» را بزنید.';
      };
      var next = function (offset) {
        var file = files[i];
        if (!file.size) return fail('فایل «' + file.name + '» خالی است.');
        show(file, offset);
        send(file, offset, i === files.length - 1, function (n) { show(file, offset + n); }, function (res, message, retry) {
          if (!res) {
            if (retry && ++tries <= 4) return setTimeout(function () { next(offset); }, tries * 1500);
            return fail(message);
          }
          // the server says where the file really ends, so a repeated or lost piece fixes itself
          if (res.received !== offset + Math.min(PIECE, file.size - offset) && ++tries > 8) return fail('آپلود کامل نشد.');
          if (res.received === offset + Math.min(PIECE, file.size - offset)) tries = 0;
          if (!res.done) return next(res.received);
          before += file.size;
          if (++i < files.length) return next(0);
          busy = false; bar.value = 1000; text.textContent = 'آپلود کامل شد.';
          location.href = '?p=store';
        });
      };
      next(0);
    });
  }

  /* ---------------------------------------------------------------- discounts */

  Array.prototype.forEach.call(document.querySelectorAll('fieldset.off'), function (set) {
    var period = set.getAttribute('data-period');
    var base = set.form.elements[period], by = set.form.elements['off_by_' + period];
    var pct = set.form.elements['off_percent_' + period], price = set.form.elements['off_price_' + period];
    var note = set.querySelector('.off-note');
    var num = function (n) { return n.toLocaleString('en-US'); };
    var update = function () {
      var b = +base.value, p = 0, f = 0;
      if (by.value === 'percent') {
        p = +pct.value;
        f = p > 0 && p < 100 && b ? Math.round(b * (100 - p) / 100) : 0;
        price.value = f || '';
      } else if (by.value === 'price') {
        f = +price.value;
        p = f > 0 && f < b ? Math.max(1, Math.round((b - f) * 100 / b)) : 0;
        pct.value = p || '';
      }
      note.textContent = p && f ? num(f) + ' تومان به‌جای ' + num(b) + ' (' + p + '٪ تخفیف) — بعد از «ذخیره» اعمال می‌شود' : 'بدون تخفیف';
    };
    pct.addEventListener('input', function () { by.value = 'percent'; update(); });
    price.addEventListener('input', function () { by.value = 'price'; update(); });
    base.addEventListener('input', update);
  });
})();
