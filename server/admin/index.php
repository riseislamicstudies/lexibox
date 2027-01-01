<?php
// LexiBox admin panel:  https://YOUR-DOMAIN/.../api/admin/
// Sign in with "admin_password" from config.php, or with "setup_key" when that is not set.
declare(strict_types=1);

foreach (['core', 'merge', 'billing', 'settings', 'migrate', 'store', 'admin'] as $lib) require __DIR__ . '/../lib/' . $lib . '.php';

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function num($n): string { return number_format((float)$n); }

/** Gregorian -> Jalali (Persian calendar). */
function jalali(int $gy, int $gm, int $gd): array {
    $gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    $gy2 = $gm > 2 ? $gy + 1 : $gy;
    $days = 355666 + 365 * $gy + intdiv($gy2 + 3, 4) - intdiv($gy2 + 99, 100) + intdiv($gy2 + 399, 400) + $gd + $gdm[$gm - 1];
    $jy = -1595 + 33 * intdiv($days, 12053);
    $days %= 12053;
    $jy += 4 * intdiv($days, 1461);
    $days %= 1461;
    if ($days > 365) { $jy += intdiv($days - 1, 365); $days = ($days - 1) % 365; }
    $jm = $days < 186 ? 1 + intdiv($days, 31) : 7 + intdiv($days - 186, 30);
    $jd = 1 + ($days < 186 ? $days % 31 : ($days - 186) % 30);
    return [$jy, $jm, $jd];
}
/** A stored UTC time as a Persian date, Tehran time. */
function when(?string $iso, bool $time = false): string {
    if (!$iso) return '—';
    try { $d = (new DateTime($iso))->setTimezone(new DateTimeZone('Asia/Tehran')); } catch (Exception $e) { return h($iso); }
    [$y, $m, $day] = jalali((int)$d->format('Y'), (int)$d->format('n'), (int)$d->format('j'));
    return '<span dir="ltr">' . sprintf('%d/%02d/%02d', $y, $m, $day) . ($time ? ' ' . $d->format('H:i') : '') . '</span>';
}

function page(string $title, string $body, bool $signedIn = true, string $current = ''): void {
    $nav = '';
    if ($signedIn) {
        foreach (['home' => 'آمار', 'users' => 'کاربران', 'store' => 'فروشگاه', 'payments' => 'پرداخت‌ها', 'settings' => 'تنظیمات', 'updates' => 'آپدیت'] as $p => $t) {
            $nav .= '<a href="?p=' . $p . '"' . ($p === $current ? ' class="on"' : '') . '>' . $t . '</a>';
        }
        $nav = '<nav>' . $nav . '</nav>';
    }
    echo '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>' . h($title) . ' — LexiBox</title><style>
:root{--bg:#f6f5f1;--panel:#fff;--text:#1d232b;--muted:#69707a;--line:#e3e1da;--accent:#2f5d8a;--on:#fff;--bad:#b3362b;--good:#24704a}
@media (prefers-color-scheme:dark){:root{--bg:#14171c;--panel:#1d2229;--text:#e8e6e1;--muted:#9aa1ab;--line:#2e353f;--accent:#7fb0dd;--on:#10151b;--bad:#ff8a7d;--good:#6fd0a0}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.7 system-ui,Tahoma,sans-serif}
main{max-width:720px;margin:0 auto;padding:12px 14px 60px}h1{font-size:1.2rem;margin:8px 0}h2{font-size:1rem;margin:0 0 8px}
nav{position:sticky;top:0;display:flex;gap:4px;justify-content:center;flex-wrap:wrap;padding:8px;background:var(--panel);border-bottom:1px solid var(--line)}
nav a{padding:4px 12px;border-radius:999px;color:var(--muted);text-decoration:none}nav a.on{background:var(--accent);color:var(--on)}
a{color:var(--accent)}.box{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px;margin:10px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}.stat{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:10px 12px}
.stat b{display:block;font-size:1.35rem}.stat small,.muted{color:var(--muted);font-size:.84rem}
.row{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line);flex-wrap:wrap}.row:first-of-type{border-top:0}
.tag{display:inline-block;padding:0 8px;border-radius:999px;border:1px solid var(--line);font-size:.78rem}.tag.good{color:var(--good);border-color:var(--good)}.tag.bad{color:var(--bad);border-color:var(--bad)}
textarea,input,select,button{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:8px 10px;max-width:100%}
input[type=checkbox]{width:18px;height:18px}fieldset{border:1px solid var(--line);border-radius:12px;margin:10px 0;padding:4px 12px}label{display:block;margin:8px 0}label>input:not([type=checkbox]),label>select,label>textarea{display:block;width:100%}
button{background:var(--accent);color:var(--on);border-color:var(--accent);cursor:pointer}button.plain{background:none;color:var(--accent)}button.danger{background:none;color:var(--bad);border-color:var(--bad)}
form.inline{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.msg{border-radius:12px;padding:10px 12px;margin:10px 0;border:1px solid var(--good);color:var(--good)}.msg.err{border-color:var(--bad);color:var(--bad)}
.bars{display:flex;gap:4px;align-items:flex-end;height:90px;direction:ltr}.bars div{flex:1;text-align:center;font-size:.7rem;color:var(--muted)}.bars i{display:block;background:var(--accent);border-radius:4px 4px 0 0;min-height:2px}
.ltr{direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}
progress{width:100%;height:14px;accent-color:var(--accent)}
</style></head><body>' . $nav . '<main>' . $body . '</main>'
        . ($signedIn ? '<script src="admin.js?v=' . (int)@filemtime(__DIR__ . '/admin.js') . '"></script>' : '') . '</body></html>';
}

/* ---------------------------------------------------------------- setup and sign-in */

$configFile = __DIR__ . '/../config.php';
$cfg = $GLOBALS['LEXIBOX_CONFIG'] ?? (is_file($configFile) ? require $configFile : null);
if (!$cfg) { page('راه‌اندازی', '<div class="msg err">فایل config.php پیدا نشد. فایل config.sample.php را کپی کنید، اسمش را config.php بگذارید و اطلاعات دیتابیس را در آن بنویسید.</div>', false); exit; }

$secret = (string)($cfg['admin_password'] ?? '') !== '' ? (string)$cfg['admin_password'] : (string)($cfg['setup_key'] ?? '');
if ($secret === '' || $secret === 'CHANGE_THIS_TO_A_LONG_RANDOM_TEXT' || (strlen($secret) < 8 && empty($GLOBALS['LEXIBOX_CONFIG']))) {
    page('راه‌اندازی', '<div class="msg err">اول در config.php برای setup_key (یا admin_password) یک متن طولانی و مخصوص خودتان بنویسید.</div>', false);
    exit;
}

try { $pdo = lx_pdo($cfg); }
catch (Throwable $e) {
    error_log('LexiBox admin: ' . $e->getMessage());
    page('خطای دیتابیس', '<div class="msg err">به دیتابیس وصل نشد. db_dsn و db_user و db_pass را در config.php بررسی کنید.</div>', false);
    exit;
}

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_name('lxadmin');
session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => $https]);
ini_set('session.use_strict_mode', '1');
session_start();

$mark = hash('sha256', 'lx-admin|' . $secret);
$signedIn = ($_SESSION['mark'] ?? '') === $mark && time() - ($_SESSION['seen'] ?? 0) < 7200;
if ($signedIn) $_SESSION['seen'] = time();
if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
$csrf = '<input type="hidden" name="csrf" value="' . h($_SESSION['csrf']) . '">';
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
$csrfOk = $post && hash_equals($_SESSION['csrf'], (string)($_POST['csrf'] ?? ''));

function go(string $to, string $msg = '', bool $error = false): void {
    if ($msg !== '') $_SESSION['flash'] = [$msg, $error];
    header('Location: ' . $to, true, 303);
    exit;
}
// Relative links keep working wherever the folder is uploaded, but only with the trailing slash.
$path = (string)parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
if (preg_match('#/admin$#', $path)) { header('Location: ' . $path . '/', true, 302); exit; }

function json_out(array $data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
$chunk = $post && ($_POST['action'] ?? '') === 'chunk';
if ($chunk && (!$signedIn || !$csrfOk)) json_out(['error' => 'نشست تمام شده. صفحه را دوباره باز کنید و وارد شوید.'], 401);

if (!$signedIn) {
    $error = '';
    if ($post) {
        $key = 'admin:' . ($_SERVER['REMOTE_ADDR'] ?? '');
        try {
            try { lx_throttle_check($pdo, $key); } catch (PDOException $e) { /* tables not installed yet */ }
            if ($csrfOk && hash_equals($secret, (string)($_POST['password'] ?? ''))) {
                session_regenerate_id(true);
                $_SESSION['mark'] = $mark;
                $_SESSION['seen'] = time();
                go('?p=home');
            }
            try { lx_throttle_hit($pdo, $key); } catch (PDOException $e) { /* same */ }
            sleep(1);
            $error = 'رمز درست نیست.';
        } catch (ApiError $e) { $error = 'تلاش زیاد بود. چند دقیقه بعد دوباره امتحان کنید.'; }
    }
    page('ورود مدیر', '<h1>پنل مدیریت LexiBox</h1>' . ($error ? '<div class="msg err">' . h($error) . '</div>' : '')
        . '<form method="post" class="box">' . $csrf . '<label>رمز مدیر<input type="password" name="password" dir="ltr" required autocomplete="current-password"></label>'
        . '<button>ورود</button><p class="muted">رمز همان admin_password یا (اگر ننوشته‌اید) setup_key در config.php است.</p></form>', false);
    exit;
}

/* ---------------------------------------------------------------- buttons */

$p = (string)($_GET['p'] ?? 'home');
$id = (int)($_GET['id'] ?? 0);

if ($chunk) {
    try {
        $f = $_FILES['chunk'] ?? [];
        if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) throw new ApiError(400, 'آپلود انجام نشد.');
        $res = lx_admin_chunk(lx_load_settings($pdo, $cfg), (string)($_POST['name'] ?? ''), (int)($_POST['offset'] ?? 0), (int)($_POST['total'] ?? 0), $f['tmp_name']);
        if ($res['done'] && !empty($_POST['last'])) $_SESSION['flash'] = ['آپلود کامل شد. حالا فایل را به فروشگاه اضافه کنید.', false];
        json_out($res);
    } catch (ApiError $e) {
        json_out(['error' => $e->getMessage()], $e->status ?? 400);
    } catch (Throwable $e) {
        error_log('LexiBox admin: ' . $e->getMessage());
        json_out(['error' => 'انجام نشد.'], 500);
    }
}
if ($post && !$_POST && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) go('?p=store', 'فایل از حد مجاز آپلود هاست بزرگ‌تر است. آن را با File Manager در پوشه‌ی library بگذارید.', true);
if ($post) {
    $back = '?p=' . rawurlencode($p) . ($id ? '&id=' . $id : '');
    if (!$csrfOk) go($back, 'صفحه قدیمی بود. دوباره امتحان کنید.', true);
    $action = (string)($_POST['action'] ?? '');
    try {
        if ($action === 'logout') { $_SESSION = []; session_destroy(); header('Location: ?', true, 303); exit; }
        if ($action === 'migrate') {
            $done = lx_migrate($pdo);
            go($back, $done ? 'آپدیت‌ها نصب شد: ' . implode('، ', $done) : 'دیتابیس از قبل به‌روز است.');
        }
        if ($action === 'upload') go($back, lx_admin_upload($cfg, $_FILES['file'] ?? []));
        $msg = lx_admin_action($pdo, lx_load_settings($pdo, $cfg), $action, $_POST);
        go($action === 'delete' ? '?p=users' : ($action === 'item-delete' ? '?p=store' : $back), $msg);
    } catch (ApiError $e) {
        go($back, $e->getMessage(), true);
    } catch (Throwable $e) {
        error_log('LexiBox admin: ' . $e->getMessage());
        go($back, 'انجام نشد: ' . $e->getMessage(), true);      // only the signed-in admin sees this
    }
}

/* ---------------------------------------------------------------- pages */

$pending = lx_pending($pdo);
if ($pending && $p !== 'updates') go('?p=updates');          // the other pages need the newest tables

$cfg = lx_load_settings($pdo, $cfg);
$flash = '';
if (!empty($_SESSION['flash'])) { [$m, $err] = $_SESSION['flash']; unset($_SESSION['flash']); $flash = '<div class="msg' . ($err ? ' err' : '') . '">' . h($m) . '</div>'; }

function button(string $csrf, string $action, string $label, array $fields = [], string $class = ''): string {
    $f = '';
    foreach ($fields as $k => $v) $f .= '<input type="hidden" name="' . h($k) . '" value="' . h($v) . '">';
    return '<form method="post" class="inline">' . $csrf . $f . '<input type="hidden" name="action" value="' . h($action) . '"><button class="' . $class . '">' . h($label) . '</button></form>';
}
function statBox(string $label, string $value, string $sub = ''): string {
    return '<div class="stat"><small>' . h($label) . '</small><b>' . $value . '</b><small>' . h($sub) . '</small></div>';
}
function size($b): string { return '<span dir="ltr">' . ($b >= 1048576 ? number_format($b / 1048576, 1) . ' MB' : number_format(max(1, $b / 1024)) . ' KB') . '</span>'; }
function planTag(array $u): string {
    $active = $u['plan'] !== 'free' && $u['plan_until'] > lx_now();
    $t = $active ? '<span class="tag good">' . h(ucfirst($u['plan'])) . '</span>' : '<span class="tag">Free</span>';
    return $t . (!empty($u['blocked']) ? ' <span class="tag bad">مسدود</span>' : '');
}
function paymentRow(array $r, string $csrf, bool $who): string {
    $names = ['paid' => ['موفق', 'good'], 'pending' => ['در انتظار', ''], 'failed' => ['ناموفق', 'bad']];
    [$label, $cls] = $names[$r['status']] ?? [$r['status'], ''];
    $what = $r['plan'] === 'item' ? 'دیکشنری/کتاب' : h(ucfirst($r['plan'])) . ' ' . ($r['period'] === 'year' ? 'سالانه' : ($r['period']==='quarter'?'سه ماهه':'ماهانه'));
    return '<div class="row"><div>' . ($who && isset($r['email']) ? '<a class="ltr" href="?p=user&id=' . (int)$r['user_id'] . '">' . h($r['email']) . '</a><br>' : '')
        . '<b>' . num($r['amount']) . '</b> تومان · ' . $what
        . '<br><span class="muted">' . when($r['created_at'], true) . ($r['ref_id'] ? ' · کد پیگیری ' . h($r['ref_id']) : '') . '</span></div>'
        . '<div><span class="tag ' . $cls . '">' . h($label) . '</span> '
        . ($r['status'] === 'pending' ? button($csrf, 'recheck', 'بررسی دوباره', ['payment' => $r['id']], 'plain') : '') . '</div></div>';
}
function pager(int $total, int $page, string $base): string {
    $pages = (int)ceil($total / LX_PAGE);
    if ($pages <= 1) return '';
    return '<p>' . ($page > 1 ? '<a href="' . h($base . '&n=' . ($page - 1)) . '">→ قبلی</a> ' : '') . "صفحه‌ی $page از $pages"
        . ($page < $pages ? ' <a href="' . h($base . '&n=' . ($page + 1)) . '">بعدی ←</a>' : '') . '</p>';
}

$n = max(1, (int)($_GET['n'] ?? 1));
$levels = ['beginner' => 'مبتدی', 'intermediate' => 'متوسط', 'advanced' => 'پیشرفته'];
$body = '';

if ($p === 'updates') {
    $applied = lx_applied($pdo);
    $rows = '';
    foreach (lx_migrations() as $mid => $m) {
        $rows .= '<div class="row"><div>' . h($m['title']) . '<br><span class="muted ltr">' . h($mid) . '</span></div><div>'
            . (isset($applied[$mid]) ? '<span class="tag good">نصب شده</span> <span class="muted">' . when($applied[$mid]) . '</span>' : '<span class="tag bad">نصب نشده</span>') . '</div></div>';
    }
    $body = '<h1>آپدیت دیتابیس</h1>' . ($pending ? '<div class="msg err">' . count($pending) . ' آپدیت نصب نشده دارید. دکمه‌ی پایین را بزنید.</div>' : '')
        . '<div class="box">' . $rows . '</div>' . ($pending ? button($csrf, 'migrate', 'نصب آپدیت‌ها') : '<p class="muted">دیتابیس به‌روز است.</p>')
        . '<p class="muted">برای نسخه‌ی جدید: فایل‌های جدید را روی هاست آپلود کنید (config.php را نگه دارید) و همین‌جا دکمه را بزنید. پیش از آپدیت از دیتابیس در cPanel یک پشتیبان بگیرید.</p>';
    $title = 'آپدیت';
} elseif ($p === 'users') {
    $q = trim((string)($_GET['q'] ?? ''));
    $filter = (string)($_GET['f'] ?? 'all');
    [$rows, $total] = lx_admin_users($pdo, $q, $filter, $n);
    $opts = '';
    foreach (['all' => 'همه', 'paid' => 'اشتراک فعال', 'free' => 'رایگان', 'blocked' => 'مسدود'] as $k => $t) $opts .= '<option value="' . $k . '"' . ($k === $filter ? ' selected' : '') . '>' . $t . '</option>';
    $list = '';
    foreach ($rows as $u) {
        $list .= '<div class="row"><div><a class="ltr" href="?p=user&id=' . (int)$u['id'] . '">' . h($u['email']) . '</a><br><span class="muted">'
            . num($u['cards']) . ' کارت · عضویت ' . when($u['created_at']) . ' · آخرین استفاده ' . when($u['last_seen']) . '</span></div><div>' . planTag($u) . '</div></div>';
    }
    $body = '<h1>کاربران (' . num($total) . ')</h1><form method="get" class="inline box"><input type="hidden" name="p" value="users">'
        . '<input name="q" dir="ltr" placeholder="email" value="' . h($q) . '"><select name="f">' . $opts . '</select><button>جستجو</button></form>'
        . '<div class="box">' . ($list ?: '<p class="muted">کاربری پیدا نشد.</p>') . '</div>' . pager($total, $n, '?p=users&q=' . rawurlencode($q) . '&f=' . rawurlencode($filter));
    $title = 'کاربران';
} elseif ($p === 'user') {
    $u = lx_admin_user($pdo, $id);
    if (!$u) go('?p=users', 'این کاربر پیدا نشد.', true);
    $devices = '';
    foreach ($u['devices'] as $d) {
        $devices .= '<div class="row"><div>' . h($d['device_name'] ?: 'دستگاه') . '<br><span class="muted">ورود ' . when($d['created_at']) . ' · آخرین استفاده ' . when($d['last_used'], true) . '</span></div>'
            . button($csrf, 'device', 'خروج', ['id' => $id, 'device' => $d['id']], 'plain') . '</div>';
    }
    $pays = '';
    foreach ($u['payments'] as $r) $pays .= paymentRow($r, $csrf, false);
    $hid = $csrf . '<input type="hidden" name="id" value="' . $id . '">';
    $items = '';
    foreach ($u['items'] as $i) $items .= '<div class="row"><div>' . h($i['title']) . ' <span class="muted">' . ($i['source'] === 'buy' ? 'خریده' : 'هدیه') . '</span></div>' . button($csrf, 'take', 'گرفتن', ['id' => $id, 'item' => $i['id']], 'plain') . '</div>';
    $allItems = '';
    foreach (lx_all($pdo, 'SELECT id, title FROM items WHERE price > 0 ORDER BY sort, id') as $i) $allItems .= '<option value="' . (int)$i['id'] . '">' . h($i['title']) . '</option>';
    $body = '<h1 class="ltr">' . h($u['email']) . '</h1><div class="box">' . planTag($u)
        . ($u['plan'] !== 'free' ? ' <span class="muted">تا ' . when($u['plan_until']) . '</span>' : '')
        . '<br><span class="muted">' . num($u['cards']) . ' کارت همگام‌شده · عضویت ' . when($u['created_at'], true) . ' · سطح: ' . ($levels[$u['level']] ?? '—') . '</span></div>'
        . '<div class="box"><h2>دیکشنری‌ها و کتاب‌ها</h2>' . $items
        . ($allItems ? '<form method="post" class="inline">' . $hid . '<input type="hidden" name="action" value="give"><select name="item">' . $allItems . '</select><button>دادن به کاربر</button></form>' : '<p class="muted">فروشگاه خالی است.</p>') . '</div>'
        . '<div class="box"><h2>تغییر پلن</h2><form method="post" class="inline">' . $hid . '<input type="hidden" name="action" value="plan">'
        . '<select name="plan"><option value="pro">Pro</option><option value="max">Max</option><option value="free">Free (گرفتن اشتراک)</option></select>'
        . '<input type="number" name="days" value="30" min="1" max="3650" dir="ltr" style="width:90px"> روز <button>اعمال</button></form>'
        . '<p class="muted">اگر همان پلن فعال باشد، روزها به آخرش اضافه می‌شود.</p></div>'
        . '<div class="box"><h2>دستگاه‌ها (' . count($u['devices']) . ')</h2>' . ($devices ?: '<p class="muted">هیچ دستگاهی وارد نیست.</p>')
        . ($devices ? button($csrf, 'signout', 'خروج از همه', ['id' => $id], 'plain') : '') . '</div>'
        . '<div class="box"><h2>پرداخت‌ها</h2>' . ($pays ?: '<p class="muted">پرداختی ندارد.</p>') . '</div>'
        . '<div class="box"><h2>رمز جدید</h2><form method="post" class="inline">' . $hid . '<input type="hidden" name="action" value="password">'
        . '<input name="password" dir="ltr" minlength="8" required autocomplete="off" placeholder="حداقل ۸ نویسه"><button>تغییر رمز</button></form>'
        . '<p class="muted">برای کسی که رمزش را فراموش کرده. از همه‌ی دستگاه‌ها خارج می‌شود.</p></div>'
        . '<div class="box"><h2>' . ($u['blocked'] ? 'رفع مسدودی' : 'مسدودکردن') . '</h2>'
        . ($u['blocked'] ? button($csrf, 'unblock', 'رفع مسدودی', ['id' => $id]) : button($csrf, 'block', 'مسدودکردن کاربر', ['id' => $id], 'danger')) . '</div>'
        . '<div class="box"><h2>حذف کامل</h2><p class="muted">حساب، کارت‌های روی سرور و سابقه‌ی پرداخت پاک می‌شود و برنمی‌گردد. برای تأیید ایمیل کاربر را بنویسید.</p>'
        . '<form method="post" class="inline">' . $hid . '<input type="hidden" name="action" value="delete"><input name="confirm" dir="ltr" required autocomplete="off" placeholder="email"><button class="danger">حذف کاربر</button></form></div>';
    $title = 'کاربر';
    $p = 'users';
} elseif ($p === 'store' || $p === 'item') {
    $lib = lx_library_files($cfg);
    $levelOptions = function (string $sel) use ($levels) {
        $o = '';
        foreach (['any' => 'همه‌ی سطح‌ها'] + $levels as $k => $t) $o .= '<option value="' . $k . '"' . ($k === $sel ? ' selected' : '') . '>' . $t . '</option>';
        return $o;
    };
    $fields = fn(array $i) => '<label>عنوان<input name="title" required maxlength="200" value="' . h($i['title']) . '"></label>'
        . '<label>توضیح کوتاه<textarea name="description" rows="3" maxlength="2000">' . h($i['description']) . '</textarea></label>'
        . '<label>سطح<select name="level">' . $levelOptions($i['level']) . '</select></label>'
        . '<label>قیمت به تومان (۰ = رایگان)<input type="number" name="price" min="0" dir="ltr" value="' . (int)$i['price'] . '" required></label>'
        . '<label>ترتیب نمایش (کوچک‌تر = بالاتر)<input type="number" name="sort" dir="ltr" value="' . (int)$i['sort'] . '"></label>'
        . '<label><input type="checkbox" name="active" value="1"' . ($i['active'] ? ' checked' : '') . '> در فروشگاه نمایش داده شود</label>';
    if ($p === 'item') {
        $i = lx_item($pdo, $id);
        if (!$i) go('?p=store', 'این مورد پیدا نشد.', true);
        $files = '';
        foreach ($i['files'] as $f) $files .= '<div class="row"><span class="ltr">' . h($f) . '</span>' . (isset($lib[$f]) ? '<span class="muted">' . size($lib[$f]) . '</span>' : '<span class="tag bad">فایل نیست</span>') . '</div>';
        $body = '<h1>' . h($i['title']) . '</h1><form method="post" class="box">' . $csrf . '<input type="hidden" name="action" value="item"><input type="hidden" name="item" value="' . $id . '">' . $fields($i) . '<button>ذخیره</button></form>'
            . ((int)$i['price'] > 0 ? '<p class="box muted">شناسه‌ی این محصول در پیشخان بازار: <b dir="ltr">lexibox_item_' . (int)$id . '</b></p>' : '')
            . '<div class="box"><h2>فایل‌ها</h2>' . $files . '</div>' . button($csrf, 'item-delete', 'حذف از فروشگاه', ['item' => $id], 'danger')
            . '<p class="muted">برای پنهان‌کردن موقت، فقط تیک «نمایش» را بردارید. حذف، مالکیت خریداران را هم پاک می‌کند.</p>';
        $title = 'ویرایش';
    } else {
        $list = '';
        $used = [];
        foreach (lx_all($pdo, 'SELECT i.*, (SELECT COUNT(*) FROM owned o WHERE o.item_id = i.id) AS owners FROM items i ORDER BY sort, id') as $i) {
            $files = json_decode($i['files'], true) ?: [];
            foreach ($files as $f) $used[$f] = true;
            $missing = array_filter($files, fn($f) => !isset($lib[$f]));
            $list .= '<div class="row"><div><a href="?p=item&id=' . (int)$i['id'] . '">' . h($i['title']) . '</a><br><span class="muted">' . ($i['type'] === 'dict' ? 'دیکشنری' : 'کتاب') . ' · ' . ($levels[$i['level']] ?? 'همه‌ی سطح‌ها')
                . ($i['price'] > 0 ? ' · ' . num($i['owners']) . ' خریدار' : '') . '</span></div><div>' . ($i['price'] > 0 ? '<b>' . num($i['price']) . '</b> تومان' : '<span class="tag good">رایگان</span>')
                . (!$i['active'] ? ' <span class="tag">پنهان</span>' : '') . ($missing ? ' <span class="tag bad">فایل نیست</span>' : '') . '</div></div>';
        }
        $free = '';
        foreach ($lib as $f => $sz) if (!isset($used[$f]) && !str_ends_with(strtolower($f), '.mdd')) $free .= '<option value="' . h($f) . '">' . h($f) . ' (' . size($sz) . ')</option>';
        $body = '<h1>فروشگاه</h1><div class="box">' . ($list ?: '<p class="muted">هنوز چیزی در فروشگاه نیست.</p>') . '</div>'
            . '<div class="box"><h2>۱. آپلود فایل</h2><form method="post" enctype="multipart/form-data" class="inline" id="upload">' . $csrf . '<input type="hidden" name="action" value="upload"><input type="file" name="file" required><button>آپلود</button></form>'
            . '<div id="up-status" hidden><progress id="up-bar" max="1000" value="0"></progress><p id="up-text" class="muted"></p></div><p class="muted">فایل‌های بزرگ هم از همین‌جا آپلود می‌شوند (می‌توانید چند فایل را با هم انتخاب کنید). تا تمام‌شدن، صفحه را نبندید. فایل .mdd دیکشنری باید هم‌نام فایل .mdx باشد.</p></div>'
            . '<div class="box"><h2>۲. افزودن به فروشگاه</h2>' . ($free ? '<form method="post">' . $csrf . '<input type="hidden" name="action" value="item"><label>فایل<select name="file" dir="ltr">' . $free . '</select></label>'
                . $fields(['title' => '', 'description' => '', 'level' => 'any', 'price' => 0, 'sort' => 0, 'active' => 1]) . '<button>افزودن</button></form>' : '<p class="muted">فایل تازه‌ای در پوشه‌ی library نیست.</p>') . '</div>';
        $title = 'فروشگاه';
    }
    $p = 'store';
} elseif ($p === 'payments') {
    $status = (string)($_GET['f'] ?? 'all');
    [$rows, $total] = lx_admin_payments($pdo, $status, $n);
    $tabs = '';
    foreach (['all' => 'همه', 'paid' => 'موفق', 'pending' => 'در انتظار', 'failed' => 'ناموفق'] as $k => $t) $tabs .= ($k === $status ? '<b>' . $t . '</b>' : '<a href="?p=payments&f=' . $k . '">' . $t . '</a>') . ' &nbsp; ';
    $list = '';
    foreach ($rows as $r) $list .= paymentRow($r, $csrf, true);
    $body = '<h1>پرداخت‌ها (' . num($total) . ')</h1><p>' . $tabs . '</p><div class="box">' . ($list ?: '<p class="muted">هنوز پرداختی نیست.</p>') . '</div>' . pager($total, $n, '?p=payments&f=' . rawurlencode($status));
    $title = 'پرداخت‌ها';
} elseif ($p === 'settings') {
    $price = $cfg['prices']['pro'] ?? ['month' => 49000, 'year' => 490000];
    // $key is the name of the price box: month, quarter, year, max_month, ...
    $discount = function (string $key, string $label) use ($cfg) {
        $tier = str_starts_with($key, 'max_') ? 'max' : 'pro';
        $period = str_replace('max_', '', $key);
        $d = $cfg['sale'][$tier][$period] ?? [];
        $by = !empty($d['price']) ? 'price' : (!empty($d['percent']) ? 'percent' : '');
        $now = lx_discount((int)($cfg['prices'][$tier][$period] ?? 0), $d);
        return '<fieldset class="off" data-period="' . $key . '"><legend>تخفیف ' . $label . '</legend>'
            . '<input type="hidden" name="off_by_' . $key . '" value="' . $by . '">'
            . '<label>درصد تخفیف<input type="number" name="off_percent_' . $key . '" min="0" max="99" dir="ltr" value="' . ($now['percent'] ?: '') . '"></label>'
            . '<label>یا قیمت با تخفیف (تومان)<input type="number" name="off_price_' . $key . '" min="0" dir="ltr" value="' . ($now['percent'] ? $now['price'] : '') . '"></label>'
            . '<p class="muted off-note">' . ($now['percent'] ? 'الان: ' . num($now['price']) . ' به‌جای ' . num($now['base']) . ' تومان (' . $now['percent'] . '٪ تخفیف)' : 'بدون تخفیف') . '</p></fieldset>';
    };
    $check = fn(string $name, bool $on, string $label) => '<label><input type="checkbox" name="' . $name . '" value="1"' . ($on ? ' checked' : '') . '> ' . $label . '</label>';
    $body = '<h1>تنظیمات</h1><form method="post" class="box">' . $csrf . '<input type="hidden" name="action" value="settings">'
        . $check('allow_registration', !empty($cfg['allow_registration']), 'ثبت‌نام کاربر جدید باز باشد')
        . $check('require_plan', !array_key_exists('require_plan_for_sync', $cfg) || !empty($cfg['require_plan_for_sync']), 'همگام‌سازی فقط برای اشتراک‌دارها (خاموش = برای همه رایگان)')
        . '<label>قیمت Pro ماهانه (تومان)<input type="number" name="month" min="1000" dir="ltr" value="' . (int)$price['month'] . '" required></label>'
        . '<label>قیمت Pro سالانه (تومان)<input type="number" name="year" min="1000" dir="ltr" value="' . (int)$price['year'] . '" required></label>'
        . '<label>Pro سه‌ماهه (تومان، خالی یعنی غیرفعال)<input type="number" name="quarter" min="1000" value="'.h((string)($price['quarter']??'')).'"></label>'
        . '<p>Max فقط با تنظیم سرویس AI و سهمیه فعال می‌شود. خالی یعنی غیرفعال.</p>'
        . implode('',array_map(fn($k,$label)=>'<label>Max '.$label.'<input type="number" name="max_'.$k.'" min="1000" value="'.h((string)($cfg['prices']['max'][$k]??'')).'"></label>', ['month','quarter','year'],['ماهانه','سه‌ماهه','سالانه']))
        . $discount('month', 'Pro ماهانه') . $discount('quarter', 'Pro سه‌ماهه') . $discount('year', 'Pro سالانه')
        . $discount('max_month', 'Max ماهانه') . $discount('max_quarter', 'Max سه‌ماهه') . $discount('max_year', 'Max سالانه')
        . '<p class="muted">فقط یکی از دو خانه را پر کنید؛ دیگری خودکار حساب می‌شود. برای برداشتن تخفیف، خانه‌ها را خالی کنید.</p>'
        . '<label>مرچنت کد زرین‌پال (خالی = پرداخت خاموش)<input name="merchant" dir="ltr" autocomplete="off" value="' . h($cfg['zarinpal_merchant_id'] ?? '') . '"></label>'
        . '<h2>پرداخت درون‌برنامه‌ای بازار</h2>'
        . '<p class="muted">' . (!empty($cfg['bazaar_token']) ? 'توکن ثبت شده و پرداخت بازار روشن است. برای تغییر، توکن تازه را بنویسید.' : 'هنوز توکنی ثبت نشده؛ پرداخت بازار خاموش است.') . '</p>'
        . '<label>توکن «API پیشخان بازار»<input type="password" name="bazaar_token" dir="ltr" autocomplete="new-password"></label>'
        . (!empty($cfg['bazaar_token']) ? $check('bazaar_off', false, 'حذف توکن و خاموش‌کردن پرداخت بازار') : '')
        . '<p class="muted">شناسه‌ی محصولاتی که باید در پیشخان بازار بسازید:<br><span dir="ltr">lexibox_pro_month · lexibox_pro_quarter · lexibox_pro_year</span></p>'
        . '<label>آدرس نسخه‌ی وب (لینک برگشت بعد از پرداخت)<input name="app_url" dir="ltr" placeholder="https://" value="' . h($cfg['app_url'] ?? '') . '"></label>'
        . '<button>ذخیره</button></form><p class="muted">این تنظیمات بر config.php اولویت دارند.</p>';
    $title = 'تنظیمات';
} else {
    $p = 'home';
    $s = lx_admin_stats($pdo);
    $max = max(1, max($s['days']));
    $bars = '';
    foreach ($s['days'] as $d => $c) $bars .= '<div>' . ($c ?: '') . '<i style="height:' . (int)round($c * 55 / $max) . 'px"></i>' . (int)jalali((int)substr($d, 0, 4), (int)substr($d, 5, 2), (int)substr($d, 8, 2))[2] . '</div>';
    $body = '<h1>آمار</h1><div class="grid">'
        . statBox('کل کاربران', num($s['users']), '+' . num($s['new1']) . ' در ۲۴ ساعت')
        . statBox('کاربر جدید (۷ روز)', num($s['new7']), num($s['new30']) . ' در ۳۰ روز')
        . statBox('فعال (۷ روز)', num($s['active7']), num($s['active1']) . ' امروز · ' . num($s['active30']) . ' ماه')
        . statBox('اشتراک Pro فعال', num($s['pro']), 'Max: ' . num($s['max']))
        . statBox('رو به پایان (۷ روز)', num($s['expiring']), num($s['expired']) . ' تمام‌شده')
        . statBox('درآمد ۳۰ روز (تومان)', num($s['revenue30']), 'کل: ' . num($s['revenue']))
        . statBox('پرداخت موفق', num($s['paid']), num($s['pending']) . ' در انتظار · ' . num($s['failed']) . ' ناموفق')
        . statBox('کارت‌های همگام‌شده', num($s['cards']), num($s['blocked']) . ' کاربر مسدود')
        . '</div><div class="box"><h2>ثبت‌نام در ۱۴ روز اخیر</h2><div class="bars">' . $bars . '</div></div>'
        . button($csrf, 'logout', 'خروج از پنل', [], 'plain');
    $title = 'آمار';
}
page($title, $flash . $body, true, $p);
