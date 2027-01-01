<?php
// LexiBox API. Every call is  POST/GET  .../index.php?r=<name>  with a JSON body and, once signed in,
// the header  Authorization: Bearer <token>.
declare(strict_types=1);

require __DIR__ . '/lib/merge.php';
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/billing.php';
require __DIR__ . '/lib/settings.php';
require __DIR__ . '/lib/store.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');            // tokens are sent in a header, not in cookies
header('Access-Control-Allow-Headers: Authorization, Content-Type');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function reply(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

$configFile = __DIR__ . '/config.php';
$cfg = $GLOBALS['LEXIBOX_CONFIG'] ?? (is_file($configFile) ? require $configFile : null);
if (!$cfg) reply(500, ['error' => 'The server is not set up yet (config.php is missing).']);

try {
    $route = (string)($_GET['r'] ?? '');
    $raw = file_get_contents('php://input') ?: '';
    if (strlen($raw) > 8 * 1024 * 1024) throw new ApiError(413, 'The request is too large.');
    $in = $raw === '' ? [] : json_decode($raw, true);
    if (!is_array($in)) throw new ApiError(400, 'The request is not valid JSON.');
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    $pdo = lx_pdo($cfg);
    $cfg = lx_load_settings($pdo, $cfg);
    $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null;
    if (!$authHeader && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) if (strtolower($k) === 'authorization') $authHeader = $v;
    }

    switch ($route) {
        case 'ping':    reply(200, ['ok' => true, 'version' => LX_VERSION, 'registration' => !empty($cfg['allow_registration'])]);
        case 'register': reply(200, lx_register($pdo, $cfg, $in, $ip));
        case 'login':    reply(200, lx_login($pdo, $in, $ip));
        case 'me':       $u = lx_auth($pdo, $authHeader); reply(200, lx_account($pdo, $u));
        case 'plans':    reply(200, lx_plans($cfg));
        case 'checkout': $u = lx_auth($pdo, $authHeader); reply(200, lx_checkout($pdo, $cfg, $u, $in));
        case 'bazaar':   $u = lx_auth($pdo, $authHeader); reply(200, lx_bazaar($pdo, $cfg, $u, $in));
        case 'pay-return':
            header('Content-Type: text/html; charset=utf-8');
            http_response_code(200);
            echo lx_pay_page($cfg, lx_pay_return($pdo, $cfg, $_GET));
            exit;
        case 'grant':    // for the owner: give a plan by hand (needs the setup_key)
            if (empty($cfg['setup_key']) || !hash_equals((string)$cfg['setup_key'], (string)($in['key'] ?? ''))) throw new ApiError(403, 'Wrong key.');
            reply(200, lx_grant($pdo, $in));
        case 'catalog':  reply(200, lx_catalog($pdo, $cfg, $authHeader ? lx_auth($pdo, $authHeader) : null));
        case 'download': $u = lx_auth($pdo, $authHeader); [$path, $name] = lx_download_file($pdo, $cfg, $u, (int)($_GET['id'] ?? 0), (int)($_GET['n'] ?? 0)); lx_send_file($path, $name); exit;
        case 'buy':      $u = lx_auth($pdo, $authHeader); reply(200, lx_buy_item($pdo, $cfg, $u, $in));
        case 'profile':  $u = lx_auth($pdo, $authHeader); reply(200, lx_set_level($pdo, $u, $in['level'] ?? null));
        case 'logout':   $u = lx_auth($pdo, $authHeader); lx_logout($pdo, $u); reply(200, ['ok' => true]);
        case 'ai': require __DIR__ . '/lib/ai.php'; reply(200, lx_ai($pdo, $cfg, lx_auth($pdo, $authHeader), $in));
        case 'sync-extra': $u = lx_auth($pdo, $authHeader); lx_require_plan($pdo, $cfg, $u, 'pro'); reply(200, lx_sync_extra($pdo, $u, $in));
        case 'sync':     $u = lx_auth($pdo, $authHeader); lx_require_plan($pdo, $cfg, $u, 'pro'); reply(200, lx_sync($pdo, $cfg, $u, $in));
        case 'delete-account': $u = lx_auth($pdo, $authHeader); lx_delete_account($pdo, $u, $in); reply(200, ['ok' => true]);
        default: throw new ApiError(404, 'Unknown request.');
    }
} catch (ApiError $e) {
    reply($e->status, ['error' => $e->getMessage()] + ($e->apiCode !== '' ? ['code' => $e->apiCode] : []));
} catch (Throwable $e) {
    error_log('LexiBox API: ' . $e->getMessage());
    reply(500, ['error' => 'Server error. Try again later.']);
}
