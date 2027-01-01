<?php
// Plans and payment (Zarinpal). Prices are in Toman and live in config.php.

const LX_PLAN_RANK = ['free' => 0, 'pro' => 1, 'max' => 2];

/** The plan a user has right now. A plan that has run out counts as free. */
function lx_plan(PDO $pdo, int $uid): array {
    $st = $pdo->prepare('SELECT plan, plan_until FROM users WHERE id = ?');
    $st->execute([$uid]);
    $u = $st->fetch();
    $plan = $u ? (string)$u['plan'] : 'free';
    $until = $u && $u['plan_until'] ? (string)$u['plan_until'] : null;
    $active = $plan !== 'free' && $until !== null && $until > lx_now();
    return ['plan' => $active ? $plan : 'free', 'until' => $active ? $until : null, 'expired' => $plan !== 'free' && !$active];
}

function lx_require_plan(PDO $pdo, array $cfg, array $user, string $need): void {
    if ($need === 'pro' && array_key_exists('require_plan_for_sync', $cfg) && !$cfg['require_plan_for_sync']) return;
    $have = lx_plan($pdo, $user['id'])['plan'];
    if ((LX_PLAN_RANK[$have] ?? 0) < (LX_PLAN_RANK[$need] ?? 99)) {
        throw new ApiError(402, 'Syncing between devices is part of the Pro plan.', 'plan');
    }
}

function lx_set_plan(PDO $pdo, int $uid, string $plan, int $days): string {
    $cur = lx_plan($pdo, $uid);
    $from = ($cur['plan'] === $plan && $cur['until']) ? max(strtotime($cur['until']), time()) : time();
    $until = gmdate('Y-m-d\TH:i:s', $from + $days * 86400) . '.000Z';
    $pdo->prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?')->execute([$plan, $until, $uid]);
    return $until;
}

/** What the apps show on the upgrade screen. */
/**
 * The price of one plan and period, with its discount if there is one.
 * A discount is saved as ['percent' => 20] or ['price' => 39000]; the other number is computed from the base price.
 * Returns ['base' => int, 'price' => int (what is charged), 'percent' => int (0 = no discount)].
 */
function lx_ai_ready(array $cfg): bool {
    $a = $cfg['ai'] ?? [];
    return !empty($a['key']) && !empty($a['model']) && str_starts_with($a['endpoint'] ?? '', 'https://') && function_exists('curl_init');
}
/** Applies a saved discount (['percent' => n] or ['price' => n]) to a base price. */
function lx_discount(int $base, ?array $d): array {
    $price = $base;
    if (!empty($d['price'])) $price = (int)$d['price'];
    elseif (!empty($d['percent'])) $price = (int)round($base * (100 - (int)$d['percent']) / 100);
    if ($price < 1000 || $price >= $base) return ['base' => $base, 'price' => $base, 'percent' => 0];
    return ['base' => $base, 'price' => $price, 'percent' => (int)max(1, round(($base - $price) * 100 / $base))];
}
function lx_price(array $cfg, string $plan, string $period): ?array {
    if ($plan === 'max' && (!lx_ai_ready($cfg) || empty($cfg['ai']['monthly']['max']))) return null;
    if (!in_array($period,['month','quarter','year'],true) || !in_array($plan,['pro','max'],true)) return null;
    $base = $cfg['prices'][$plan][$period] ?? null;
    if (!is_int($base) || $base < 1000) return null;
    return lx_discount($base, $cfg['sale'][$plan][$period] ?? null);
}

function lx_plans(array $cfg): array {
    $prices = []; $discounts = [];
    foreach ($cfg['prices'] ?? [] as $plan => $periods) {
        foreach (array_keys((array)$periods) as $period) {
            $p = lx_price($cfg, (string)$plan, (string)$period);
            if (!$p) continue;
            $prices[$plan][$period] = $p['price'];          // what is charged, so older apps also show the right number
            if ($p['percent']) $discounts[$plan][$period] = ['base' => $p['base'], 'percent' => $p['percent']];
        }
    }
    return [
        'currency' => 'تومان',
        'payments' => !empty($cfg['zarinpal_merchant_id']),
        'bazaar' => !empty($cfg['bazaar_token']),
        'prices' => $prices,
        'discounts' => $discounts ?: new stdClass(),
        'ai' => lx_ai_ready($cfg) && max(array_map('intval', array_values($cfg['ai']['monthly'] ?? [0])) ?: [0]) > 0,
    ];
}

function lx_account(PDO $pdo, array $user): array {
    $p = lx_plan($pdo, $user['id']);
    $level = null;
    try { $st = $pdo->prepare('SELECT level FROM users WHERE id = ?'); $st->execute([$user['id']]); $level = $st->fetchColumn() ?: null; }
    catch (PDOException $e) { /* database not updated yet */ }
    return ['email' => $user['email'], 'plan' => $p['plan'], 'until' => $p['until'], 'expired' => $p['expired'], 'level' => $level];
}

/** POST JSON to the gateway; tests replace this with $GLOBALS['LEXIBOX_HTTP']. */
function lx_post_json(string $url, array $body): array {
    if (isset($GLOBALS['LEXIBOX_HTTP'])) return ($GLOBALS['LEXIBOX_HTTP'])($url, $body);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 25, CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
        CURLOPT_POSTFIELDS => json_encode($body),
    ]);
    $out = curl_exec($ch);
    $err = curl_error($ch);
    curl_close($ch);
    if ($out === false) throw new ApiError(502, 'The payment gateway did not answer: ' . $err);
    $j = json_decode((string)$out, true);
    return is_array($j) ? $j : [];
}

function lx_public_url(array $cfg): string {
    if (!empty($cfg['public_url'])) return rtrim((string)$cfg['public_url'], '/');
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    return ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/\\');
}

/** Starts a payment: returns the gateway page the app must open. */
function lx_checkout(PDO $pdo, array $cfg, array $user, array $in): array {
    $plan = (string)($in['plan'] ?? '');
    $period = (string)($in['period'] ?? '');
    if ($plan==='pro' && lx_plan($pdo,(int)$user['id'])['plan']==='max') throw new ApiError(409,'Wait for Max to expire before switching to Pro.');
    $amount = lx_price($cfg, $plan, $period)['price'] ?? null;
    if ($amount === null) throw new ApiError(400, 'This plan cannot be bought.');
    if (empty($cfg['zarinpal_merchant_id'])) throw new ApiError(503, 'Payments are not set up yet.');
    [$url, $authority] = lx_gateway_start($cfg, $user, $amount, 'LexiBox ' . strtoupper($plan) . ' - ' . ($period === 'year' ? '1 year' : ($period === 'quarter' ? '3 months' : '1 month')));
    $pdo->prepare('INSERT INTO payments (user_id, plan, period, amount, authority, status, created_at) VALUES (?,?,?,?,?,?,?)')
        ->execute([$user['id'], $plan, $period, $amount, $authority, 'pending', lx_now()]);
    return ['url' => $url];
}

/** Asks Zarinpal for a payment page. Returns [page address, authority]. */
function lx_gateway_start(array $cfg, array $user, int $amount, string $description): array {
    $api = rtrim((string)($cfg['zarinpal_api'] ?? 'https://payment.zarinpal.com'), '/');
    $pay = rtrim((string)($cfg['zarinpal_pay'] ?? 'https://payment.zarinpal.com/pg/StartPay'), '/');
    $res = lx_post_json($api . '/pg/v4/payment/request.json', [
        'merchant_id' => $cfg['zarinpal_merchant_id'],
        'amount' => $amount,
        'currency' => 'IRT',
        'callback_url' => lx_public_url($cfg) . '/index.php?r=pay-return',
        'description' => $description,
        'metadata' => ['email' => $user['email']],
    ]);
    $data = is_array($res['data'] ?? null) ? $res['data'] : [];
    if ((int)($data['code'] ?? 0) !== 100 || empty($data['authority'])) {
        throw new ApiError(502, 'The payment gateway refused the request. Try again later.');
    }
    $authority = (string)$data['authority'];
    return [$pay . '/' . rawurlencode($authority), $authority];
}

/** Buying one dictionary or book. */
function lx_buy_item(PDO $pdo, array $cfg, array $user, array $in): array {
    $item = lx_item($pdo, (int)($in['item'] ?? 0));
    if (!$item || !(int)$item['active'] || (int)$item['price'] < 1000) throw new ApiError(400, 'This item cannot be bought.');
    if (lx_owns($pdo, $user['id'], (int)$item['id'])) throw new ApiError(409, 'You already have this item.');
    if (empty($cfg['zarinpal_merchant_id'])) throw new ApiError(503, 'Payments are not set up yet.');
    [$url, $authority] = lx_gateway_start($cfg, $user, (int)$item['price'], 'LexiBox: ' . $item['title']);
    $pdo->prepare('INSERT INTO payments (user_id, plan, period, amount, authority, status, created_at, item_id) VALUES (?,?,?,?,?,?,?,?)')
        ->execute([$user['id'], 'item', 'once', (int)$item['price'], $authority, 'pending', lx_now(), (int)$item['id']]);
    return ['url' => $url];
}

/**
 * The gateway sends the customer back here. Always asks the gateway again (verify) before giving the plan,
 * and gives it only once per payment. Returns ['ok' => bool, 'message' => ..., 'ref' => ...].
 */
function lx_pay_return(PDO $pdo, array $cfg, array $query): array {
    $authority = (string)($query['Authority'] ?? '');
    $st = $pdo->prepare('SELECT * FROM payments WHERE authority = ?');
    $st->execute([$authority]);
    $p = $authority === '' ? false : $st->fetch();
    if (!$p) return ['ok' => false, 'message' => 'This payment was not found.'];
    if ($p['status'] === 'paid') return ['ok' => true, 'message' => 'This payment was already confirmed.', 'ref' => $p['ref_id']];
    if (strtoupper((string)($query['Status'] ?? '')) !== 'OK') {
        $pdo->prepare("UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'pending'")->execute([$p['id']]);
        return ['ok' => false, 'message' => 'The payment was cancelled or failed. Nothing was charged.'];
    }
    $api = rtrim((string)($cfg['zarinpal_api'] ?? 'https://payment.zarinpal.com'), '/');
    $res = lx_post_json($api . '/pg/v4/payment/verify.json', [
        'merchant_id' => $cfg['zarinpal_merchant_id'] ?? '',
        'amount' => (int)$p['amount'],
        'authority' => $authority,
    ]);
    $data = is_array($res['data'] ?? null) ? $res['data'] : [];
    $code = (int)($data['code'] ?? 0);
    if ($code !== 100 && $code !== 101) {
        $pdo->prepare("UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'pending'")->execute([$p['id']]);
        return ['ok' => false, 'message' => 'The payment could not be confirmed.'];
    }
    $ref = (string)($data['ref_id'] ?? '');
    $pdo->beginTransaction();
    $n = $pdo->prepare("UPDATE payments SET status = 'paid', ref_id = ?, paid_at = ? WHERE id = ? AND status = 'pending'");
    $n->execute([$ref, lx_now(), $p['id']]);
    if ($n->rowCount() === 1) {
        if ($p['plan'] === 'item') lx_give_item($pdo, (int)$p['user_id'], (int)$p['item_id'], 'buy');
        else lx_set_plan($pdo, (int)$p['user_id'], (string)$p['plan'], $p['period'] === 'year' ? 365 : ($p['period'] === 'quarter' ? 90 : 30));
    }
    $pdo->commit();
    return ['ok' => true, 'message' => 'Payment confirmed.', 'ref' => $ref];
}

/** The page the customer sees after paying (a browser page, not the app). */
function lx_pay_page(array $cfg, array $r): string {
    $ok = $r['ok'];
    $ref = !empty($r['ref']) ? '<p>کد پیگیری: <b dir="ltr">' . htmlspecialchars((string)$r['ref']) . '</b></p>' : '';
    $app = !empty($cfg['app_url']) ? '<p><a href="' . htmlspecialchars((string)$cfg['app_url']) . '">باز کردن LexiBox</a></p>' : '';
    return '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>LexiBox</title><body style="font-family:system-ui,Tahoma,sans-serif;max-width:420px;margin:12vh auto;padding:0 20px;text-align:center">'
        . '<div style="font-size:56px">' . ($ok ? '✅' : '⚠️') . '</div>'
        . '<h2>' . ($ok ? 'پرداخت موفق بود' : 'پرداخت انجام نشد') . '</h2>'
        . '<p>' . ($ok ? 'خرید شما ثبت شد. به برنامه‌ی LexiBox برگردید؛ چند ثانیه بعد خودکار به‌روز می‌شود.' : 'اگر مبلغی کسر شده باشد، تا ۷۲ ساعت به حساب شما برمی‌گردد.') . '</p>'
        . $ref . $app . '</body></html>';
}

/* ------------------------------------------------------------------ Cafe Bazaar purchases */

/** GET from Bazaar with the API token; tests replace this with $GLOBALS['LEXIBOX_HTTP_GET']. Returns [status, json]. */
function lx_get_json(string $url, array $headers): array {
    if (isset($GLOBALS['LEXIBOX_HTTP_GET'])) return ($GLOBALS['LEXIBOX_HTTP_GET'])($url, $headers);
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 25, CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_FOLLOWLOCATION => false]);
    $out = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($out === false) throw new ApiError(502, 'Cafe Bazaar did not answer: ' . $err);
    $j = json_decode((string)$out, true);
    return [$status, is_array($j) ? $j : []];
}

/**
 * The product ids to create in the Bazaar panel:
 * lexibox_pro_month, lexibox_pro_quarter, lexibox_pro_year (and lexibox_max_...), lexibox_item_<number>.
 */
function lx_bazaar_product(string $sku): ?array {
    if (preg_match('/^lexibox_(pro|max)_(month|quarter|year)$/', $sku, $m)) return ['plan' => $m[1], 'period' => $m[2], 'item' => null];
    if (preg_match('/^lexibox_item_([1-9]\d{0,8})$/', $sku, $m)) return ['plan' => 'item', 'period' => 'once', 'item' => (int)$m[1]];
    return null;
}

/**
 * The app reports a Bazaar purchase. Bazaar is asked whether it is real, and it is given to one account, once.
 * The app uses the purchase up ("consumes" it) only after this answered ok, so nothing is lost on a bad connection.
 */
function lx_bazaar(PDO $pdo, array $cfg, array $user, array $in): array {
    $sku = (string)($in['sku'] ?? '');
    $token = (string)($in['token'] ?? '');
    $prod = lx_bazaar_product($sku);
    if (!$prod || !preg_match('/^[A-Za-z0-9._\-]{6,300}$/', $token)) throw new ApiError(400, 'This purchase is not valid.');
    if (empty($cfg['bazaar_token'])) throw new ApiError(503, 'Payments are not set up yet.');

    $key = hash('sha256', 'bazaar:' . $token);
    $seen = $pdo->prepare('SELECT user_id FROM payments WHERE authority = ?');
    $seen->execute([$key]);
    $owner = $seen->fetchColumn();
    if ($owner !== false) {
        if ((int)$owner !== (int)$user['id']) throw new ApiError(409, 'This purchase belongs to another account.');
        return ['ok' => true] + lx_account($pdo, $user);
    }

    $package = (string)($cfg['bazaar_package'] ?? 'app.lexibox.desktop');
    [$status, $res] = lx_get_json('https://pardakht.cafebazaar.ir/devapi/v2/api/validate/' . rawurlencode($package)
        . '/inapp/' . rawurlencode($sku) . '/purchases/' . rawurlencode($token) . '/',
        ['CAFEBAZAAR-PISHKHAN-API-SECRET: ' . $cfg['bazaar_token'], 'Accept: application/json']);
    if ($status === 401 || $status === 403) {
        error_log('LexiBox: Cafe Bazaar refused the API token (HTTP ' . $status . ')');
        throw new ApiError(502, 'The store could not be asked about this purchase. It is saved and will be checked again.');
    }
    if ($status !== 200) {
        if ($status === 404) throw new ApiError(400, 'Cafe Bazaar does not know this purchase.');
        throw new ApiError(502, 'Cafe Bazaar did not answer. The purchase will be checked again.');
    }
    if (!array_key_exists('purchaseState', $res) || (int)$res['purchaseState'] !== 0) throw new ApiError(402, 'This purchase was refunded or not completed.');

    $item = null;
    if ($prod['plan'] === 'item') {
        $item = lx_item($pdo, $prod['item']);
        if (!$item) throw new ApiError(404, 'This item was not found.');
        $amount = (int)$item['price'];
    } else {
        // A different plan would replace the running one: keep the purchase until Max has run out.
        if ($prod['plan'] === 'pro' && lx_plan($pdo, (int)$user['id'])['plan'] === 'max') throw new ApiError(409, 'Wait for Max to expire before switching to Pro.');
        $amount = (int)($cfg['prices'][$prod['plan']][$prod['period']] ?? 0);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare('INSERT INTO payments (user_id, plan, period, amount, authority, status, ref_id, created_at, paid_at) VALUES (?,?,?,?,?,?,?,?,?)')
            ->execute([$user['id'], $prod['plan'], $prod['period'], $amount, $key, 'paid', 'bazaar', lx_now(), lx_now()]);
    } catch (PDOException $e) {        // the same purchase arrived twice at once: the other request gives it
        $pdo->rollBack();
        return ['ok' => true] + lx_account($pdo, $user);
    }
    if ($item) {
        $pdo->prepare('UPDATE payments SET item_id = ? WHERE authority = ?')->execute([(int)$item['id'], $key]);
        lx_give_item($pdo, (int)$user['id'], (int)$item['id'], 'buy');
    } else {
        lx_set_plan($pdo, (int)$user['id'], $prod['plan'], $prod['period'] === 'year' ? 365 : ($prod['period'] === 'quarter' ? 90 : 30));
    }
    $pdo->commit();
    return ['ok' => true] + lx_account($pdo, $user);
}

/** Owner tool: POST index.php?r=grant {key, email, plan: pro|max|free, days}. */
function lx_grant(PDO $pdo, array $in): array {
    $email = lx_normalize_email((string)($in['email'] ?? ''));
    $plan = (string)($in['plan'] ?? '');
    if (!isset(LX_PLAN_RANK[$plan])) throw new ApiError(400, 'Plan must be free, pro or max.');
    $st = $pdo->prepare('SELECT id FROM users WHERE email = ?');
    $st->execute([$email]);
    $u = $st->fetch();
    if (!$u) throw new ApiError(404, 'No such user.');
    if ($plan === 'free') { $pdo->prepare("UPDATE users SET plan = 'free', plan_until = NULL WHERE id = ?")->execute([$u['id']]); return ['email' => $email, 'plan' => 'free']; }
    $days = max(1, min(3650, (int)($in['days'] ?? 30)));
    return ['email' => $email, 'plan' => $plan, 'until' => lx_set_plan($pdo, (int)$u['id'], $plan, $days)];
}
