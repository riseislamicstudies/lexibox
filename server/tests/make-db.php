<?php
// Test helper: makes a ready SQLite database.  php make-db.php <file>
require __DIR__ . '/../lib/core.php';
require __DIR__ . '/../lib/migrate.php';
lx_migrate(new PDO('sqlite:' . $argv[1], null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]));
