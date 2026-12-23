<?php
// Database updates. Every file in ../migrations is one update; they run in name order, each only once.
// A new version of the server simply brings new files, and the admin panel installs them with one button.
// Each update must be safe to run again (an interrupted one is repeated).

function lx_has_column(PDO $pdo, string $table, string $column): bool {
    try { $pdo->query("SELECT $column FROM $table LIMIT 0"); return true; } catch (PDOException $e) { return false; }
}

function lx_add_column(PDO $pdo, string $table, string $column, string $type): void {
    if (!lx_has_column($pdo, $table, $column)) $pdo->exec("ALTER TABLE $table ADD COLUMN $column $type");
}

/** All updates, oldest first: ['id' => ['title' => ..., 'run' => callable]] */
function lx_migrations(): array {
    $all = [];
    foreach (glob(__DIR__ . '/../migrations/*.php') ?: [] as $file) $all[basename($file, '.php')] = require $file;
    ksort($all, SORT_STRING);
    return $all;
}

/** Ids of the updates already installed => when. */
function lx_applied(PDO $pdo): array {
    try {
        $out = [];
        foreach ($pdo->query('SELECT id, applied_at FROM migrations') as $r) $out[$r['id']] = $r['applied_at'];
        return $out;
    } catch (PDOException $e) { return []; }      // the list does not exist yet
}

function lx_pending(PDO $pdo): array { return array_diff_key(lx_migrations(), lx_applied($pdo)); }

/** Installs everything that is missing. Returns the ids it installed; throws on the first failure. */
function lx_migrate(PDO $pdo): array {
    $pdo->exec('CREATE TABLE IF NOT EXISTS migrations (id VARCHAR(100) NOT NULL PRIMARY KEY, applied_at VARCHAR(32) NOT NULL)');
    $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
    $done = [];
    foreach (lx_pending($pdo) as $id => $m) {
        try { ($m['run'])($pdo, $driver); }
        catch (Throwable $e) { throw new RuntimeException("$id: " . $e->getMessage(), 0, $e); }
        $pdo->prepare('INSERT INTO migrations (id, applied_at) VALUES (?, ?)')->execute([$id, lx_now()]);
        $done[] = $id;
    }
    return $done;
}
