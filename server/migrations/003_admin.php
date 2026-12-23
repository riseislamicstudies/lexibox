<?php
// What the admin panel needs: blocking a user, and settings that can be changed from the panel.
return ['title' => 'پنل مدیریت (مسدودکردن کاربر، تنظیمات)', 'run' => function (PDO $pdo, string $driver): void {
    lx_add_column($pdo, 'users', 'blocked', $driver === 'mysql' ? 'TINYINT NOT NULL DEFAULT 0' : 'INTEGER NOT NULL DEFAULT 0');
    $pdo->exec($driver === 'mysql'
        ? 'CREATE TABLE IF NOT EXISTS settings (k VARCHAR(64) NOT NULL PRIMARY KEY, v TEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
        : 'CREATE TABLE IF NOT EXISTS settings (k TEXT NOT NULL PRIMARY KEY, v TEXT NOT NULL)');
}];
