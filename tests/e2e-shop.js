/* First start, Persian interface, store (free and paid) through the real UI and admin panel:
   NODE_PATH=/opt/npm-tools/node_modules node tests/e2e-shop.js   (needs php; SHOTS=dir saves screenshots) */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const { chromium, devices } = require('playwright');
const { buildMdx } = require('./build-mdx.js');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
let passed = 0, failed = 0;
function check(name, ok) { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name); } }

(async function () {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-shop-'));
  const lib = path.join(tmp, 'library'), src = path.join(tmp, 'src'); fs.mkdirSync(lib); fs.mkdirSync(src);
  fs.writeFileSync(path.join(src, 'starter.mdx'), buildMdx([{ key: 'apple', text: '<b>apple</b> a round fruit' }], { version: 2, title: 'Starter Dictionary' }));
  fs.writeFileSync(path.join(src, 'pro.mdx'), buildMdx([{ key: 'zebra', text: 'a striped animal' }], { version: 2, title: 'Big Dictionary' }));
  fs.writeFileSync(path.join(src, 'story.md'), '# The River\n\nA small boat moved slowly down the river in the early morning.\n');
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(root, p);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + web.address().port + '/';
  const port = 9950 + Math.floor(Math.random() * 40);
  const php = spawn('php', ['-S', '127.0.0.1:' + port, path.join(root, 'server/tests/router.php')], {
    env: Object.assign({}, process.env, { LEXIBOX_TEST_DB: path.join(tmp, 'db.sqlite'), LEXIBOX_TEST_LIB: lib, LEXIBOX_TEST_PAY: '1' }), stdio: 'ignore' });
  const api = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(api + '/index.php?r=ping'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } }
  const browser = await chromium.launch();
  const errors = [];
  const shot = (page, n) => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }) : null;
  try {
    /* ---- the owner adds items in the admin panel */
    const admin = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
    admin.on('pageerror', (e) => errors.push(e.message));
    const press = async (label) => { await Promise.all([admin.waitForNavigation(), admin.click('button:text-is("' + label + '")')]); };
    await admin.goto(api + '/admin/');
    await admin.fill('input[name=password]', 'test-key'); await press('ورود');
    const add = async (file, title, level, price) => {
      await admin.goto(api + '/admin/?p=store');
      await admin.setInputFiles('input[type=file]', path.join(src, file)); await press('آپلود');
      if (!admin.url().includes('p=store')) throw new Error('upload did not finish');
      await admin.selectOption('select[name=file]', file);
      await admin.fill('input[name=title]', title); await admin.selectOption('select[name=level]', level); await admin.fill('input[name=price]', String(price));
      await press('افزودن');
    };
    await add('starter.mdx', 'Starter Dictionary', 'beginner', 0);
    await add('pro.mdx', 'Big Dictionary', 'advanced', 90000);
    await add('story.md', 'The River', 'beginner', 0);
    check('the admin uploads files and puts them in the store', (await admin.locator('a[href^="?p=item"]').count()) === 3);
    await shot(admin, 'a-store');

    /* ---- a new user */
    const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.addInitScript((u) => {
      Object.defineProperty(window, 'LEXIBOX_SERVER', { get() { return u; }, set() {} });
      window.open = (url) => { window.__opened = url; return null; };
    }, api);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.waitForSelector('#intro-dialog[open]');
    await shot(page, '1-language');
    await page.click('#in-body button[data-lang=fa]');
    check('Persian turns the whole interface right to left', (await page.getAttribute('html', 'dir')) === 'rtl' && /سطح انگلیسی/.test(await page.textContent('#in-title')));
    await shot(page, '2-level');
    await page.click('#in-body button[data-level=beginner]');
    await shot(page, '3-account');

    await page.click('#in-guest'); await page.click('#in-continue'); await page.click('#in-start');
    await page.click('#btn-store');
    await page.waitForSelector('#shop-dialog .shop-card');
    check('a visitor sees the store but must make an account', /حساب رایگان/.test(await page.textContent('#sh-list .shop-card >> nth=0 >> .shop-go')));
    check('the beginner sees beginner items first', /پیشنهاد برای سطح شما/.test(await page.textContent('#sh-list h4 >> nth=0')) && (await page.textContent('#sh-list .shop-name >> nth=0')) === 'Starter Dictionary');
    await page.click('#sh-list .shop-go >> nth=0');
    await page.waitForSelector('#acc-dialog[open]');
    await page.fill('#acc-email', 'new@example.com'); await page.fill('#acc-pass', 'secret-pass-1'); await page.click('#acc-submit');
    await page.waitForFunction(() => /دریافت/.test((document.querySelector('#sh-list .shop-go') || {}).textContent || '') && !document.getElementById('acc-dialog').open, null, { timeout: 15000 });
    check('after the free sign-up the free items can be downloaded', true);
    await shot(page, '4-store');

    const itemButton = (title) => page.locator('.shop-card', { hasText: title }).locator('.shop-go');
    await itemButton('Starter Dictionary').click();
    await page.waitForFunction(() => document.getElementById('dict-title').textContent === 'Starter Dictionary', null, { timeout: 15000 });
    await page.fill('#q', 'apple'); await page.press('#q', 'Enter');
    await page.waitForFunction(() => /round fruit/.test(document.getElementById('entry-view').textContent));
    check('the downloaded dictionary works, its English text left to right', (await page.evaluate(() => getComputedStyle(document.getElementById('entry-view')).direction)) === 'ltr');
    await shot(page, '5-dictionary');

    await page.click('#btn-store');
    await itemButton('The River').click();
    await page.waitForFunction(() => /small boat/.test(document.getElementById('rd-flow').textContent), null, { timeout: 15000 });
    check('the downloaded book opens in the reader', (await page.textContent('#rd-title')) === 'The River');

    await page.evaluate(() => Shop.open());
    await page.waitForSelector('#shop-dialog .shop-card');
    check('a paid item shows its price', /90,000/.test(await itemButton('Big Dictionary').textContent()));
    await itemButton('Big Dictionary').click();
    await page.waitForFunction(() => window.__opened, null, { timeout: 10000 });
    const url = await page.evaluate(() => window.__opened);
    check('buying opens the payment page', /zarinpal\.com\/pg\/StartPay\/T/.test(url));
    const back = await (await fetch(api + '/index.php?r=pay-return&Status=OK&Authority=' + url.split('/').pop())).text();
    check('the gateway return confirms the purchase', /پرداخت موفق/.test(back));
    await page.click('#sh-check');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.shop-card')).some((c) => /Big Dictionary/.test(c.textContent) && c.querySelector('.shop-go').textContent === 'دریافت'), null, { timeout: 10000 });
    await itemButton('Big Dictionary').click();
    await page.waitForFunction(() => document.getElementById('dict-title').textContent === 'Big Dictionary', null, { timeout: 15000 });
    check('the bought dictionary downloads and is used', true);
    await page.evaluate(() => Shop.open());
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.shop-go')).filter((b) => /استفاده|خواندن/.test(b.textContent)).length === 3);
    check('downloaded items are offered to use, not to download again', true);
    await page.click('#sh-close');

    await admin.goto(api + '/admin/?p=users'); await admin.click('a.ltr');
    check('the admin sees the level and what was bought', /سطح: مبتدی/.test(await admin.innerText('body')) && /Big Dictionary\s+خریده/.test(await admin.innerText('body')));

    /* ---- screens in Persian */
    for (const tab of ['review', 'notebook', 'settings']) {
      await page.click('.tabs button[data-tab=' + tab + ']'); await page.waitForTimeout(500); await shot(page, '6-' + tab);
    }
    const left = await page.evaluate(() => Array.from(document.querySelectorAll('#tab-settings h2, #tab-settings button, #tab-notebook h2, #tab-notebook button, .tabs button'))
      .map((e) => e.textContent.trim()).filter((t) => /^[A-Za-z][A-Za-z ,.’'-]+$/.test(t)));
    check('no untranslated headings or buttons on the main screens: ' + left.join(' | '), left.length === 0);
    check('no sideways scrolling in Persian', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.selectOption('#set-lang', 'en');
    check('switching back to English restores the texts', (await page.getAttribute('html', 'dir')) === 'ltr' && (await page.textContent('#account-panel h2')) === 'Account' && (await page.textContent('#btn-wipe')) === 'Delete all my notebook data');
    await page.selectOption('#set-lang', 'fa');
    await page.reload();
    await page.waitForFunction(() => document.getElementById('dict-title').textContent === 'Big Dictionary', null, { timeout: 15000 });
    check('language is remembered and the introduction does not return', (await page.getAttribute('html', 'dir')) === 'rtl' && !(await page.evaluate(() => document.getElementById('intro-dialog').open)));
    check('no page errors', errors.length === 0);
    if (errors.length) console.log(errors);
  } catch (e) { failed++; console.log('  FAIL ' + e.message); }
  await browser.close(); php.kill(); web.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
