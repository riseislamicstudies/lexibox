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
    lx_lock_user($pdo, $uid);
    foreach (['sync_extra', 'entries', 'tokens', 'payments', 'owned'] as $t) $pdo->prepare("DELETE FROM $t WHERE user_id = ?")->execute([$uid]);
    $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$uid]);
    $pdo->commit();
}

/* ---------------------------------------------------------------- sync */

function lx_valid_id($id): bool { return is_string($id) && trim($id) === $id && $id !== '' && strlen($id) <= 64; }
function lx_valid_time($t): bool {
    if (!is_string($t) || !preg_match('/^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/D', $t, $m)) return false;
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
}
function lx_valid_card($e): bool {
    if (!is_array($e) || !lx_valid_id($e['id'] ?? null) || !lx_valid_time($e['updated'] ?? null)
        || !is_string($e['word'] ?? null) || trim($e['word']) === '' || !is_array($e['history'] ?? [])) return false;
    foreach (['definition','source','context','due','lastReview'] as $k) if (isset($e[$k]) && !is_string($e[$k])) return false;
    foreach (['reps','box','lapses'] as $k) if (isset($e[$k]) && !is_int($e[$k])) return false;
    foreach ($e['history'] ?? [] as $h) {
        if (!is_array($h) || !is_string($h['d'] ?? null) || !preg_match('/^\d{4}-\d\d-\d\d$/D', $h['d'])) return false;
        foreach (['id','at'] as $k) if (isset($h[$k]) && !is_scalar($h[$k])) return false;
    }
    return true;
}

// Serialize writers before any snapshot read. SQLite needs a write to acquire the reservation.
function lx_lock_user(PDO $pdo, int $uid): int {
    $sqlite = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    if ($sqlite) $pdo->prepare('UPDATE users SET seq=seq WHERE id=?')->execute([$uid]);
    $st = $pdo->prepare('SELECT seq FROM users WHERE id=?' . ($sqlite ? '' : ' FOR UPDATE'));
    $st->execute([$uid]);
    $seq = $st->fetchColumn();
    if ($seq === false) throw new ApiError(401, 'Sign in again.');
    return (int)$seq;
}

function lx_sync(PDO $pdo, array $cfg, array $user, array $in): array {
    $uid = $user['id'];
    $cursor = $in['cursor'] ?? 0;
    $cards = $in['entries'] ?? [];
    $deletes = $in['deleted'] ?? [];
    if (!is_int($cursor) || $cursor < 0 || !is_array($cards) || !is_array($deletes)) throw new ApiError(400, 'Invalid sync request.');
    if (count($cards) + count($deletes) > ($cfg['max_entries_per_request'] ?? 1000)) throw new ApiError(413, 'Send fewer items.');
    $pdo->beginTransaction();
    try {
        $seq = lx_lock_user($pdo, $uid);
        if ($cursor > $seq) throw new ApiError(409, 'Server history changed. Sign in again to reconcile your cards.');
        $get = $pdo->prepare('SELECT id,data,updated,deleted_at FROM entries WHERE user_id=? AND id=?');
        $ins = $pdo->prepare('INSERT INTO entries (user_id,id,data,updated,deleted_at,seq) VALUES (?,?,?,?,?,?)');
        $upd = $pdo->prepare('UPDATE entries SET data=?, updated=?, deleted_at=?, seq=? WHERE user_id=? AND id=?');
        $ack = ['entries'=>[], 'deleted'=>[]];
        $errors = $seen = $entries = $deleted = [];
        $count = null;
        foreach (['entries'=>$cards, 'deleted'=>$deletes] as $kind=>$items) {
            $del = $kind === 'deleted';
            foreach (array_values($items) as $i=>$e) {
                $id = $e['id'] ?? null;
                $reject = function ($reason) use (&$errors, $kind, $i, $id) {
                    $errors[] = ['kind'=>$kind, 'index'=>$i, 'id'=>is_string($id) ? $id : null, 'error'=>$reason];
                };
                if (!lx_valid_id($id) || ($del ? !lx_valid_time($e['at'] ?? null) : !lx_valid_card($e))) {
                    $reject('Invalid ID, timestamp or card fields.'); continue;
                }
                if (isset($seen[$id])) throw new ApiError(400, 'Duplicate change ID.');
                $seen[$id] = true;
                $json = $del ? '{}' : json_encode($e, JSON_UNESCAPED_UNICODE);
                if (!$json || strlen($json)>200000) { $reject('Card exceeds 200 KB.'); continue; }
                $get->execute([$uid, $id]);
                $cur = $get->fetch();
                if ($cur && $cur['id'] !== $id) { $reject('ID conflicts with another card.'); continue; }
                $at = $del ? $e['at'] : $e['updated'];
                $tomb = $del ? $at : null;
                if (!$cur) {
                    if ($count === null) {
                        $q = $pdo->prepare('SELECT COUNT(*) FROM entries WHERE user_id=?');
                        $q->execute([$uid]); $count = (int)$q->fetchColumn();
                    }
                    if ($count >= ($cfg['max_entries_per_user'] ?? 50000)) { $reject('Account card limit reached.'); continue; }
                    $ins->execute([$uid,$id,$json,$at,$tomb,++$seq]); $count++;
                } elseif ($cur['deleted_at'] !== null && $cur['deleted_at'] >= $at) {
                    if (!$del) $deleted[] = ['id'=>$id,'at'=>$cur['deleted_at']];
                } elseif ($del && $cur['updated'] > $at) {
                    $entries[] = json_decode($cur['data'], true);
                } else {
                    if (!$del && $cur['deleted_at'] === null) {
                        $merged = lx_merge_entry(json_decode($cur['data'], true), $e);
                        $at = $merged['updated'];
                        $mergedJson = json_encode($merged, JSON_UNESCAPED_UNICODE);
                        if (!$mergedJson || strlen($mergedJson)>200000) { $reject('Combined history exceeds 200 KB.'); continue; }
                        if ($mergedJson !== $json) $entries[] = $merged;
                        $json = $mergedJson;
                    }
                    if ($json !== $cur['data'] || $tomb !== $cur['deleted_at']) $upd->execute([$json,$at,$tomb,++$seq,$uid,$id]);
                }
                $ack[$kind][] = $id;
            }
        }
        if (($in['protocol'] ?? 1) !== 2) {
            foreach ($errors as $err) if ($err['error'] === 'Account card limit reached.') throw new ApiError(413, 'The card limit of this account is reached.');
        }
        $pdo->prepare('UPDATE users SET seq=? WHERE id=?')->execute([$seq,$uid]);
        // Advance from this exact page, never from a second query after commit.
        $q = $pdo->prepare('SELECT seq,id,data,deleted_at FROM entries WHERE user_id=? AND seq>? ORDER BY seq LIMIT 500');
        $q->execute([$uid,$cursor]);
        $bytes = 0;
        while ($r = $q->fetch()) {
            $cursor = (int)$r['seq'];
            if (isset($seen[$r['id']])) continue;
            if ($r['deleted_at'] !== null) $deleted[] = ['id'=>$r['id'],'at'=>$r['deleted_at']];
            else $entries[] = json_decode($r['data'], true);
            $bytes += strlen($r['data']);
            if ($bytes >= 2000000) break;
        }
        $q->closeCursor();
        $more = $cursor < $seq;
        $pdo->commit();
        return compact('ack','errors','entries','deleted','cursor','more');
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function lx_extra_valid(string $key, $v): bool {
    if (!is_array($v)) return false;
    if (str_starts_with($key,'n:')) {
        if(array_keys($v)!==['marks'] || !is_array($v['marks']) || array_values($v['marks'])!==$v['marks'] || strlen(json_encode($v))>60000)return false;
        foreach($v['marks'] as $m){
            if(!is_array($m) || array_diff(array_keys($m),['s','b','a','end','quote','note','pin']))return false;
            foreach(['s','b','a','end'] as $k){$x=$m[$k]??0;if(!is_int($x)||$x<0||$x>10000000)return false;}
            if(!isset($m['s'],$m['b'])||!is_string($m['quote']??'')||!is_string($m['note']??'')||!is_bool($m['pin']??false))return false;
        }
        return true;
    }
    if ($key === 'settings') {
        $iv = $v['intervals'] ?? null;
        return !array_diff(array_keys($v), ['intervals','scheduler','retention','sessionLimit','contextOnFront'])
            && is_array($iv) && count($iv)>0 && count($iv)<=100 && array_values($iv)===$iv
            && !array_filter($iv, fn($n)=>!is_int($n) || $n<1 || $n>365)
            && in_array($v['scheduler'] ?? null, ['leitner','fsrs'], true)
            && is_numeric($v['retention'] ?? null) && $v['retention']>=0.7 && $v['retention']<=0.97
            && is_int($v['sessionLimit'] ?? null) && $v['sessionLimit']>=0 && $v['sessionLimit']<=1000
            && is_bool($v['contextOnFront'] ?? null);
    }
    foreach (['s','b'] as $k) if (!is_int($v[$k] ?? null) || $v[$k]<0 || $v[$k]>10000000) return false;
    return !array_diff(array_keys($v), ['s','b','progress','a']) && is_int($v['a']??0) && ($v['a']??0)>=0 && is_numeric($v['progress'] ?? null) && $v['progress']>=0 && $v['progress']<=1;
}

// Read only keys requested by this device. Compare-and-set prevents stale readers overwriting progress.
function lx_sync_extra(PDO $pdo, array $user, array $in): array {
    $uid = $user['id'];
    $items = $in['items'] ?? null;
    if (!is_array($items) || count($items)>100) throw new ApiError(400, 'Invalid preference batch.');
    $pdo->beginTransaction();
    try {
        lx_lock_user($pdo, $uid);
        $get = $pdo->prepare('SELECT revision,payload FROM sync_extra WHERE user_id=? AND item_key=?');
        $put = $pdo->prepare('REPLACE INTO sync_extra (user_id,item_key,revision,payload) VALUES (?,?,?,?)');
        $out = [];
        foreach ($items as $item) {
            $key = $item['key'] ?? null;
            if (!is_string($key) || !preg_match('/^(settings|[bn]:[a-f0-9]{64})$/D', $key)) throw new ApiError(400, 'Invalid preference key.');
            $get->execute([$uid,$key]); $cur = $get->fetch();
            $rev = (int)($cur['revision'] ?? 0);
            $value = $cur ? json_decode($cur['payload'], true) : null;
            $conflict = false;
            if (isset($item['value'])) {
                if (!lx_extra_valid($key, $item['value'])) throw new ApiError(422, 'Invalid progress or study settings.');
                if (($item['revision'] ?? null) === $rev) {
                    if (!$cur) {
                        $q = $pdo->prepare('SELECT COUNT(*) FROM sync_extra WHERE user_id=?'); $q->execute([$uid]);
                        if ($q->fetchColumn() >= 5001) throw new ApiError(413, 'Reading progress limit reached.');
                    }
                    $value = $item['value'];
                    $put->execute([$uid,$key,++$rev,json_encode($value)]);
                } else $conflict = true;
            }
            $out[] = compact('key','value','conflict') + ['revision'=>$rev];
        }
        $pdo->commit();
        return ['items'=>$out];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}
