<?php
// Run once in the browser:  https://YOUR-DOMAIN/lexibox-api/install.php?key=THE_SETUP_KEY
// It creates the tables. Delete this file afterwards.
declare(strict_types=1);
header('Content-Type: text/plain; charset=utf-8');
$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) { http_response_code(500); exit("config.php is missing. Copy config.sample.php to config.php and fill it in.\n"); }
$cfg = require $configFile;
if (!hash_equals((string)$cfg['setup_key'], (string)($_GET['key'] ?? '')) || $cfg['setup_key'] === 'CHANGE_THIS_TO_A_LONG_RANDOM_TEXT') {
    http_response_code(403);
    exit("Wrong key. Open this page as install.php?key=... using the setup_key from config.php (and change it from the sample text).\n");
}
try {
    $pdo = new PDO($cfg['db_dsn'], $cfg['db_user'], $cfg['db_pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $sql = file_get_contents(__DIR__ . '/schema.mysql.sql');
    foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) $pdo->exec($stmt);
    // Databases made by an older version get the plan columns (an error here only means they exist already).
    foreach (["ALTER TABLE users ADD COLUMN plan VARCHAR(16) NOT NULL DEFAULT 'free'", 'ALTER TABLE users ADD COLUMN plan_until VARCHAR(32) NULL'] as $alter) {
        try { $pdo->exec($alter); } catch (Throwable $e) { /* already there */ }
    }
    echo "Done: the tables are ready.\nNow DELETE install.php from the server.\n";
} catch (Throwable $e) {
    http_response_code(500);
    echo "Could not set up the database: " . $e->getMessage() . "\n";
}
