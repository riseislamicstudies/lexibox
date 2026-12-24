<?php
// The store: dictionaries and books offered by the server, who owns which, and the user's language level.
return ['title' => 'فروشگاه دیکشنری و کتاب، سطح زبان کاربر', 'run' => function (PDO $pdo, string $driver): void {
    lx_add_column($pdo, 'users', 'level', 'VARCHAR(16) NULL');
    lx_add_column($pdo, 'payments', 'item_id', $driver === 'mysql' ? 'INT UNSIGNED NULL' : 'INTEGER NULL');
    if ($driver === 'mysql') {
        $end = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
        $pdo->exec('CREATE TABLE IF NOT EXISTS items (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, type VARCHAR(8) NOT NULL, title VARCHAR(200) NOT NULL, description TEXT NOT NULL, level VARCHAR(16) NOT NULL, price BIGINT NOT NULL, files TEXT NOT NULL, active TINYINT NOT NULL DEFAULT 1, sort INT NOT NULL DEFAULT 0, created_at VARCHAR(32) NOT NULL)' . $end);
        $pdo->exec('CREATE TABLE IF NOT EXISTS owned (user_id INT UNSIGNED NOT NULL, item_id INT UNSIGNED NOT NULL, source VARCHAR(8) NOT NULL, created_at VARCHAR(32) NOT NULL, PRIMARY KEY (user_id, item_id))' . $end);
        return;
    }
    $pdo->exec('CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, level TEXT NOT NULL, price INTEGER NOT NULL, files TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)');
    $pdo->exec('CREATE TABLE IF NOT EXISTS owned (user_id INTEGER NOT NULL, item_id INTEGER NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, item_id))');
}];
