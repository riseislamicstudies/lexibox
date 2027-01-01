<?php
// Settings changed from the admin panel. They are stored in the database and take priority over config.php.

const LX_SETTINGS = ['allow_registration', 'require_plan_for_sync', 'zarinpal_merchant_id', 'prices', 'sale', 'app_url', 'bazaar_token'];

function lx_load_settings(PDO $pdo, array $cfg): array {
    try {
        foreach ($pdo->query('SELECT k, v FROM settings') as $r) {
            if (in_array($r['k'], LX_SETTINGS, true)) $cfg[$r['k']] = json_decode($r['v'], true);
        }
    } catch (PDOException $e) { /* database not updated yet: config.php only */ }
    return $cfg;
}

function lx_save_setting(PDO $pdo, string $k, $v): void {
    $pdo->prepare('DELETE FROM settings WHERE k = ?')->execute([$k]);
    $pdo->prepare('INSERT INTO settings (k, v) VALUES (?, ?)')->execute([$k, json_encode($v, JSON_UNESCAPED_UNICODE)]);
}
