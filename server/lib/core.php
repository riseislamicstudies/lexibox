<?php
// Database, JSON replies, accounts and the sync merge. No framework; PHP 8+ with PDO.

const LX_VERSION = '1';

class ApiError extends Exception {
    public int $status;
    public string $apiCode;
    public function __construct(int $status, string $message, string $code = '') { parent::__construct($message); $this->status = $status; $this->apiCode = $code; }
}

function lx_pdo(array $cfg): PDO {
    $pdo = new PDO($cfg['db_dsn'], $cfg['db_user'] ?? null, $cfg['db_pass'] ?? null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    return $pdo;
}

function lx_now(): string { return gmdate('Y-m-d\TH:i:s') . '.000Z'; }

function lx_normalize_email(string $email): string {
    $email = strtolower(trim($email));
    if (strlen($email) > 190 || !filter_var($email, FILTER_VALIDATE_EMAIL)) throw new ApiError(400, 'Enter a valid email address.');
    return $email;
}

/* ---------------------------------------------------------------- throttling */

function lx_throttle_check(PDO $pdo, string $key, int $max = 10, int $window = 900): void {
    $st = $pdo->prepare('SELECT COUNT(*) FROM attempts WHERE k = ? AND at > ?');
    $st->execute([$key, time() - $window]);
    if ((int)$st->fetchColumn() >= $max) throw new ApiError(429, 'Too many attempts. Try again in a few minutes.');
}
function lx_throttle_hit(PDO $pdo, string $key): void {
    $pdo->prepare('INSERT INTO attempts (k, at) VALUES (?, ?)')->execute([$key, time()]);
    $pdo->prepare('DELETE FROM attempts WHERE at < ?')->execute([time() - 86400]);
}
function lx_throttle_clear(PDO $pdo, string $key): void {
    $pdo->prepare('DELETE FROM attempts WHERE k = ?')->execute([$key]);
}

/* ---------------------------------------------------------------- accounts */

function lx_new_token(PDO $pdo, int $userId, string $device): string {
    $token = bin2hex(random_bytes(32));
    $now = lx_now();
    $pdo->prepare('INSERT INTO tokens (user_id, token_hash, device_name, created_at, last_used) VALUES (?,?,?,?,?)')
        ->execute([$userId, hash('sha256', $token), mb_substr($device, 0, 100), $now, $now]);
    return $token;
}

function lx_register(PDO $pdo, array $cfg, array $in, string $ip): array {
    if (empty($cfg['allow_registration'])) throw new ApiError(403, 'Sign-up is closed.');
    $email = lx_normalize_email((string)($in['email'] ?? ''));
    $password = (string)($in['password'] ?? '');
    if (strlen($password) < 8) throw new ApiError(400, 'The password must be at least 8 characters.');
    if (strlen($password) > 200) throw new ApiError(400, 'The password is too long.');
    lx_throttle_check($pdo, 'reg:' . $ip, 20, 3600);
    $st = $pdo->prepare('SELECT id FROM users WHERE email = ?');
    $st->execute([$email]);
    if ($st->fetch()) { lx_throttle_hit($pdo, 'reg:' . $ip); throw new ApiError(409, 'This email already has an account. Sign in instead.'); }
    $pdo->prepare('INSERT INTO users (email, pass_hash, seq, created_at) VALUES (?,?,0,?)')
        ->execute([$email, password_hash($password, PASSWORD_DEFAULT), lx_now()]);
    $id = (int)$pdo->lastInsertId();
    lx_throttle_hit($pdo, 'reg:' . $ip);
    return ['token' => lx_new_token($pdo, $id, (string)($in['deviceName'] ?? '')), 'email' => $email];
}

function lx_login(PDO $pdo, array $in, string $ip): array {
    $email = lx_normalize_email((string)($in['email'] ?? ''));
    $password = (string)($in['password'] ?? '');
    $keys = ['login:ip:' . $ip, 'login:mail:' . $email];
    foreach ($keys as $k) lx_throttle_check($pdo, $k);
    $st = $pdo->prepare('SELECT * FROM users WHERE email = ?');
    $st->execute([$email]);
    $u = $st->fetch();
    // verify even for unknown emails so the reply time does not reveal whether an account exists
    $hash = $u ? $u['pass_hash'] : '$2y$10$abcdefghijklmnopqrstuuWmP3h6vFZ5aK3rX1sUOZc3j4kFq2yO2';
    $ok = password_verify($password, $hash);
    if (!$u || !$ok) {
        foreach ($keys as $k) lx_throttle_hit($pdo, $k);
        throw new ApiError(401, 'Wrong email or password.');
    }
    foreach ($keys as $k) lx_throttle_clear($pdo, $k);
    if (!empty($u['blocked'])) throw new ApiError(403, 'This account is blocked.', 'blocked');
    return ['token' => lx_new_token($pdo, (int)$u['id'], (string)($in['deviceName'] ?? '')), 'email' => $email];
}

/** The user behind a "Bearer ..." token, or an ApiError 401. */
function lx_auth(PDO $pdo, ?string $header): array {
    if (!$header || !preg_match('/^Bearer\s+([0-9a-f]{64})$/i', trim($header), $m)) throw new ApiError(401, 'Sign in again.');
    $st = $pdo->prepare('SELECT t.id AS token_id, u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?');
    $st->execute([hash('sha256', strtolower($m[1]))]);
    $row = $st->fetch();
    if (!$row) throw new ApiError(401, 'Sign in again.');
    if (!empty($row['blocked'])) throw new ApiError(403, 'This account is blocked.', 'blocked');
    $pdo->prepare('UPDATE tokens SET last_used = ? WHERE id = ?')->execute([lx_now(), $row['token_id']]);
    return ['id' => (int)$row['id'], 'email' => $row['email'], 'token_id' => (int)$row['token_id']];
}

function lx_logout(PDO $pdo, array $user): void {
    $pdo->prepare('DELETE FROM tokens WHERE id = ?')->execute([$user['token_id']]);
}

function lx_delete_account(PDO $pdo, array $user, array $in): void {
    $st = $pdo->prepare('SELECT pass_hash FROM users WHERE id = ?');
    $st->execute([$user['id']]);
    $u = $st->fetch();
    if (!$u || !password_verify((string)($in['password'] ?? ''), $u['pass_hash'])) throw new ApiError(401, 'Wrong password.');
    lx_remove_user($pdo, $user['id']);
}

/** Removes a user and everything stored for them. */
function lx_remove_user(PDO $pdo, int $uid): void {
    $pdo->beginTransaction();
    foreach (['entries', 'tokens', 'payments', 'owned'] as $t) $pdo->prepare("DELETE FROM $t WHERE user_id = ?")->execute([$uid]);
    $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$uid]);
    $pdo->commit();
}

/* ---------------------------------------------------------------- sync */

function lx_valid_id($id): bool { return is_string($id) && $id !== '' && strlen($id) <= 64; }
function lx_valid_time($t): bool { return is_string($t) && preg_match('/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/', $t) === 1; }

/**
 * One round of sync. Input: {cursor, entries: [card...], deleted: [{id, at}...]}.
 * Output: {cursor, entries: [...], deleted: [...]} = everything that changed on the server after `cursor`
 * apart from what this request itself just changed.
 */
function lx_sync(PDO $pdo, array $cfg, array $user, array $in): array {
    $uid = $user['id'];
    $cursor = max(0, (int)($in['cursor'] ?? 0));
    $entries = is_array($in['entries'] ?? null) ? $in['entries'] : [];
    $deleted = is_array($in['deleted'] ?? null) ? $in['deleted'] : [];
    $maxReq = (int)($cfg['max_entries_per_request'] ?? 1000);
    if (count($entries) + count($deleted) > $maxReq) throw new ApiError(413, 'Too many changes in one request; the app will send them in parts.');

    $pdo->beginTransaction();
    try {
        $st = $pdo->prepare('SELECT seq FROM users WHERE id = ?');
        $st->execute([$uid]);
        $seq = (int)$st->fetchColumn();
        $mine = [];                       // ids changed by this request
        $echo = [];                       // cards whose merged result differs from what the device sent

        $get = $pdo->prepare('SELECT data, updated, deleted_at FROM entries WHERE user_id = ? AND id = ?');
        $ins = $pdo->prepare('INSERT INTO entries (user_id, id, data, updated, deleted_at, seq) VALUES (?,?,?,?,?,?)');
        $upd = $pdo->prepare('UPDATE entries SET data = ?, updated = ?, deleted_at = ?, seq = ? WHERE user_id = ? AND id = ?');

        foreach ($entries as $e) {
            if (!is_array($e) || !lx_valid_id($e['id'] ?? null) || !lx_valid_time($e['updated'] ?? null)) continue;
            $json = json_encode($e, JSON_UNESCAPED_UNICODE);
            if ($json === false || strlen($json) > 200000) continue;
            $get->execute([$uid, $e['id']]);
            $cur = $get->fetch();
            if (!$cur) {
                $count = $pdo->prepare('SELECT COUNT(*) FROM entries WHERE user_id = ?');
                $count->execute([$uid]);
                if ((int)$count->fetchColumn() >= (int)($cfg['max_entries_per_user'] ?? 50000)) throw new ApiError(413, 'The card limit of this account is reached.');
                $ins->execute([$uid, $e['id'], $json, $e['updated'], null, ++$seq]);
                $mine[$e['id']] = true;
                continue;
            }
            if ($cur['deleted_at'] !== null && $cur['deleted_at'] >= $e['updated']) continue;   // deleted after this edit
            $old = json_decode($cur['data'], true) ?: [];
            $merged = lx_merge_entry($old, $e);
            $mjson = json_encode($merged, JSON_UNESCAPED_UNICODE);
            if ($mjson === $cur['data'] && $cur['deleted_at'] === null) continue;               // nothing new
            $upd->execute([$mjson, $merged['updated'], null, ++$seq, $uid, $e['id']]);
            $mine[$e['id']] = true;
            if ($mjson !== $json) $echo[] = $merged;
        }

        foreach ($deleted as $d) {
            if (!is_array($d) || !lx_valid_id($d['id'] ?? null) || !lx_valid_time($d['at'] ?? null)) continue;
            $get->execute([$uid, $d['id']]);
            $cur = $get->fetch();
            if (!$cur) {
                $ins->execute([$uid, $d['id'], '{}', $d['at'], $d['at'], ++$seq]);
                $mine[$d['id']] = true;
            } elseif ($cur['deleted_at'] === null && $d['at'] >= $cur['updated']) {
                $upd->execute(['{}', $cur['updated'], $d['at'], ++$seq, $uid, $d['id']]);
                $mine[$d['id']] = true;
            }                                                                                    // edited after the deletion: the edit stays
        }

        $pdo->prepare('UPDATE users SET seq = ? WHERE id = ?')->execute([$seq, $uid]);
        $pdo->commit();
    } catch (Throwable $t) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $t;
    }

    $st = $pdo->prepare('SELECT id, data, deleted_at FROM entries WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT 2000');
    $st->execute([$uid, $cursor]);
    $outEntries = [];
    $outDeleted = [];
    $newCursor = $cursor;
    $rows = $st->fetchAll();
    foreach ($echo as $m) $outEntries[] = $m;
    foreach ($rows as $r) {
        if (isset($mine[$r['id']])) continue;
        if ($r['deleted_at'] !== null) $outDeleted[] = ['id' => $r['id'], 'at' => $r['deleted_at']];
        else $outEntries[] = json_decode($r['data'], true);
    }
    // The cursor moves to the end of what was sent; if the page was full, the client asks again.
    $st2 = $pdo->prepare('SELECT MAX(seq) FROM (SELECT seq FROM entries WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT 2000) x');
    $st2->execute([$uid, $cursor]);
    $maxSeq = $st2->fetchColumn();
    if ($maxSeq !== null && $maxSeq !== false) $newCursor = (int)$maxSeq;
    $more = count($rows) >= 2000;
    return ['cursor' => $newCursor, 'entries' => $outEntries, 'deleted' => $outDeleted, 'more' => $more];
}
