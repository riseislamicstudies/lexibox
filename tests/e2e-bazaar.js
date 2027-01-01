/* Buying inside the Android app (Cafe Bazaar), with a pretend native bridge and a pretend Bazaar server:
   NODE_PATH=/opt/npm-tools/node_modules node tests/e2e-bazaar.js   (needs php; SHOTS=dir saves screenshots) */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const { chromium, devices } = require('playwright');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
let passed = 0, failed = 0;
function check(name, ok) { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name); } }

// What MainActivity.kt gives the page. Bazaar's own memory of unused purchases is kept in localStorage.
function fakeBazaar() {
  const owned = () => JSON.parse(localStorage.getItem('fakeBazaar') || '[]');
  const keep = (l) => localStorage.setItem('fakeBazaar', JSON.stringify(l));
  const send = (id, data) => setTimeout(() => window.__lexiboxBazaar(JSON.stringify(Object.assign({ id, status: 'ok' }, data))), 20);
  window.__bz = { bought: [], consumed: [], next: 'ok' };
  window.LexiBoxNative = {
    takePending: () => '', clipboardText: () => '', openUrl: (u) => { window.__opened = u; }, saveText: () => {},
    bazaarPrices: (id, skus) => send(id, { prices: Object.fromEntries(skus.split(',').map((s) => [s, s.endsWith('year') ? '4,900,000 ریال' : '490,000 ریال'])) }),
    bazaarPurchases: (id) => send(id, { purchases: owned() }),
    bazaarConsume: (id, token) => { window.__bz.consumed.push(token); keep(owned().filter((p) => p.token !== token)); send(id, {}); },
    bazaarBuy: (id, sku) => {
      if (window.__bz.next === 'cancel') return send(id, { status: 'cancel' });
      const p = { sku, token: 'good-' + sku + '-' + Date.now() };
      window.__bz.bought.push(sku); keep(owned().concat(p)); send(id, { purchase: p });
    }
  };
}

(async function () {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-bz-'));
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(root, p);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const port = 9900 + Math.floor(Math.random() * 40);
  const php = spawn('php', ['-S', '127.0.0.1:' + port, path.join(root, 'server/tests/router.php')], {
    env: Object.assign({}, process.env, { LEXIBOX_TEST_DB: path.join(tmp, 'db.sqlite'), LEXIBOX_TEST_BAZAAR: '1' }), stdio: 'ignore' });
  const api = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(api + '/index.php?r=ping'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } }
  const browser = await chromium.launch();
  const errors = [];
  try {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.addInitScript((u) => { Object.defineProperty(window, 'LEXIBOX_SERVER', { get() { return u; }, set() {} }); }, api);
    await page.addInitScript(fakeBazaar);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + web.address().port + '/');
    await page.waitForSelector('#intro-dialog[open]');
    await page.click('#in-body button[data-lang=en]');
    await page.click('#intro-dialog button:text-is("Skip")').catch(() => {});
    await page.evaluate(() => document.getElementById('intro-dialog').close());
    await page.click('.tabs button[data-tab=settings]');
    await page.click('#acc-open');
    await page.click('#acc-tab-up');
    await page.fill('#acc-email', 'bazaar@example.com'); await page.fill('#acc-pass', 'long-password-1');
    await page.click('#acc-submit');
    await page.waitForSelector('#acc-upgrade', { state: 'visible', timeout: 10000 });
    await page.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); });
    await page.click('#acc-upgrade');
    await page.waitForFunction(() => /Cafe Bazaar/.test(document.getElementById('pd-pay').textContent) && !document.getElementById('pd-pay').disabled, null, { timeout: 10000 });
    check('the plan screen offers Cafe Bazaar with its own price', /490,000/.test(await page.textContent('#pd-price')));
    check('Zarinpal is not mentioned in the Android app', !/Zarinpal/.test(await page.innerText('#plan-dialog')));
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'bazaar-plans.png') });

    await page.evaluate(() => { window.__bz.next = 'cancel'; });
    await page.click('#pd-pay'); await page.waitForTimeout(400);
    check('closing the payment screen changes nothing', await page.evaluate(() => document.getElementById('plan-dialog').open && window.__bz.consumed.length === 0));

    await page.evaluate(() => { window.__bz.next = 'ok'; });
    await page.click('#pd-pay');
    await page.waitForFunction(() => !document.getElementById('plan-dialog').open, null, { timeout: 10000 });
    const done = await page.evaluate(() => ({ b: window.__bz.bought, c: window.__bz.consumed.length, left: localStorage.getItem('fakeBazaar') }));
    check('a purchase activates Pro and is used up', done.b[0] === 'lexibox_pro_month' && done.c === 1 && done.left === '[]');

    // paid, but the app was closed before the server heard of it
    await page.evaluate(() => localStorage.setItem('fakeBazaar', JSON.stringify([{ sku: 'lexibox_pro_year', token: 'good-lost-one' }])));
    await page.reload();
    await page.waitForFunction(() => localStorage.getItem('fakeBazaar') === '[]', null, { timeout: 15000 });
    check('an unfinished purchase is given at the next start', true);

    await page.evaluate(() => localStorage.setItem('fakeBazaar', JSON.stringify([{ sku: 'lexibox_pro_year', token: 'fake-forged-one' }])));
    await page.reload(); await page.waitForTimeout(1500);
    check('a purchase the server rejects is not used up', await page.evaluate(() => /fake-forged-one/.test(localStorage.getItem('fakeBazaar'))));
    check('no page errors', errors.length === 0);
    if (errors.length) console.log(errors);
  } catch (e) { failed++; console.log('  FAIL ' + e.message); }
  await browser.close(); php.kill(); web.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
