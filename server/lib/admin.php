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
        'level'    => (string)lx_one($pdo, 'SELECT level FROM users WHERE id = ?', [$id]),
        'items'    => lx_all($pdo, 'SELECT i.id, i.title, i.type, o.source FROM owned o JOIN items i ON i.id = o.item_id WHERE o.user_id = ? ORDER BY o.created_at DESC', [$id]),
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
    if (in_array($action, ['plan', 'block', 'unblock', 'signout', 'device', 'password', 'delete', 'give', 'take'], true)) {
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
        case 'give':
            $item = lx_item($pdo, (int)($in['item'] ?? 0));
            if (!$item) throw new ApiError(404, 'این مورد پیدا نشد.');
            lx_give_item($pdo, $id, (int)$item['id'], 'grant');
            return '«' . $item['title'] . '» به کاربر داده شد.';
        case 'take':
            $pdo->prepare('DELETE FROM owned WHERE user_id = ? AND item_id = ?')->execute([$id, (int)($in['item'] ?? 0)]);
            return 'از کاربر گرفته شد.';
        case 'item':        // add (no id) or edit a store item
            return lx_admin_save_item($pdo, $cfg, $in);
        case 'item-delete':
            $pdo->prepare('DELETE FROM owned WHERE item_id = ?')->execute([(int)($in['item'] ?? 0)]);
            $pdo->prepare('DELETE FROM items WHERE id = ?')->execute([(int)($in['item'] ?? 0)]);
            return 'از فروشگاه حذف شد. فایل‌هایش روی سرور مانده‌اند.';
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
            foreach (['quarter','max_month','max_quarter','max_year'] as $key) {
                if(!array_key_exists($key,$in)) continue;
                $v=(int)$in[$key];$tier=$key==='quarter'?'pro':'max';$cycle=str_replace('max_','',$key);
                if ($v && $v<1000) throw new ApiError(400,'حداقل مبلغ ۱۰۰۰ تومان است.');
                if ($v) $prices[$tier][$cycle]=$v; else unset($prices[$tier][$cycle]);
            }
            $sale = [];
            $plans = ['month' => ['pro', 'month', 'Pro ماهانه'], 'quarter' => ['pro', 'quarter', 'Pro سه‌ماهه'], 'year' => ['pro', 'year', 'Pro سالانه'],
                'max_month' => ['max', 'month', 'Max ماهانه'], 'max_quarter' => ['max', 'quarter', 'Max سه‌ماهه'], 'max_year' => ['max', 'year', 'Max سالانه']];
            foreach ($plans as $key => [$tier, $period, $name]) {
                $pct = trim((string)($in["off_percent_$key"] ?? ''));
                $off = trim((string)($in["off_price_$key"] ?? ''));
                $by = (string)($in["off_by_$key"] ?? '');
                if ($by !== 'percent' && $by !== 'price') $by = $off !== '' ? 'price' : 'percent';
                $v = $by === 'price' ? $off : $pct;
                if ($v === '' || $v === '0') continue;
                $base = (int)($prices[$tier][$period] ?? 0);
                if (!$base) throw new ApiError(400, "برای تخفیف $name اول قیمت اصلی آن را بنویسید.");
                $v = ctype_digit($v) ? (int)$v : -1;
                if ($by === 'percent' && ($v < 1 || $v > 99)) throw new ApiError(400, "درصد تخفیف $name باید بین ۱ تا ۹۹ باشد.");
                if ($by === 'price' && ($v < 1000 || $v >= $base)) throw new ApiError(400, "قیمت با تخفیف $name باید حداقل ۱۰۰۰ تومان و کمتر از قیمت اصلی باشد.");
                if ($by === 'percent' && round($base * (100 - $v) / 100) < 1000) throw new ApiError(400, "قیمت $name بعد از تخفیف کمتر از ۱۰۰۰ تومان می‌شود.");
                $sale[$tier][$period] = [$by => $v];
            }
            lx_save_setting($pdo, 'prices', $prices);
            lx_save_setting($pdo, 'sale', $sale);
            $bazaar = trim((string)($in['bazaar_token'] ?? ''));
            if ($bazaar !== '' && !preg_match('/^[A-Za-z0-9._~+\/=\-]{8,600}$/', $bazaar)) throw new ApiError(400, 'توکن بازار درست نیست؛ آن را کامل و بدون فاصله کپی کنید.');
            lx_save_setting($pdo, 'zarinpal_merchant_id', $merchant);
            if (!empty($in['bazaar_off'])) lx_save_setting($pdo, 'bazaar_token', '');
            elseif ($bazaar !== '') lx_save_setting($pdo, 'bazaar_token', $bazaar);   // empty keeps the saved one
            lx_save_setting($pdo, 'app_url', $url);
            lx_save_setting($pdo, 'allow_registration', !empty($in['allow_registration']));
            lx_save_setting($pdo, 'require_plan_for_sync', !empty($in['require_plan']));
            return 'تنظیمات ذخیره شد.';
    }
    throw new ApiError(400, 'کار ناشناخته.');
}

/** Files in the library folder: name => size. */
function lx_library_files(array $cfg): array {
    $out = [];
    foreach (scandir(lx_library_dir($cfg)) ?: [] as $f) {
        if (lx_safe_name($f) && is_file(lx_library_dir($cfg) . '/' . $f)) $out[$f] = filesize(lx_library_dir($cfg) . '/' . $f);
    }
    return $out;
}

/** Creates or changes an item. 'file' is the dictionary (.mdx) or book; its .mdd files are found by name. */
function lx_admin_save_item(PDO $pdo, array $cfg, array $in): string {
    $id = (int)($in['item'] ?? 0);
    $old = $id ? lx_item($pdo, $id) : null;
    if ($id && !$old) throw new ApiError(404, 'این مورد پیدا نشد.');
    $title = trim((string)($in['title'] ?? ''));
    $desc = trim((string)($in['description'] ?? ''));
    $level = (string)($in['level'] ?? 'any');
    $price = (int)($in['price'] ?? 0);
    if ($title === '' || mb_strlen($title) > 200) throw new ApiError(400, 'عنوان را بنویسید (حداکثر ۲۰۰ نویسه).');
    if (mb_strlen($desc) > 2000) throw new ApiError(400, 'توضیح خیلی بلند است.');
    if ($level !== 'any' && !in_array($level, LX_LEVELS, true)) throw new ApiError(400, 'سطح نادرست است.');
    if ($price !== 0 && ($price < 1000 || $price > 100000000)) throw new ApiError(400, 'قیمت باید ۰ (رایگان) یا حداقل ۱۰۰۰ تومان باشد.');
    if ($old) {
        $files = $old['files'];
        $type = $old['type'];
    } else {
        $have = lx_library_files($cfg);
        $file = (string)($in['file'] ?? '');
        if (!isset($have[$file])) throw new ApiError(400, 'فایل را انتخاب کنید.');
        $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
        if ($ext === 'mdd') throw new ApiError(400, 'فایل اصلی دیکشنری .mdx است.');
        $type = $ext === 'mdx' ? 'dict' : 'book';
        $files = [$file];
        if ($type === 'dict') {
            $base = mb_strtolower(pathinfo($file, PATHINFO_FILENAME));
            foreach (array_keys($have) as $f) {     // name.mdd, name.1.mdd, ...
                if (preg_match('/^' . preg_quote($base, '/') . '(\.\d+)?\.mdd$/u', mb_strtolower($f))) $files[] = $f;
            }
        }
    }
    $row = [$type, $title, $desc, $level, $price, json_encode($files, JSON_UNESCAPED_UNICODE), !empty($in['active']) ? 1 : 0, (int)($in['sort'] ?? 0)];
    if ($old) {
        $pdo->prepare('UPDATE items SET type = ?, title = ?, description = ?, level = ?, price = ?, files = ?, active = ?, sort = ? WHERE id = ?')->execute(array_merge($row, [$id]));
        return 'ذخیره شد.';
    }
    $pdo->prepare('INSERT INTO items (type, title, description, level, price, files, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?)')->execute(array_merge($row, [lx_now()]));
    return 'به فروشگاه اضافه شد (' . count($files) . ' فایل).';
}

/** One uploaded file ($_FILES entry) into the library folder. */
function lx_admin_upload(array $cfg, array $f): string {
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        throw new ApiError(400, in_array($f['error'] ?? 0, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
            ? 'فایل از حد مجاز آپلود هاست بزرگ‌تر است. آن را با File Manager در پوشه‌ی library بگذارید.' : 'آپلود انجام نشد.');
    }
    $name = lx_safe_name(basename((string)$f['name']));
    if (!$name) throw new ApiError(400, 'فقط فایل‌های mdx، mdd، epub، docx، html، md و txt پذیرفته می‌شوند.');
    $dir = lx_library_dir($cfg);
    if (file_exists("$dir/$name")) throw new ApiError(409, 'فایلی با همین نام هست.');
    if (!move_uploaded_file($f['tmp_name'], "$dir/$name")) throw new ApiError(500, 'ذخیره نشد. دسترسی نوشتن پوشه‌ی library را بررسی کنید.');
    return 'فایل «' . $name . '» آپلود شد. حالا آن را به فروشگاه اضافه کنید.';
}

/**
 * One piece of a large upload (sent by admin.js). Pieces are appended to a hidden ".name.part" file, which gets
 * its real name when complete, so the host's upload limit does not matter. Returns ['received' => bytes, 'done' => bool];
 * when $offset is not where the file really ends, nothing is written and the caller continues from 'received'.
 */
function lx_admin_chunk(array $cfg, string $name, int $offset, int $total, string $chunkFile): array {
    $name = lx_safe_name(basename($name));
    if (!$name) throw new ApiError(400, 'فقط فایل‌های mdx، mdd، epub، docx، html، md و txt پذیرفته می‌شوند.');
    if ($total < 1 || $total > 4294967296 || $offset < 0) throw new ApiError(400, 'اندازه‌ی فایل نادرست است (حداکثر ۴ گیگابایت).');
    $dir = lx_library_dir($cfg);
    if (file_exists("$dir/$name")) throw new ApiError(409, 'فایلی با همین نام هست.');
    $part = "$dir/.$name.part";
    if ($offset === 0) {
        foreach (glob("$dir/.*.part") ?: [] as $old) if (filemtime($old) < time() - 172800) @unlink($old);   // abandoned uploads
    }
    clearstatcache();
    $have = $offset > 0 && is_file($part) ? filesize($part) : 0;
    if ($offset !== $have) return ['received' => $have, 'done' => false];
    $data = (string)file_get_contents($chunkFile);
    $len = strlen($data);
    if (!$len || $have + $len > $total) throw new ApiError(400, 'تکه‌ی فایل نادرست است.');
    if (@file_put_contents($part, $data, $offset ? FILE_APPEND | LOCK_EX : LOCK_EX) !== $len) {
        throw new ApiError(500, 'ذخیره نشد. فضای هاست و دسترسی نوشتن پوشه‌ی library را بررسی کنید.');
    }
    $have += $len;
    if ($have === $total && !rename($part, "$dir/$name")) throw new ApiError(500, 'ذخیره نشد.');
    return ['received' => $have, 'done' => $have === $total];
}
