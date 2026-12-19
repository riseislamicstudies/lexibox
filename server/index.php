<?php
// LexiBox API. Every call is  POST/GET  .../index.php?r=<name>  with a JSON body and, once signed in,
// the header  Authorization: Bearer <token>.
declare(strict_types=1);

require __DIR__ . '/lib/merge.php';
require __DIR__ . '/lib/core.php';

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
    $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? null;
    if (!$authHeader && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) if (strtolower($k) === 'authorization') $authHeader = $v;
    }

    switch ($route) {
        case 'ping':    reply(200, ['ok' => true, 'version' => LX_VERSION, 'registration' => !empty($cfg['allow_registration'])]);
        case 'register': reply(200, lx_register($pdo, $cfg, $in, $ip));
        case 'login':    reply(200, lx_login($pdo, $in, $ip));
        case 'me':       $u = lx_auth($pdo, $authHeader); reply(200, ['email' => $u['email']]);
        case 'logout':   $u = lx_auth($pdo, $authHeader); lx_logout($pdo, $u); reply(200, ['ok' => true]);
        case 'sync':     $u = lx_auth($pdo, $authHeader); reply(200, lx_sync($pdo, $cfg, $u, $in));
        case 'delete-account': $u = lx_auth($pdo, $authHeader); lx_delete_account($pdo, $u, $in); reply(200, ['ok' => true]);
        default: throw new ApiError(404, 'Unknown request.');
    }
} catch (ApiError $e) {
    reply($e->status, ['error' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('LexiBox API: ' . $e->getMessage());
    reply(500, ['error' => 'Server error. Try again later.']);
}
