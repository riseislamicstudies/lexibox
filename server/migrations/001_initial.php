<?php
// The first tables: accounts, sign-ins, cards and sign-in throttling.
return ['title' => 'جدول‌های اصلی (کاربران، دستگاه‌ها، کارت‌ها)', 'run' => function (PDO $pdo, string $driver): void {
    if ($driver === 'mysql') {
        $end = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
        $pdo->exec('CREATE TABLE IF NOT EXISTS users (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL UNIQUE, pass_hash VARCHAR(255) NOT NULL, seq BIGINT NOT NULL DEFAULT 0, created_at VARCHAR(32) NOT NULL)' . $end);
        $pdo->exec("CREATE TABLE IF NOT EXISTS tokens (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, user_id INT UNSIGNED NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE, device_name VARCHAR(100) NOT NULL DEFAULT '', created_at VARCHAR(32) NOT NULL, last_used VARCHAR(32) NOT NULL, INDEX (user_id))" . $end);
        $pdo->exec('CREATE TABLE IF NOT EXISTS entries (user_id INT UNSIGNED NOT NULL, id VARCHAR(64) NOT NULL, data MEDIUMTEXT NOT NULL, updated VARCHAR(32) NOT NULL, deleted_at VARCHAR(32) NULL, seq BIGINT NOT NULL, PRIMARY KEY (user_id, id), INDEX (user_id, seq))' . $end);
        $pdo->exec('CREATE TABLE IF NOT EXISTS attempts (k VARCHAR(190) NOT NULL, at BIGINT NOT NULL, INDEX (k, at))' . $end);
        return;
    }
    $pdo->exec('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)');
    $pdo->exec("CREATE TABLE IF NOT EXISTS tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, device_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, last_used TEXT NOT NULL)");
    $pdo->exec('CREATE TABLE IF NOT EXISTS entries (user_id INTEGER NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated TEXT NOT NULL, deleted_at TEXT NULL, seq INTEGER NOT NULL, PRIMARY KEY (user_id, id))');
    $pdo->exec('CREATE INDEX IF NOT EXISTS entries_seq ON entries (user_id, seq)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS attempts (k TEXT NOT NULL, at INTEGER NOT NULL)');
    $pdo->exec('CREATE INDEX IF NOT EXISTS attempts_k ON attempts (k, at)');
}];
