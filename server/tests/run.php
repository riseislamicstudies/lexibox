<?php
// Server tests: php server/tests/run.php   (uses a throw-away SQLite database)
declare(strict_types=1);
require __DIR__ . '/../lib/merge.php';
require __DIR__ . '/../lib/core.php';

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
        foreach (['attempts', 'entries', 'tokens', 'users'] as $t) $pdo->exec("DROP TABLE IF EXISTS $t");
        foreach (array_filter(array_map('trim', explode(';', file_get_contents(__DIR__ . '/../schema.mysql.sql')))) as $stmt) $pdo->exec($stmt);
        return $pdo;
    }
    $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $pdo->exec(file_get_contents(__DIR__ . '/../schema.sqlite.sql'));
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
ok('two devices reviewing the same card: both reviews are kept', count($c1['history']) === 2 && $c1['reps'] === 1 && $c1['lapses'] === 1, json_encode($c1));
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

echo "\n$passed passed, $failed failed\n";
exit($failed ? 1 : 0);
