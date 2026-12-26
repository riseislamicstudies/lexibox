<?php
return ['title' => 'همگام‌سازی اختیاری پیشرفت مطالعه و تنظیمات', 'run' => function (PDO $pdo, string $driver): void {
    $mysql = $driver === 'mysql';
    $pdo->exec('CREATE TABLE IF NOT EXISTS sync_extra (user_id ' . ($mysql ? 'INT UNSIGNED' : 'INTEGER') . ' NOT NULL,
        item_key VARCHAR(68) NOT NULL, revision BIGINT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(user_id, item_key), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)' .
        ($mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : ''));
}];
