/* The study tools in a phone-sized browser: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e-features.js */
'use strict';
const path = require('path'), fs = require('fs'), http = require('http');
const { chromium, devices } = require('playwright');
const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
function check(name, ok, extra) { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + ' ' + (extra || '')); } }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

(async function () {
  const site = http.createServer((q, r) => {
    let f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (f.endsWith(path.sep) || f.endsWith('/')) f += 'index.html';
    fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); r.end(d); });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + site.address().port + '/';
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/r=plans/, (r) => r.fulfill({ json: { payments: true, ai: false, discounts: {}, prices: { pro: { month: 49000, year: 490000 } } } }));
  const shot = (n) => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }) : null;
  const closeAll = () => page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  try {
    // a link from the browser extension
    await page.goto(base + '#lxword=harbour&sentence=The+harbour+is+calm.&source=https%3A%2F%2Fexample.com%2Fa');
    await page.waitForFunction(() => window.LX);
    await page.waitForTimeout(800);
    await closeAll();
    await page.waitForFunction(() => document.getElementById('card-dialog').open, null, { timeout: 5000 });
    check('a word sent by the extension opens a new card with its sentence', (await page.inputValue('#cd-word')) === 'harbour' && (await page.inputValue('#cd-ctx')) === 'The harbour is calm.');
    await closeAll();

    await page.setInputFiles('#file-doc', path.join(__dirname, 'rc', 'test.pdf'));
    await page.waitForFunction(() => document.body.classList.contains('reading'), null, { timeout: 30000 });
    check('a text PDF opens in the reader', (await page.textContent('#rd-flow')).trim().length > 10);
    await shot('pdf');
    check('the bookmark and notes buttons are in the reader', await page.isVisible('#rp-marks'));

    await page.evaluate(() => I18N.set('fa'));
    await page.evaluate(() => { document.body.classList.remove('reading'); });
    await page.waitForTimeout(300);
    const body = await page.evaluate(() => document.body.textContent);
    check('panels built before a language change are translated', body.includes('بازیابی محلی') && !body.includes('Local recovery'));

    await page.evaluate(() => LX.openPlanDialog());
    await page.waitForFunction(() => document.getElementById('pd-price').textContent === '49,000');
    check('Max is shown as coming soon until it can be bought', await page.isVisible('#max-soon') && await page.isDisabled('#max-pay'));
    await closeAll();

    await page.evaluate(() => Tutor.open('harbour', 'The harbour is calm.'));
    await page.waitForFunction(() => /به‌زودی فعال/.test((document.querySelector('dialog.studio[open]') || {}).textContent || ''), null, { timeout: 5000 });
    check('the AI tutor says it is coming soon', true);
    await shot('tutor');
    check('no page errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check(e.message.split('\n')[0], false); }
  await browser.close();
  site.close();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
