/* The admin panel in a phone-sized browser: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e-admin.js (needs php) */
'use strict';
const path = require('path'), os = require('os'), fs = require('fs');
const { spawn } = require('child_process');
const { chromium, devices } = require('playwright');
const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
function check(name, ok) { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name); } }

(async function () {
  const db = path.join(os.tmpdir(), 'lx-e2e-admin-' + process.pid + '.sqlite');
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-e2e-lib-'));
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-e2e-src-'));
  const big = Buffer.alloc(3.5 * 1024 * 1024);
  for (let i = 0; i < big.length; i += 4) big.writeUInt32LE(i, i);
  fs.writeFileSync(path.join(src, 'big.mdx'), big);
  fs.writeFileSync(path.join(src, 'big.mdd'), 'media');
  const port = 9700 + Math.floor(Math.random() * 200);
  const php = spawn('php', ['-S', '127.0.0.1:' + port, path.join(root, 'server/tests/router.php')],
    { env: Object.assign({}, process.env, { LEXIBOX_TEST_DB: db, LEXIBOX_TEST_EMPTY: '1', LEXIBOX_TEST_LIB: lib }), stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/index.php?r=ping'); break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } }
  const api = async (route, body) => { const r = await fetch(base + '/index.php?r=' + route, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, n + '.png'), fullPage: true }) : null;
  const text = () => page.innerText('body');
  const press = async (label) => { await Promise.all([page.waitForNavigation(), page.click('button:text-is("' + label + '")')]); };
  const go = (q) => page.goto(base + '/admin/' + q);
  try {
    await page.goto(base + '/admin');
    check('the address without a slash is redirected', page.url().endsWith('/admin/'));
    await page.fill('input[name=password]', 'wrong'); await press('ورود');
    check('a wrong password is refused', /رمز درست نیست/.test(await text()));
    await page.fill('input[name=password]', 'test-key'); await press('ورود');
    check('on an empty database the panel asks to install the updates', page.url().includes('p=updates') && /نصب نشده/.test(await text()));
    await shot('updates');
    await press('نصب آپدیت‌ها');
    check('one button installs them', /دیتابیس به‌روز است/.test(await text()));

    const reg = await api('register', { email: 'ali@example.com', password: 'password-ali', deviceName: 'Android' });
    await api('register', { email: 'sara@example.com', password: 'password-sara', deviceName: 'Windows' });
    check('the API works after installing', reg.status === 200);

    await go('?p=home');
    check('the dashboard shows the users', /کل کاربران\s*2/.test(await text()));
    await shot('home');
    await go('?p=users&q=ali');
    check('search finds one user', (await page.locator('a.ltr').count()) === 1);
    await shot('users');
    await page.click('a.ltr');
    await page.selectOption('select[name=plan]', 'pro'); await press('اعمال');
    check('giving Pro works', /پلن کاربر تغییر کرد/.test(await text()) && (await page.locator('.tag.good:text-is("Pro")').count()) === 1);
    await shot('user');
    await press('مسدودکردن کاربر');
    const blocked = await api('login', { email: 'ali@example.com', password: 'password-ali' });
    check('a blocked user cannot sign in', blocked.status === 403 && blocked.data.code === 'blocked');
    await press('رفع مسدودی');
    check('and can again after unblocking', (await api('login', { email: 'ali@example.com', password: 'password-ali' })).status === 200);

    await go('?p=settings');
    await page.fill('input[name=month]', '55000');
    await page.uncheck('input[name=allow_registration]');
    await press('ذخیره');
    await shot('settings');
    check('settings are saved and used by the API', (await api('plans', {})).data.prices.pro.month === 55000 &&
      (await api('register', { email: 'new@example.com', password: 'password-new' })).status === 403);

    await go('?p=settings');
    await page.fill('input[name=off_percent_month]', '20');
    check('the discounted price is computed while typing', (await page.inputValue('input[name=off_price_month]')) === '44000');
    await page.fill('input[name=off_price_year]', '343000');
    check('and the percent from a discounted price', (await page.inputValue('input[name=off_percent_year]')) === '30');
    await press('ذخیره');
    const sale = (await api('plans', {})).data;
    check('the API offers the discount', sale.prices.pro.month === 44000 && sale.discounts.pro.month.percent === 20 && sale.discounts.pro.year.base === 490000);
    await shot('discount');

    await go('?p=store');
    let pieces = 0, dropped = false, during = '';
    await page.route('**/admin/?p=store', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      pieces++;
      if (pieces === 2 && !dropped) { dropped = true; return route.abort(); }      // the connection drops once
      if (pieces === 4) { during = await page.innerText('#up-status'); await shot('progress'); }
      return route.continue();
    });
    await page.setInputFiles('#upload input[type=file]', [path.join(src, 'big.mdx'), path.join(src, 'big.mdd')]);
    await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.click('button:text-is("آپلود")')]);
    await page.unroute('**/admin/?p=store');
    check('a large file goes up in pieces, past the host limit, surviving a dropped connection',
      dropped && pieces === 6 && fs.readFileSync(path.join(lib, 'big.mdx')).equals(big) && fs.readFileSync(path.join(lib, 'big.mdd'), 'utf8') === 'media');
    check('the progress is shown while uploading', /\d+٪.*MB.*big\.mdx/.test(during));
    check('then the file can be added to the store', /آپلود کامل شد/.test(await text()) && (await page.locator('option[value="big.mdx"]').count()) === 1);

    await go('?p=payments');
    check('payments page opens', /هنوز پرداختی نیست/.test(await text()));

    await go('?p=users&q=sara'); await page.click('a.ltr');
    await page.fill('input[name=confirm]', 'sara@example.com'); await press('حذف کاربر');
    check('deleting a user works', page.url().includes('p=users') && /کاربران \(1\)/.test(await text()));

    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check('no sideways scrolling on a phone', wide);

    // a forged request without the page's token changes nothing
    const cookies = (await page.context().cookies()).map((c) => c.name + '=' + c.value).join('; ');
    await fetch(base + '/admin/?p=user&id=1', { method: 'POST', redirect: 'manual', headers: { Cookie: cookies, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'action=block&id=1' });
    check('a request without the page token is ignored', (await api('login', { email: 'ali@example.com', password: 'password-ali' })).status === 200);

    await go('?p=home'); await press('خروج از پنل');
    await go('?p=users');
    check('after signing out the panel asks for the password again', (await page.locator('input[name=password]').count()) === 1 && !/ali@example/.test(await text()));
    check('no page errors', errors.length === 0);
  } catch (e) { failed++; console.log('  FAIL ' + e.message); }
  await browser.close(); php.kill();
  try { fs.unlinkSync(db); } catch (e) { /* ignore */ }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
