<?php
// Router for `php -S` in the end-to-end test (tests/test-sync.js). Not used in production.
$db = getenv('LEXIBOX_TEST_DB');
if (!$db) { http_response_code(500); exit; }
if (!is_file($db) && !getenv('LEXIBOX_TEST_EMPTY')) {
    exec('php ' . escapeshellarg(__DIR__ . '/make-db.php') . ' ' . escapeshellarg($db));
}
$GLOBALS['LEXIBOX_CONFIG'] = ['db_dsn' => 'sqlite:' . $db, 'allow_registration' => true,
    'max_entries_per_user' => 50000, 'max_entries_per_request' => 1000,
    'setup_key' => 'test-key', 'require_plan_for_sync' => true, 'prices' => ['pro' => ['month' => 49000, 'year' => 490000]]];
if (getenv('LEXIBOX_TEST_LIB')) $GLOBALS['LEXIBOX_CONFIG']['library_dir'] = getenv('LEXIBOX_TEST_LIB');
if (getenv('LEXIBOX_TEST_PAY')) {       // a pretend payment gateway
    $GLOBALS['LEXIBOX_CONFIG']['zarinpal_merchant_id'] = 'test-merchant';
    $GLOBALS['LEXIBOX_HTTP'] = fn(string $url, array $body) => str_ends_with($url, 'request.json')
        ? ['data' => ['code' => 100, 'authority' => 'T' . bin2hex(random_bytes(8))]] : ['data' => ['code' => 100, 'ref_id' => 123456]];
}
if (getenv('LEXIBOX_TEST_BAZAAR')) {    // a pretend Cafe Bazaar: tokens starting with "good" are real purchases
    $GLOBALS['LEXIBOX_CONFIG']['bazaar_token'] = 'test-bazaar-token';
    $GLOBALS['LEXIBOX_HTTP_GET'] = fn(string $url, array $headers) => str_contains($url, '/purchases/good') ? [200, ['purchaseState' => 0]] : [404, ['error' => 'not_found']];
}
if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) === '/admin/admin.js') { header('Content-Type: text/javascript'); readfile(__DIR__ . '/../admin/admin.js'); }
elseif (str_starts_with((string)parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/admin')) require __DIR__ . '/../admin/index.php';
else require __DIR__ . '/../index.php';
