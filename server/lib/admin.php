<?php
// What the admin panel reads and does (no HTML here). Card contents are never read: only counts.

function lx_ago(int $days): string { return gmdate('Y-m-d\TH:i:s', time() - $days * 86400) . '.000Z'; }

function lx_one(PDO $pdo, string $sql, array $args = []) {
    $st = $pdo->prepare($sql);
    $st->execute($args);
    return $st->fetchColumn();
}
function lx_all(PDO $pdo, string $sql, array $args = []): array {
    $st = $pdo->prepare($sql);
    $st->execute($args);
    return $st->fetchAll(PDO::FETCH_ASSOC);
}

function lx_admin_stats(PDO $pdo): array {
    $now = lx_now();
    $n = fn(string $sql, array $a = []) => (int)lx_one($pdo, $sql, $a);
    $days = [];
    for ($i = 13; $i >= 0; $i--) $days[gmdate('Y-m-d', time() - $i * 86400)] = 0;
    foreach (lx_all($pdo, 'SELECT SUBSTR(created_at, 1, 10) AS d, COUNT(*) AS c FROM users WHERE created_at >= ? GROUP BY SUBSTR(created_at, 1, 10)', [array_key_first($days)]) as $r) {
        if (isset($days[$r['d']])) $days[$r['d']] = (int)$r['c'];
    }
    return [
        'users'      => $n('SELECT COUNT(*) FROM users'),
        'new1'       => $n('SELECT COUNT(*) FROM users WHERE created_at >= ?', [lx_ago(1)]),
        'new7'       => $n('SELECT COUNT(*) FROM users WHERE created_at >= ?', [lx_ago(7)]),
        'new30'      => $n('SELECT COUNT(*) FROM users WHERE created_at >= ?', [lx_ago(30)]),
        'active1'    => $n('SELECT COUNT(DISTINCT user_id) FROM tokens WHERE last_used >= ?', [lx_ago(1)]),
        'active7'    => $n('SELECT COUNT(DISTINCT user_id) FROM tokens WHERE last_used >= ?', [lx_ago(7)]),
        'active30'   => $n('SELECT COUNT(DISTINCT user_id) FROM tokens WHERE last_used >= ?', [lx_ago(30)]),
        'pro'        => $n("SELECT COUNT(*) FROM users WHERE plan = 'pro' AND plan_until > ?", [$now]),
        'max'        => $n("SELECT COUNT(*) FROM users WHERE plan = 'max' AND plan_until > ?", [$now]),
        'expired'    => $n("SELECT COUNT(*) FROM users WHERE plan <> 'free' AND plan_until <= ?", [$now]),
        'expiring'   => $n("SELECT COUNT(*) FROM users WHERE plan <> 'free' AND plan_until > ? AND plan_until <= ?", [$now, lx_ago(-7)]),
        'blocked'    => $n('SELECT COUNT(*) FROM users WHERE blocked = 1'),
        'cards'      => $n('SELECT COUNT(*) FROM entries WHERE deleted_at IS NULL'),
        'revenue'    => $n("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'paid'"),
        'revenue30'  => $n("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'paid' AND paid_at >= ?", [lx_ago(30)]),
        'paid'       => $n("SELECT COUNT(*) FROM payments WHERE status = 'paid'"),
        'pending'    => $n("SELECT COUNT(*) FROM payments WHERE status = 'pending'"),
        'failed'     => $n("SELECT COUNT(*) FROM payments WHERE status = 'failed'"),
        'days'       => $days,
    ];
}

const LX_PAGE = 30;

/** $filter: all | paid | free | blocked. Returns [rows, total]. */
function lx_admin_users(PDO $pdo, string $q, string $filter, int $page): array {
    $where = [];
    $args = [];
    if ($q !== '') { $where[] = 'INSTR(u.email, ?) > 0'; $args[] = strtolower($q); }
    if ($filter === 'paid') { $where[] = "u.plan <> 'free' AND u.plan_until > ?"; $args[] = lx_now(); }
    if ($filter === 'free') { $where[] = "(u.plan = 'free' OR u.plan_until <= ?)"; $args[] = lx_now(); }
    if ($filter === 'blocked') $where[] = 'u.blocked = 1';
    $w = $where ? ' WHERE ' . implode(' AND ', $where) : '';
    $total = (int)lx_one($pdo, "SELECT COUNT(*) FROM users u$w", $args);
    $offset = max(0, $page - 1) * LX_PAGE;
    $rows = lx_all($pdo, "SELECT u.id, u.email, u.plan, u.plan_until, u.blocked, u.created_at,
        (SELECT COUNT(*) FROM entries e WHERE e.user_id = u.id AND e.deleted_at IS NULL) AS cards,
        (SELECT MAX(last_used) FROM tokens t WHERE t.user_id = u.id) AS last_seen
        FROM users u$w ORDER BY u.id DESC LIMIT " . LX_PAGE . " OFFSET $offset", $args);
    return [$rows, $total];
}

function lx_admin_user(PDO $pdo, int $id): ?array {
    $u = lx_all($pdo, 'SELECT id, email, plan, plan_until, blocked, created_at FROM users WHERE id = ?', [$id]);
    if (!$u) return null;
    return $u[0] + [
        'cards'    => (int)lx_one($pdo, 'SELECT COUNT(*) FROM entries WHERE user_id = ? AND deleted_at IS NULL', [$id]),
        'devices'  => lx_all($pdo, 'SELECT id, device_name, created_at, last_used FROM tokens WHERE user_id = ? ORDER BY last_used DESC', [$id]),
        'payments' => lx_all($pdo, 'SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC', [$id]),
    ];
}

/** $status: all | paid | pending | failed. Returns [rows, total]. */
function lx_admin_payments(PDO $pdo, string $status, int $page): array {
    $args = in_array($status, ['paid', 'pending', 'failed'], true) ? [$status] : [];
    $w = $args ? ' WHERE p.status = ?' : '';
    $total = (int)lx_one($pdo, "SELECT COUNT(*) FROM payments p$w", $args);
    $offset = max(0, $page - 1) * LX_PAGE;
    $rows = lx_all($pdo, "SELECT p.*, u.email FROM payments p LEFT JOIN users u ON u.id = p.user_id$w ORDER BY p.id DESC LIMIT " . LX_PAGE . " OFFSET $offset", $args);
    return [$rows, $total];
}

/** One button of the panel. Returns the message to show; problems are thrown as ApiError. */
function lx_admin_action(PDO $pdo, array $cfg, string $action, array $in): string {
    $id = (int)($in['id'] ?? 0);
    $user = null;
    if (in_array($action, ['plan', 'block', 'unblock', 'signout', 'device', 'password', 'delete'], true)) {
        $user = lx_admin_user($pdo, $id);
        if (!$user) throw new ApiError(404, 'این کاربر پیدا نشد.');
    }
    $signout = fn() => $pdo->prepare('DELETE FROM tokens WHERE user_id = ?')->execute([$id]);
    switch ($action) {
        case 'plan':
            $plan = (string)($in['plan'] ?? '');
            $days = (int)($in['days'] ?? 0);
            if ($plan !== 'free' && ($days < 1 || $days > 3650)) throw new ApiError(400, 'تعداد روز باید بین ۱ و ۳۶۵۰ باشد.');
            lx_grant($pdo, ['email' => $user['email'], 'plan' => $plan, 'days' => $days]);
            return 'پلن کاربر تغییر کرد.';
        case 'block':
            $pdo->prepare('UPDATE users SET blocked = 1 WHERE id = ?')->execute([$id]);
            $signout();
            return 'کاربر مسدود شد و از همه‌ی دستگاه‌ها خارج شد.';
        case 'unblock':
            $pdo->prepare('UPDATE users SET blocked = 0 WHERE id = ?')->execute([$id]);
            return 'کاربر از مسدودی خارج شد.';
        case 'signout':
            $signout();
            return 'کاربر از همه‌ی دستگاه‌ها خارج شد.';
        case 'device':
            $pdo->prepare('DELETE FROM tokens WHERE id = ? AND user_id = ?')->execute([(int)($in['device'] ?? 0), $id]);
            return 'دستگاه خارج شد.';
        case 'password':
            $pw = (string)($in['password'] ?? '');
            if (strlen($pw) < 8 || strlen($pw) > 200) throw new ApiError(400, 'رمز باید حداقل ۸ نویسه باشد.');
            $pdo->prepare('UPDATE users SET pass_hash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_DEFAULT), $id]);
            $signout();
            return 'رمز عوض شد. رمز جدید را به کاربر بدهید؛ باید دوباره وارد شود.';
        case 'delete':
            if (strtolower(trim((string)($in['confirm'] ?? ''))) !== $user['email']) throw new ApiError(400, 'برای حذف، ایمیل کاربر را دقیق بنویسید.');
            lx_remove_user($pdo, $id);
            return 'کاربر و همه‌ی داده‌هایش حذف شد.';
        case 'recheck':     // the customer paid but never came back from the gateway
            $st = $pdo->prepare("SELECT authority FROM payments WHERE id = ? AND status = 'pending'");
            $st->execute([(int)($in['payment'] ?? 0)]);
            $authority = $st->fetchColumn();
            if (!$authority) throw new ApiError(400, 'این پرداخت در انتظار نیست.');
            if (empty($cfg['zarinpal_merchant_id'])) throw new ApiError(400, 'مرچنت زرین‌پال تنظیم نشده است.');
            $r = lx_pay_return($pdo, $cfg, ['Authority' => $authority, 'Status' => 'OK']);
            if (!$r['ok']) throw new ApiError(400, 'زرین‌پال این پرداخت را تأیید نکرد.');
            return 'پرداخت تأیید شد و اشتراک فعال شد.';
        case 'settings':
            $month = (int)($in['month'] ?? 0);
            $year = (int)($in['year'] ?? 0);
            if ($month < 1000 || $year < 1000) throw new ApiError(400, 'قیمت‌ها باید حداقل ۱۰۰۰ تومان باشند.');
            $merchant = trim((string)($in['merchant'] ?? ''));
            if (strlen($merchant) > 80) throw new ApiError(400, 'مرچنت کد خیلی بلند است.');
            $url = trim((string)($in['app_url'] ?? ''));
            if ($url !== '' && !preg_match('#^https?://\S+$#', $url)) throw new ApiError(400, 'آدرس برنامه باید با https:// شروع شود.');
            $prices = is_array($cfg['prices'] ?? null) ? $cfg['prices'] : [];
            $prices['pro'] = ['month' => $month, 'year' => $year];
            lx_save_setting($pdo, 'prices', $prices);
            lx_save_setting($pdo, 'zarinpal_merchant_id', $merchant);
            lx_save_setting($pdo, 'app_url', $url);
            lx_save_setting($pdo, 'allow_registration', !empty($in['allow_registration']));
            lx_save_setting($pdo, 'require_plan_for_sync', !empty($in['require_plan']));
            return 'تنظیمات ذخیره شد.';
    }
    throw new ApiError(400, 'کار ناشناخته.');
}
