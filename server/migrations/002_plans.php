<?php
// Plans (Free/Pro/Max) and payments.
return ['title' => 'اشتراک‌ها و پرداخت', 'run' => function (PDO $pdo, string $driver): void {
    lx_add_column($pdo, 'users', 'plan', "VARCHAR(16) NOT NULL DEFAULT 'free'");
    lx_add_column($pdo, 'users', 'plan_until', 'VARCHAR(32) NULL');
    if ($driver === 'mysql') {
        $pdo->exec("CREATE TABLE IF NOT EXISTS payments (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, user_id INT UNSIGNED NOT NULL, plan VARCHAR(16) NOT NULL, period VARCHAR(8) NOT NULL, amount BIGINT NOT NULL, authority VARCHAR(64) NOT NULL UNIQUE, status VARCHAR(12) NOT NULL DEFAULT 'pending', ref_id VARCHAR(40) NULL, created_at VARCHAR(32) NOT NULL, paid_at VARCHAR(32) NULL, KEY payments_user (user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        return;
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, plan TEXT NOT NULL, period TEXT NOT NULL, amount INTEGER NOT NULL, authority TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending', ref_id TEXT NULL, created_at TEXT NOT NULL, paid_at TEXT NULL)");
    $pdo->exec('CREATE INDEX IF NOT EXISTS payments_user ON payments (user_id)');
}];
