<?php
// Router for `php -S` in the end-to-end test (tests/test-sync.js). Not used in production.
$db = getenv('LEXIBOX_TEST_DB');
if (!$db) { http_response_code(500); exit; }
if (!is_file($db)) {
    $pdo = new PDO('sqlite:' . $db);
    $pdo->exec(file_get_contents(__DIR__ . '/../schema.sqlite.sql'));
}
$GLOBALS['LEXIBOX_CONFIG'] = ['db_dsn' => 'sqlite:' . $db, 'allow_registration' => true,
    'max_entries_per_user' => 50000, 'max_entries_per_request' => 1000,
    'setup_key' => 'test-key', 'require_plan_for_sync' => true, 'prices' => ['pro' => ['month' => 49000, 'year' => 490000]]];
require __DIR__ . '/../index.php';
