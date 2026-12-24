/* Account and sync through the real UI: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e-sync.js (needs php) */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const { chromium, devices } = require('playwright');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
let passed = 0, failed = 0;
function check(name, ok) { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name); } }

(async function () {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(root, p);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + web.address().port + '/';
  const db = path.join(os.tmpdir(), 'lx-e2e-sync-' + process.pid + '.sqlite');
  const port = 9300 + Math.floor(Math.random() * 400);
  const php = spawn('php', ['-S', '127.0.0.1:' + port, path.join(root, 'server/tests/router.php')], { env: Object.assign({}, process.env, { LEXIBOX_TEST_DB: db }), stdio: 'ignore' });
  const api = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(api + '/index.php?r=ping'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } }
  const browser = await chromium.launch();
  const errors = [];
  async function open() {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.addInitScript((u) => { window.__srv = u; Object.defineProperty(window, 'LEXIBOX_SERVER', { get() { return window.__srv; }, set() {} }); }, api);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept('secret-pass-1'));
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('x', '1'));
    await page.waitForFunction(() => document.getElementById('tour-title') !== null);
    await page.waitForSelector('#intro-dialog[open]');
    await page.evaluate(() => document.getElementById('intro-dialog').close());
    return page;
  }
  async function signIn(page, mode) {
    await page.evaluate(() => { document.querySelector('.tabs button[data-tab=settings]').click(); });
    await page.click('#acc-open');
    await page.click(mode === 'register' ? '#acc-tab-up' : '#acc-tab-in');
    await page.fill('#acc-email', 'ui@example.com');
    await page.fill('#acc-pass', 'secret-pass-1');
    await page.click('#acc-submit');
    await page.waitForFunction(() => !document.getElementById('acc-in').hidden, null, { timeout: 15000 });
  }
  try {
    const A = await open(), B = await open();
    check('the home page invites you to sign in', await A.isVisible('#acc-promo'));
    await A.click('#promo-go');
    await A.waitForSelector('#acc-dialog[open]');
    await A.fill('#acc-email', 'a@b.co'); await A.fill('#acc-pass', 'secret-pass-1');
    await A.evaluate(() => { window.__srv = 'http://127.0.0.1:1'; });
    await A.click('#acc-submit');
    await A.waitForFunction(() => !document.getElementById('acc-err').hidden && /reach/i.test(document.getElementById('acc-err').textContent), null, { timeout: 10000 });
    check('a wrong server shows a clear error inside the form', true);
    await A.evaluate(() => { window.__srv = ''; });
    await A.evaluate(() => { document.getElementById('acc-dialog').close(); });
    await A.click('#promo-x');
    check('the invitation can be dismissed', await A.isHidden('#acc-promo'));
    await A.waitForFunction(async () => (await Store.getKV('promoDismissed')) === true);
    await A.reload();
    await A.waitForFunction(() => !document.getElementById('q').disabled || true);
    await A.waitForTimeout(800);
    check('and stays dismissed after a reload', await A.isHidden('#acc-promo'));
    await A.evaluate((u) => { window.__srv = u; }, api);
    await A.evaluate(() => Store.putEntry({ id: 'ui1', word: 'zebra', box: 1, due: '2026-01-01', reps: 0, lapses: 0, learned: false, fsrs: null, lastReview: null, created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z', history: [], context: '', definition: '' }));
    await signIn(A, 'register');
    check('register works and shows the account', (await A.textContent('#acc-who')) === 'ui@example.com' && (await A.textContent('#acc-avatar')) === 'U');
    await A.waitForFunction(() => /Pro/.test(document.getElementById('acc-status').textContent), null, { timeout: 10000 });
    check('a Free account is told that sync needs Pro, without a pop-up', !(await A.evaluate(() => document.getElementById('plan-dialog').open)));
    await A.click('#acc-upgrade');
    check('the plans show Free, Pro and Max (coming soon)', /Free/.test(await A.textContent('#plan-free')) && /Pro/.test(await A.textContent('#plan-pro')) && /Coming soon/.test(await A.textContent('#plan-max')));
    await A.waitForFunction(() => document.getElementById('pd-price').textContent === '49,000', null, { timeout: 10000 });
    check('the Pro price comes from the server', true);
    await A.click('#pd-year');
    check('the yearly price is shown', (await A.textContent('#pd-price')) === '490,000' && /save/.test(await A.textContent('#pd-save')));
    check('payment is disabled until the owner sets the merchant id', await A.isDisabled('#pd-pay'));
    await A.click('#pd-check');
    await A.waitForFunction(() => !document.getElementById('pd-msg').hidden, null, { timeout: 10000 });
    check('checking before paying says no payment was found', /No payment/.test(await A.textContent('#pd-msg')));
    await fetch(api + '/index.php?r=grant', { method: 'POST', body: JSON.stringify({ key: 'test-key', email: 'ui@example.com', plan: 'pro', days: 30 }) });
    await A.click('#pd-check');
    await A.waitForFunction(() => !document.getElementById('plan-dialog').open, null, { timeout: 10000 });
    await A.waitForFunction(() => document.getElementById('acc-plan').textContent === 'Pro', null, { timeout: 10000 });
    check('after paying, the Pro plan shows in the account', true);
    await signIn(B, 'login');
    await B.evaluate(() => document.querySelector('.tabs button[data-tab=notebook]').click());
    await B.waitForFunction(() => document.getElementById('tab-notebook').innerText.includes('1 card'), null, { timeout: 10000 }).catch(async (e) => { console.log(await B.evaluate(async () => JSON.stringify({ n: (await Store.getEntries()).length, st: document.getElementById('acc-status').textContent, last: document.getElementById('acc-last').textContent, nb: document.getElementById('tab-notebook').innerText.slice(0, 200) }))); throw e; });
    check('device B sees the card from device A without reloading', true);

    await B.reload(); await B.waitForFunction(() => !document.getElementById('acc-in').hidden, null, { timeout: 10000 });
    check('the sign-in survives a reload', true);
    await B.evaluate(() => document.querySelector('.tabs button[data-tab=settings]').click());
    await B.click('#acc-logout');
    await B.waitForFunction(() => !document.getElementById('acc-out').hidden, null, { timeout: 10000 });
    check('sign out returns to the sign-in form', true);
    check('no page errors', errors.length === 0);
    if (errors.length) console.log(errors);
  } catch (e) { failed++; console.log('  FAIL ' + e.message); }
  await browser.close(); php.kill(); web.close();
  try { fs.unlinkSync(db); } catch (e) { /* ignore */ }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
