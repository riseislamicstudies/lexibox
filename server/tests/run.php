<?php
// Server tests: php server/tests/run.php   (uses a throw-away SQLite database)
declare(strict_types=1);
require __DIR__ . '/../lib/merge.php';
require __DIR__ . '/../lib/core.php';
require __DIR__ . '/../lib/billing.php';
require __DIR__ . '/../lib/migrate.php';
require __DIR__ . '/../lib/settings.php';
require __DIR__ . '/../lib/admin.php';
require __DIR__ . '/../lib/store.php';

$passed = 0; $failed = 0;
function ok(string $name, bool $cond, string $detail = ''): void {
    global $passed, $failed;
    if ($cond) { $passed++; echo "  ok   $name\n"; } else { $failed++; echo "  FAIL $name $detail\n"; }
}
function throws(string $name, int $status, callable $fn): void {
    try { $fn(); ok($name, false, '(no error)'); }
    catch (ApiError $e) { ok($name, $e->status === $status, 'got ' . $e->status . ' ' . $e->getMessage()); }
}
function fresh(): PDO {
    // LEXIBOX_TEST_MYSQL="mysql:host=127.0.0.1;port=3307;dbname=lx;charset=utf8mb4|user|password" runs the same tests on MySQL/MariaDB.
    if (getenv('LEXIBOX_TEST_MYSQL')) {
        [$dsn, $u, $pw] = explode('|', getenv('LEXIBOX_TEST_MYSQL'));
        $pdo = new PDO($dsn, $u, $pw, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
        foreach (['sync_extra', 'attempts', 'entries', 'tokens', 'payments', 'users', 'settings', 'items', 'owned', 'migrations'] as $t) $pdo->exec("DROP TABLE IF EXISTS $t");
        lx_migrate($pdo);
        return $pdo;
    }
    $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    lx_migrate($pdo);
    return $pdo;
}
function card(string $id, string $updated, array $extra = []): array {
    return array_merge(['id' => $id, 'word' => 'w' . $id, 'box' => 1, 'due' => '2026-01-02', 'reps' => 0, 'lapses' => 0,
        'lastReview' => null, 'updated' => $updated, 'history' => []], $extra);
}
$cfg = ['allow_registration' => true, 'max_entries_per_request' => 1000, 'max_entries_per_user' => 50000];

/* ---- merge vectors shared with the JavaScript tests */
$vectors = json_decode(file_get_contents(__DIR__ . '/../../tests/merge-vectors.json'), true);
foreach ($vectors as $v) {
    $got = lx_merge_entry($v['a'], $v['b']);
    $back = lx_merge_entry($v['b'], $v['a']);
    ok('merge: ' . $v['name'], $got == $v['expect'], json_encode($got));
    ok('merge is symmetric: ' . $v['name'], $back == $v['expect']);
}

/* ---- accounts */
$pdo = fresh();
$r = lx_register($pdo, $cfg, ['email' => ' Ann@Example.com ', 'password' => 'correct horse', 'deviceName' => 'phone'], '1.1.1.1');
ok('register returns a 64-character token and the cleaned email', strlen($r['token']) === 64 && $r['email'] === 'ann@example.com');
throws('same email twice is refused', 409, fn() => lx_register($pdo, $cfg, ['email' => 'ann@example.com', 'password' => 'another pass'], '1.1.1.1'));
throws('short password is refused', 400, fn() => lx_register($pdo, $cfg, ['email' => 'b@example.com', 'password' => 'short'], '1.1.1.1'));
throws('bad email is refused', 400, fn() => lx_register($pdo, $cfg, ['email' => 'nope', 'password' => 'long enough pw'], '1.1.1.1'));
throws('closed registration is refused', 403, fn() => lx_register($pdo, ['allow_registration' => false] + $cfg, ['email' => 'c@example.com', 'password' => 'long enough pw'], '1.1.1.1'));
$stored = $pdo->query('SELECT pass_hash FROM users')->fetchColumn();
ok('the password is stored hashed, not as text', $stored !== 'correct horse' && password_verify('correct horse', $stored));
$tokenRow = $pdo->query('SELECT token_hash FROM tokens')->fetchColumn();
ok('only a hash of the token is stored', $tokenRow === hash('sha256', $r['token']));

$l = lx_login($pdo, ['email' => 'ANN@example.com', 'password' => 'correct horse', 'deviceName' => 'laptop'], '2.2.2.2');
ok('login works with any letter case in the email', strlen($l['token']) === 64);
throws('wrong password is refused', 401, fn() => lx_login($pdo, ['email' => 'ann@example.com', 'password' => 'wrong'], '3.3.3.3'));
throws('unknown email gives the same error', 401, fn() => lx_login($pdo, ['email' => 'who@example.com', 'password' => 'whatever1'], '3.3.3.3'));
for ($i = 0; $i < 10; $i++) { try { lx_login($pdo, ['email' => 'ann@example.com', 'password' => 'bad' . $i], '4.4.4.4'); } catch (ApiError $e) {} }
throws('too many wrong tries are blocked, even with the right password', 429, fn() => lx_login($pdo, ['email' => 'ann@example.com', 'password' => 'correct horse'], '4.4.4.4'));

$user = lx_auth($pdo, 'Bearer ' . $r['token']);
ok('a token finds its user', $user['email'] === 'ann@example.com');
throws('no token', 401, fn() => lx_auth($pdo, null));
throws('wrong token', 401, fn() => lx_auth($pdo, 'Bearer ' . str_repeat('a', 64)));
lx_logout($pdo, $user);
throws('a signed-out token stops working', 401, fn() => lx_auth($pdo, 'Bearer ' . $r['token']));

/* ---- sync */
$pdo = fresh();
$a = lx_auth($pdo, 'Bearer ' . lx_register($pdo, $cfg, ['email' => 'a@example.com', 'password' => 'password one'], 'x')['token']);
$b = lx_auth($pdo, 'Bearer ' . lx_register($pdo, $cfg, ['email' => 'b@example.com', 'password' => 'password two'], 'y')['token']);

$s = lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => [card('c1', '2026-01-01T00:00:00.000Z'), card('c2', '2026-01-01T00:00:00.000Z')]]);
ok('first push: nothing comes back, the cursor moves', count($s['entries']) === 0 && $s['cursor'] === 2);
$s2 = lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => []]);
ok('another device pulls both cards', count($s2['entries']) === 2 && $s2['cursor'] === 2);
$s3 = lx_sync($pdo, $cfg, $a, ['cursor' => 2, 'entries' => []]);
ok('pulling again with the new cursor returns nothing', count($s3['entries']) === 0 && $s3['cursor'] === 2);
$sb = lx_sync($pdo, $cfg, $b, ['cursor' => 0, 'entries' => []]);
ok('another account sees none of it', count($sb['entries']) === 0);

$ev1 = ['id' => 'e1', 'at' => '2026-01-02T08:00:00.000Z', 'd' => '2026-01-02', 'ok' => true, 'from' => 1, 'to' => 2];
$ev2 = ['id' => 'e2', 'at' => '2026-01-02T09:00:00.000Z', 'd' => '2026-01-02', 'ok' => false, 'from' => 1, 'to' => 1];
lx_sync($pdo, $cfg, $a, ['cursor' => 2, 'entries' => [card('c1', '2026-01-02T08:00:00.000Z', ['box' => 2, 'reps' => 1, 'history' => [$ev1]])]]);
$s = lx_sync($pdo, $cfg, $a, ['cursor' => 3, 'entries' => [card('c1', '2026-01-02T09:00:00.000Z', ['box' => 1, 'reps' => 1, 'lapses' => 1, 'history' => [$ev2]])]]);
ok('the device that pushed gets the merged card back (with the other reviews)', count($s['entries']) === 1 && count($s['entries'][0]['history']) === 2);
$all = lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => []]);
$c1 = array_values(array_filter($all['entries'], fn($e) => $e['id'] === 'c1'))[0];
ok('two devices reviewing the same card: both reviews are kept', count($c1['history']) === 2 && $c1['reps'] === 2 && $c1['lapses'] === 1, json_encode($c1));
ok('the later change decides the schedule', $c1['box'] === 1);

lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => [card('c1', '2026-01-01T00:00:00.000Z', ['word' => 'stale'])]]);
$all = lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => []]);
$c1 = array_values(array_filter($all['entries'], fn($e) => $e['id'] === 'c1'))[0];
ok('an older copy does not overwrite a newer one', $c1['word'] === 'wc1');

lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'deleted' => [['id' => 'c2', 'at' => '2026-02-01T00:00:00.000Z']]]);
$all = lx_sync($pdo, $cfg, $a, ['cursor' => 0]);
ok('a deleted card is reported as deleted, not as a card', count($all['deleted']) === 1 && $all['deleted'][0]['id'] === 'c2' && !in_array('c2', array_column($all['entries'], 'id')));
lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => [card('c2', '2026-01-15T00:00:00.000Z')]]);
$all = lx_sync($pdo, $cfg, $a, ['cursor' => 0]);
ok('an edit made before the deletion does not bring the card back', count($all['deleted']) === 1);
lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => [card('c2', '2026-03-01T00:00:00.000Z')]]);
$all = lx_sync($pdo, $cfg, $a, ['cursor' => 0]);
ok('an edit made after the deletion restores it', count($all['deleted']) === 0 && in_array('c2', array_column($all['entries'], 'id')));
lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'deleted' => [['id' => 'c1', 'at' => '2026-01-01T00:00:00.000Z']]]);
$all = lx_sync($pdo, $cfg, $a, ['cursor' => 0]);
ok('a deletion older than the latest edit is ignored', in_array('c1', array_column($all['entries'], 'id')));

$before = lx_sync($pdo, $cfg, $a, ['cursor' => 0])['cursor'];
lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => ['junk', ['id' => '', 'updated' => 'x'], ['id' => 'q', 'updated' => 'not a time'], card('big', '2026-01-01T00:00:00.000Z', ['word' => str_repeat('x', 250000)])]]);
ok('invalid and oversized cards are skipped without failing the request', lx_sync($pdo, $cfg, $a, ['cursor' => 0])['cursor'] === $before);
throws('too many changes in one request', 413, fn() => lx_sync($pdo, ['max_entries_per_request' => 2] + $cfg, $a, ['cursor' => 0, 'entries' => [card('p', '2026-01-01T00:00:00.000Z'), card('q', '2026-01-01T00:00:00.000Z'), card('r', '2026-01-01T00:00:00.000Z')]]));
throws('card limit per account', 413, fn() => lx_sync($pdo, ['max_entries_per_user' => 2] + $cfg, $a, ['cursor' => 0, 'entries' => [card('n1', '2026-01-01T00:00:00.000Z')]]));

$unicode = card('u1', '2026-01-01T00:00:00.000Z', ['word' => 'کتاب', 'def' => '<b>book</b> “quoted”']);
lx_sync($pdo, $cfg, $a, ['cursor' => 0, 'entries' => [$unicode]]);
$got = array_values(array_filter(lx_sync($pdo, $cfg, $a, ['cursor' => 0])['entries'], fn($e) => $e['id'] === 'u1'))[0];
ok('Persian and HTML text survive', $got['word'] === 'کتاب' && $got['def'] === '<b>book</b> “quoted”');

/* ---- delete account */
throws('deleting the account needs the right password', 401, fn() => lx_delete_account($pdo, $a, ['password' => 'nope']));
lx_delete_account($pdo, $a, ['password' => 'password one']);
ok('deleting the account removes the user, tokens and cards',
   (int)$pdo->query("SELECT COUNT(*) FROM users WHERE email='a@example.com'")->fetchColumn() === 0 &&
   (int)$pdo->query('SELECT COUNT(*) FROM entries WHERE user_id = ' . $a['id'])->fetchColumn() === 0 &&
   (int)$pdo->query('SELECT COUNT(*) FROM tokens WHERE user_id = ' . $a['id'])->fetchColumn() === 0);
ok('other accounts are untouched', (int)$pdo->query("SELECT COUNT(*) FROM users WHERE email='b@example.com'")->fetchColumn() === 1);

/* ---- plans and payment (the gateway is faked) */
$bcfg = $cfg + ['zarinpal_merchant_id' => 'm-1', 'prices' => ['pro' => ['month' => 49000, 'year' => 490000]], 'public_url' => 'https://x.test/api'];
$p = lx_auth($pdo, 'Bearer ' . lx_register($pdo, $bcfg, ['email' => 'pay@example.com', 'password' => 'password pay'], 'z')['token']);
ok('a new account is free', lx_account($pdo, $p)['plan'] === 'free');
throws('free account cannot sync', 402, fn() => lx_require_plan($pdo, $bcfg, $p, 'pro'));
try { lx_require_plan($pdo, $bcfg, $p, 'pro'); } catch (ApiError $e) { ok('the 402 carries the code "plan"', $e->apiCode === 'plan'); }
lx_require_plan($pdo, ['require_plan_for_sync' => false] + $bcfg, $p, 'pro'); ok('gating can be switched off', true);
ok('plans lists prices and payment state', lx_plans($bcfg)['payments'] === true && lx_plans($bcfg)['prices']['pro']['month'] === 49000 && lx_plans($cfg)['payments'] === false);

$calls = [];
$GLOBALS['LEXIBOX_HTTP'] = function (string $url, array $body) use (&$calls) {
    $calls[] = [$url, $body];
    if (str_ends_with($url, 'request.json')) return ['data' => ['code' => 100, 'authority' => 'A' . count($calls)]];
    return ['data' => ['code' => $GLOBALS['verify_code'] ?? 100, 'ref_id' => 777]];
};
throws('unknown plan cannot be bought', 400, fn() => lx_checkout($pdo, $bcfg, $p, ['plan' => 'max', 'period' => 'month']));
throws('unknown period cannot be bought', 400, fn() => lx_checkout($pdo, $bcfg, $p, ['plan' => 'pro', 'period' => 'week']));
throws('payments off -> 503', 503, fn() => lx_checkout($pdo, $cfg + ['prices' => $bcfg['prices']], $p, ['plan' => 'pro', 'period' => 'month']));
$c = lx_checkout($pdo, $bcfg, $p, ['plan' => 'pro', 'period' => 'month']);
ok('checkout returns the gateway page', $c['url'] === 'https://payment.zarinpal.com/pg/StartPay/A1', $c['url']);
ok('the request carries amount, currency and callback', $calls[0][1]['amount'] === 49000 && $calls[0][1]['currency'] === 'IRT' && $calls[0][1]['callback_url'] === 'https://x.test/api/index.php?r=pay-return' && $calls[0][1]['merchant_id'] === 'm-1');
ok('a pending payment is stored', (int)$pdo->query("SELECT COUNT(*) FROM payments WHERE status='pending'")->fetchColumn() === 1);

$r = lx_pay_return($pdo, $bcfg, ['Authority' => 'A1', 'Status' => 'NOK']);
ok('cancelled payment gives nothing', !$r['ok'] && lx_account($pdo, $p)['plan'] === 'free');
$c = lx_checkout($pdo, $bcfg, $p, ['plan' => 'pro', 'period' => 'month']);
$GLOBALS['verify_code'] = -50;
$r = lx_pay_return($pdo, $bcfg, ['Authority' => 'A' . count($calls), 'Status' => 'OK']);
ok('failed verification gives nothing', !$r['ok'] && lx_account($pdo, $p)['plan'] === 'free');
unset($GLOBALS['verify_code']);
$c = lx_checkout($pdo, $bcfg, $p, ['plan' => 'pro', 'period' => 'month']);
$auth = 'A' . count($calls);
$r = lx_pay_return($pdo, $bcfg, ['Authority' => $auth, 'Status' => 'OK']);
$acc = lx_account($pdo, $p);
ok('verified payment activates Pro', $r['ok'] && $r['ref'] === '777' && $acc['plan'] === 'pro');
ok('Pro lasts about 30 days', abs(strtotime($acc['until']) - (time() + 30 * 86400)) < 120);
$until1 = $acc['until'];
lx_pay_return($pdo, $bcfg, ['Authority' => $auth, 'Status' => 'OK']);
ok('returning twice does not extend it again', lx_account($pdo, $p)['until'] === $until1);
lx_require_plan($pdo, $bcfg, $p, 'pro'); ok('Pro can sync', true);
throws('Pro is not Max', 402, fn() => lx_require_plan($pdo, $bcfg, $p, 'max'));
$c = lx_checkout($pdo, $bcfg, $p, ['plan' => 'pro', 'period' => 'year']);
lx_pay_return($pdo, $bcfg, ['Authority' => 'A' . count($calls), 'Status' => 'OK']);
ok('a second payment adds to the end of the first', abs(strtotime(lx_account($pdo, $p)['until']) - (strtotime($until1) + 365 * 86400)) < 120);
ok('unknown authority is refused', !lx_pay_return($pdo, $bcfg, ['Authority' => 'nope', 'Status' => 'OK'])['ok']);
ok('result page is HTML in Persian', str_contains(lx_pay_page($bcfg, ['ok' => true, 'ref' => '777']), 'پرداخت موفق'));
unset($GLOBALS['LEXIBOX_HTTP']);

$pdo->prepare('UPDATE users SET plan_until = ? WHERE id = ?')->execute(['2020-01-01T00:00:00.000Z', $p['id']]);
ok('an expired plan counts as free', lx_account($pdo, $p)['plan'] === 'free' && lx_account($pdo, $p)['expired'] === true);
throws('expired plan cannot sync', 402, fn() => lx_require_plan($pdo, $bcfg, $p, 'pro'));
$g = lx_grant($pdo, ['email' => 'PAY@example.com', 'plan' => 'pro', 'days' => 10]);
ok('grant gives a plan by hand', lx_account($pdo, $p)['plan'] === 'pro' && $g['plan'] === 'pro');
throws('grant refuses an unknown user', 404, fn() => lx_grant($pdo, ['email' => 'no@example.com', 'plan' => 'pro']));
throws('grant refuses an unknown plan', 400, fn() => lx_grant($pdo, ['email' => 'pay@example.com', 'plan' => 'gold']));
lx_grant($pdo, ['email' => 'pay@example.com', 'plan' => 'free']);
ok('grant can take it back', lx_account($pdo, $p)['plan'] === 'free');
lx_delete_account($pdo, $p, ['password' => 'password pay']);
ok('deleting the account removes its payments', (int)$pdo->query('SELECT COUNT(*) FROM payments')->fetchColumn() === 0);

/* ---- database updates */
$old = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
// a database as the first release made it: no plan columns, no list of installed updates
(require __DIR__ . '/../migrations/001_initial.php')['run']($old, 'sqlite');
$old->exec("INSERT INTO users (email, pass_hash, seq, created_at) VALUES ('old@example.com', '" . password_hash('old password', PASSWORD_DEFAULT) . "', 0, '2026-01-01T00:00:00.000Z')");
ok('all updates are pending on an old database', count(lx_pending($old)) === 6);
$tok = lx_login($old, ['email' => 'old@example.com', 'password' => 'old password'], 'm')['token'];
ok('sign-in works before the database is updated', lx_auth($old, 'Bearer ' . $tok)['email'] === 'old@example.com');
ok('settings fall back to config.php before the update', lx_load_settings($old, $cfg) === $cfg);
ok('the updates install', lx_migrate($old) === ['001_initial', '002_plans', '003_admin', '004_store', '005_sync_extra', '006_ai']);
ok('nothing is pending afterwards and a second press does nothing', lx_pending($old) === [] && lx_migrate($old) === []);
ok('the old user is kept, on the Free plan', $old->query('SELECT plan, blocked FROM users')->fetch() == ['plan' => 'free', 'blocked' => 0]);
$old->exec('DELETE FROM migrations');
ok('running an update again is harmless', count(lx_migrate($old)) === 6);

/* ---- admin panel actions */
$pdo = fresh();
$acfg = $cfg + ['prices' => ['pro' => ['month' => 49000, 'year' => 490000]], 'zarinpal_merchant_id' => ''];
$tk = lx_register($pdo, $acfg, ['email' => 'u1@example.com', 'password' => 'password u1', 'deviceName' => 'Android'], 'a1')['token'];
lx_register($pdo, $acfg, ['email' => 'u2@example.com', 'password' => 'password u2'], 'a2');
$u1 = lx_auth($pdo, 'Bearer ' . $tk);
lx_sync($pdo, $acfg, $u1, ['cursor' => 0, 'entries' => [card('k1', '2026-01-01T00:00:00.000Z')]]);
$s = lx_admin_stats($pdo);
ok('stats count users, activity and cards', $s['users'] === 2 && $s['new1'] === 2 && $s['active1'] === 2 && $s['cards'] === 1 && array_sum($s['days']) === 2 && count($s['days']) === 14);
$r = lx_admin_action($pdo, $acfg, 'plan', ['id' => $u1['id'], 'plan' => 'pro', 'days' => 10]);
ok('admin gives a plan', lx_plan($pdo, $u1['id'])['plan'] === 'pro' && lx_admin_stats($pdo)['pro'] === 1);
[$rows, $total] = lx_admin_users($pdo, 'u1@', 'all', 1);
ok('user search', $total === 1 && $rows[0]['email'] === 'u1@example.com' && (int)$rows[0]['cards'] === 1);
ok('user filters', lx_admin_users($pdo, '', 'paid', 1)[1] === 1 && lx_admin_users($pdo, '', 'free', 1)[1] === 1 && lx_admin_users($pdo, '', 'blocked', 1)[1] === 0);
throws('a plan needs a sensible number of days', 400, fn() => lx_admin_action($pdo, $acfg, 'plan', ['id' => $u1['id'], 'plan' => 'pro', 'days' => 0]));
lx_admin_action($pdo, $acfg, 'block', ['id' => $u1['id']]);
throws('a blocked user is signed out', 401, fn() => lx_auth($pdo, 'Bearer ' . $tk));
throws('a blocked user cannot sign in', 403, fn() => lx_login($pdo, ['email' => 'u1@example.com', 'password' => 'password u1'], 'a1'));
ok('blocked filter', lx_admin_users($pdo, '', 'blocked', 1)[1] === 1);
lx_admin_action($pdo, $acfg, 'unblock', ['id' => $u1['id']]);
lx_admin_action($pdo, $acfg, 'password', ['id' => $u1['id'], 'password' => 'brand new pass']);
throws('the old password stops working', 401, fn() => lx_login($pdo, ['email' => 'u1@example.com', 'password' => 'password u1'], 'a3'));
$tk = lx_login($pdo, ['email' => 'u1@example.com', 'password' => 'brand new pass'], 'a3')['token'];
$d = lx_admin_user($pdo, $u1['id'])['devices'];
lx_admin_action($pdo, $acfg, 'device', ['id' => $u1['id'], 'device' => $d[0]['id']]);
throws('a removed device is signed out', 401, fn() => lx_auth($pdo, 'Bearer ' . $tk));
lx_admin_action($pdo, $acfg, 'settings', ['month' => '60000', 'year' => '600000', 'merchant' => ' m-9 ', 'app_url' => 'https://x.test/app/', 'require_plan' => '1']);
$now = lx_load_settings($pdo, $acfg);
ok('saved settings take priority over config.php', $now['prices']['pro']['month'] === 60000 && $now['zarinpal_merchant_id'] === 'm-9' && $now['allow_registration'] === false && $now['require_plan_for_sync'] === true && $now['app_url'] === 'https://x.test/app/');
throws('a bad price is refused', 400, fn() => lx_admin_action($pdo, $acfg, 'settings', ['month' => '5', 'year' => '600000']));
throws('a bad address is refused', 400, fn() => lx_admin_action($pdo, $acfg, 'settings', ['month' => '60000', 'year' => '600000', 'app_url' => 'javascript:alert(1)']));
$GLOBALS['LEXIBOX_HTTP'] = fn(string $url, array $body) => str_ends_with($url, 'request.json') ? ['data' => ['code' => 100, 'authority' => 'LOST1']] : ['data' => ['code' => 100, 'ref_id' => 5]];
lx_checkout($pdo, $now, ['id' => $u1['id'], 'email' => 'u1@example.com'], ['plan' => 'pro', 'period' => 'month']);
[$pays, $np] = lx_admin_payments($pdo, 'pending', 1);
ok('pending payments are listed', $np === 1 && $pays[0]['email'] === 'u1@example.com');
lx_admin_action($pdo, $now, 'recheck', ['payment' => $pays[0]['id']]);
ok('checking a lost payment again confirms it', lx_admin_payments($pdo, 'paid', 1)[1] === 1 && lx_admin_stats($pdo)['revenue'] === 60000);
throws('a confirmed payment cannot be rechecked', 400, fn() => lx_admin_action($pdo, $now, 'recheck', ['payment' => $pays[0]['id']]));
unset($GLOBALS['LEXIBOX_HTTP']);
throws('deleting needs the typed email', 400, fn() => lx_admin_action($pdo, $acfg, 'delete', ['id' => $u1['id'], 'confirm' => 'u2@example.com']));
lx_admin_action($pdo, $acfg, 'delete', ['id' => $u1['id'], 'confirm' => 'u1@example.com']);
ok('admin delete removes user and cards', lx_admin_stats($pdo)['users'] === 1 && lx_admin_stats($pdo)['cards'] === 0);
throws('an unknown user', 404, fn() => lx_admin_action($pdo, $acfg, 'block', ['id' => 999]));
throws('an unknown action', 400, fn() => lx_admin_action($pdo, $acfg, 'drop-tables', []));

/* ---- the store */
$pdo = fresh();
$libdir = sys_get_temp_dir() . '/lx-lib-' . getmypid();
@mkdir($libdir);
foreach (['Oxford.mdx' => 'MDX', 'oxford.mdd' => 'MDD', 'Oxford.1.mdd' => 'MDD1', 'Other.mdd' => 'x', 'story.epub' => 'EPUB', 'evil.php' => '<?php'] as $f => $c) file_put_contents("$libdir/$f", $c);
$scfg = $cfg + ['library_dir' => $libdir, 'zarinpal_merchant_id' => 'm-1', 'public_url' => 'https://x.test/api'];
ok('only dictionary and book files are listed', array_keys(lx_library_files($scfg)) == ['Other.mdd', 'Oxford.1.mdd', 'Oxford.mdx', 'oxford.mdd', 'story.epub'] || count(lx_library_files($scfg)) === 5);
ok('unsafe names are refused', lx_safe_name('../config.php') === null && lx_safe_name('a/b.epub') === null && lx_safe_name('.htaccess') === null && lx_safe_name('x.php') === null && lx_safe_name('کتاب.epub') === 'کتاب.epub');
lx_admin_action($pdo, $scfg, 'item', ['file' => 'Oxford.mdx', 'title' => 'Oxford', 'level' => 'intermediate', 'price' => '90000', 'active' => '1']);
lx_admin_action($pdo, $scfg, 'item', ['file' => 'story.epub', 'title' => 'A story', 'level' => 'beginner', 'price' => '0', 'active' => '1']);
throws('a .php file cannot become an item', 400, fn() => lx_admin_action($pdo, $scfg, 'item', ['file' => 'evil.php', 'title' => 'x', 'price' => 0]));
throws('a tiny price is refused', 400, fn() => lx_admin_action($pdo, $scfg, 'item', ['file' => 'story.epub', 'title' => 'x', 'price' => 10]));
$dict = lx_item($pdo, 1);
ok('a dictionary takes its .mdd files with it', $dict['type'] === 'dict' && count($dict['files']) === 3 && !in_array('Other.mdd', $dict['files']) && lx_item($pdo, 2)['type'] === 'book');
$cat = lx_catalog($pdo, $scfg, null);
ok('a visitor sees the catalog, owning nothing', count($cat['items']) === 2 && $cat['items'][0]['owned'] === false && $cat['payments'] === true);
$me = lx_auth($pdo, 'Bearer ' . lx_register($pdo, $scfg, ['email' => 's@example.com', 'password' => 'password store'], 's')['token']);
[$path, $name] = lx_download_file($pdo, $scfg, $me, 2, 0);
ok('any account can download a free item', $name === 'story.epub' && file_get_contents($path) === 'EPUB');
throws('a paid item needs buying', 402, fn() => lx_download_file($pdo, $scfg, $me, 1, 0));
throws('a file number that does not exist', 404, fn() => lx_download_file($pdo, $scfg, $me, 2, 9));
$n = 0;
$GLOBALS['LEXIBOX_HTTP'] = function (string $url, array $body) use (&$n) {
    return str_ends_with($url, 'request.json') ? ['data' => ['code' => 100, 'authority' => 'S' . (++$n)]] : ['data' => ['code' => 100, 'ref_id' => 9]];
};
throws('a free item cannot be bought', 400, fn() => lx_buy_item($pdo, $scfg, $me, ['item' => 2]));
ok('buying returns the gateway page', str_ends_with(lx_buy_item($pdo, $scfg, $me, ['item' => 1])['url'], '/S1'));
ok('payment of an item gives the item, not a plan', lx_pay_return($pdo, $scfg, ['Authority' => 'S1', 'Status' => 'OK'])['ok'] && lx_owns($pdo, $me['id'], 1) && lx_account($pdo, $me)['plan'] === 'free');
ok('the buyer can download it', lx_download_file($pdo, $scfg, $me, 1, 1)[1] !== '' && lx_catalog($pdo, $scfg, $me)['items'][0]['owned'] === true);
throws('it is not sold twice', 409, fn() => lx_buy_item($pdo, $scfg, $me, ['item' => 1]));
unset($GLOBALS['LEXIBOX_HTTP']);
lx_admin_action($pdo, $scfg, 'item', ['item' => 1, 'title' => 'Oxford', 'level' => 'any', 'price' => '90000']);      // hidden
ok('a hidden item leaves the store but buyers keep it', count(lx_catalog($pdo, $scfg, null)['items']) === 1 && lx_download_file($pdo, $scfg, $me, 1, 0)[1] === 'Oxford.mdx');
lx_admin_action($pdo, $scfg, 'take', ['id' => $me['id'], 'item' => 1]);
throws('after taking it back the hidden item is gone', 404, fn() => lx_download_file($pdo, $scfg, $me, 1, 0));
lx_admin_action($pdo, $scfg, 'give', ['id' => $me['id'], 'item' => 1]);
ok('the admin can give an item', lx_owns($pdo, $me['id'], 1) && count(lx_admin_user($pdo, $me['id'])['items']) === 1);
ok('the level is saved', lx_set_level($pdo, $me, 'beginner')['level'] === 'beginner' && lx_account($pdo, $me)['level'] === 'beginner');
throws('an unknown level', 400, fn() => lx_set_level($pdo, $me, 'genius'));
unlink("$libdir/story.epub");
ok('an item with a missing file is not offered', count(lx_catalog($pdo, $scfg, null)['items']) === 0);
// discounts
$dc = ['prices' => ['pro' => ['month' => 49000, 'year' => 490000]], 'sale' => ['pro' => ['month' => ['percent' => 20], 'year' => ['price' => 343000]]]];
ok('a percent discount gives the price', lx_price($dc, 'pro', 'month') === ['base' => 49000, 'price' => 39200, 'percent' => 20]);
ok('a discounted price gives the percent', lx_price($dc, 'pro', 'year') === ['base' => 490000, 'price' => 343000, 'percent' => 30]);
$pl = lx_plans($dc);
ok('plans show the discounted price and the old one', $pl['prices']['pro']['month'] === 39200 && $pl['discounts']['pro']['month'] === ['base' => 49000, 'percent' => 20]);
ok('a discount above the base price is ignored', lx_price(['prices' => $dc['prices'], 'sale' => ['pro' => ['month' => ['price' => 60000]]]], 'pro', 'month')['price'] === 49000);
$form = ['month' => '49000', 'year' => '490000', 'off_by_month' => 'percent', 'off_percent_month' => '20', 'off_by_year' => 'price', 'off_price_year' => '343000', 'off_percent_year' => '30'];
lx_admin_action($pdo, $scfg, 'settings', $form);
ok('the admin saves discounts', lx_price(lx_load_settings($pdo, $scfg), 'pro', 'month')['price'] === 39200 && lx_price(lx_load_settings($pdo, $scfg), 'pro', 'year')['price'] === 343000);
throws('a discount of 100 percent is refused', 400, fn() => lx_admin_action($pdo, $scfg, 'settings', ['off_percent_month' => '100'] + $form));
throws('a discounted price above the price is refused', 400, fn() => lx_admin_action($pdo, $scfg, 'settings', ['off_price_year' => '500000'] + $form));
$GLOBALS['LEXIBOX_HTTP'] = fn(string $url, array $body) => ['data' => ['code' => 100, 'authority' => 'D' . $body['amount']]];
ok('checkout charges the discounted price', str_ends_with(lx_checkout($pdo, array_merge(lx_load_settings($pdo, $scfg), ['zarinpal_merchant_id' => 'm']), $me, ['plan' => 'pro', 'period' => 'month'])['url'], '/D39200'));
unset($GLOBALS['LEXIBOX_HTTP']);
lx_admin_action($pdo, $scfg, 'settings', ['month' => '49000', 'year' => '490000']);
ok('empty boxes remove the discount', lx_price(lx_load_settings($pdo, $scfg), 'pro', 'month')['percent'] === 0);

lx_admin_action($pdo, $scfg, 'settings', ['month' => '49000', 'year' => '490000', 'quarter' => '130000', 'max_month' => '149000', 'off_by_max_month' => 'percent', 'off_percent_max_month' => '10', 'off_by_quarter' => 'price', 'off_price_quarter' => '117000']);
$all6 = lx_load_settings($pdo, $scfg);
ok('Max and quarterly prices take discounts too', lx_discount($all6['prices']['max']['month'], $all6['sale']['max']['month'])['price'] === 134100 && lx_price($all6, 'pro', 'quarter')['percent'] === 10);
throws('a discount needs a base price', 400, fn() => lx_admin_action($pdo, $scfg, 'settings', ['month' => '49000', 'year' => '490000', 'max_year' => '', 'off_by_max_year' => 'percent', 'off_percent_max_year' => '10']));
lx_admin_action($pdo, $scfg, 'settings', ['month' => '49000', 'year' => '490000', 'quarter' => '', 'max_month' => '']);

// upload in pieces
$piece = tempnam(sys_get_temp_dir(), 'lx');
$put = function (string $data, int $at, string $name = 'big.mdx', int $total = 10) use ($scfg, $piece) { file_put_contents($piece, $data); return lx_admin_chunk($scfg, $name, $at, $total, $piece); };
ok('the first piece is kept aside', $put('01234', 0) === ['received' => 5, 'done' => false] && !isset(lx_library_files($scfg)['big.mdx']));
ok('a piece at the wrong place reports where to continue', $put('01234', 0 + 3) === ['received' => 5, 'done' => false]);
ok('the last piece completes the file', $put('56789', 5) === ['received' => 10, 'done' => true] && file_get_contents("$libdir/big.mdx") === '0123456789');
throws('an existing file is not overwritten', 409, fn() => $put('x', 0));
throws('other file types are refused', 400, fn() => $put('x', 0, 'shell.php'));
throws('more data than announced is refused', 400, fn() => $put('0123456789X', 0, 'two.mdx'));
ok('a path is reduced to the file name', $put('ab', 0, '../../up.txt', 2)['done'] && is_file("$libdir/up.txt"));
unlink($piece);
array_map('unlink', glob("$libdir/*")); rmdir($libdir);

// Cafe Bazaar purchases
$pdo = fresh();
$bcfg = ['prices' => ['pro' => ['month' => 49000, 'year' => 490000]], 'bazaar_token' => 'secret-token-123'];
$pdo->exec("INSERT INTO users (email, pass_hash, created_at) VALUES ('a@b.co', 'x', '2026-01-01'), ('c@d.co', 'x', '2026-01-01')");
[$ua, $uc] = $pdo->query('SELECT id, email FROM users ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
$ua['id'] = (int)$ua['id']; $uc['id'] = (int)$uc['id'];
$asked = [];
$answer = [200, ['purchaseState' => 0]];
$GLOBALS['LEXIBOX_HTTP_GET'] = function (string $url, array $headers) use (&$asked, &$answer) { $asked[] = [$url, $headers]; return $answer; };
$buy = fn(array $u, string $sku, string $token) => lx_bazaar($pdo, $bcfg, $u, ['sku' => $sku, 'token' => $token]);
$r = $buy($ua, 'lexibox_pro_month', 'token-aaaaaa');
ok('a real Bazaar purchase activates Pro', $r['ok'] && $r['plan'] === 'pro' && strtotime($r['until']) > time() + 29 * 86400);
ok('Bazaar is asked with the package, product and secret header',
    str_ends_with($asked[0][0], '/validate/app.lexibox.desktop/inapp/lexibox_pro_month/purchases/token-aaaaaa/') && in_array('CAFEBAZAAR-PISHKHAN-API-SECRET: secret-token-123', $asked[0][1], true));
$again = $buy($ua, 'lexibox_pro_month', 'token-aaaaaa');
ok('the same purchase is given only once', $again['until'] === $r['until'] && count($asked) === 1);
throws('another account cannot reuse a purchase', 409, fn() => $buy($uc, 'lexibox_pro_month', 'token-aaaaaa'));
$r2 = $buy($ua, 'lexibox_pro_year', 'token-bbbbbb');
ok('buying again adds to the running plan', strtotime($r2['until']) > time() + 394 * 86400);
$answer = [200, ['purchaseState' => 1]];
throws('a refunded purchase gives nothing', 402, fn() => $buy($uc, 'lexibox_pro_month', 'token-cccccc'));
$answer = [404, ['error' => 'not_found']];
throws('an unknown purchase gives nothing', 400, fn() => $buy($uc, 'lexibox_pro_month', 'token-cccccc'));
$answer = [200, []];
throws('an answer without a state gives nothing', 402, fn() => $buy($uc, 'lexibox_pro_month', 'token-cccccc'));
$answer = [401, []];
throws('a refused API token is not the customer\'s fault', 502, fn() => $buy($uc, 'lexibox_pro_month', 'token-cccccc'));
throws('an unknown product is refused', 400, fn() => $buy($uc, 'lexibox_free_forever', 'token-cccccc'));
throws('a token that could change the address is refused', 400, fn() => $buy($uc, 'lexibox_pro_month', '../../x/y'));
throws('without the API token nothing is sold', 503, fn() => lx_bazaar($pdo, ['bazaar_token' => ''], $uc, ['sku' => 'lexibox_pro_month', 'token' => 'token-cccccc']));
ok('the app learns that Bazaar is on, not the token', lx_plans($bcfg)['bazaar'] === true && strpos(json_encode(lx_plans($bcfg)), 'secret-token') === false);
ok('nothing was given for the refused ones', lx_plan($pdo, $uc['id'])['plan'] === 'free');
$answer = [200, ['purchaseState' => 0]];
lx_set_plan($pdo, $uc['id'], 'max', 30);
throws('Pro waits while Max is running', 409, fn() => $buy($uc, 'lexibox_pro_month', 'token-dddddd'));
unset($GLOBALS['LEXIBOX_HTTP_GET']);

echo "\n$passed passed, $failed failed\n";
exit($failed ? 1 : 0);
