<?php
// The store: dictionaries and books kept in the "library" folder of the server.
// Everything needs an account. Free items are for every account; paid ones only for who bought them.

const LX_LEVELS = ['beginner', 'intermediate', 'advanced'];
const LX_BOOK_EXT = ['epub', 'docx', 'html', 'htm', 'md', 'markdown', 'txt'];
const LX_DICT_EXT = ['mdx', 'mdd'];

function lx_library_dir(array $cfg): string { return rtrim((string)($cfg['library_dir'] ?? (__DIR__ . '/../library')), '/'); }

/** A plain file name inside the library folder that we are willing to store or send, or null. */
function lx_safe_name(string $name): ?string {
    if ($name === '' || $name[0] === '.' || strlen($name) > 180 || preg_match('#[/\\\\\x00-\x1f]#', $name)) return null;
    return in_array(strtolower(pathinfo($name, PATHINFO_EXTENSION)), array_merge(LX_BOOK_EXT, LX_DICT_EXT), true) ? $name : null;
}

function lx_item(PDO $pdo, int $id): ?array {
    $st = $pdo->prepare('SELECT * FROM items WHERE id = ?');
    $st->execute([$id]);
    $i = $st->fetch(PDO::FETCH_ASSOC);
    if (!$i) return null;
    $i['files'] = json_decode($i['files'], true) ?: [];
    return $i;
}

function lx_owns(PDO $pdo, int $uid, int $item): bool {
    $st = $pdo->prepare('SELECT 1 FROM owned WHERE user_id = ? AND item_id = ?');
    $st->execute([$uid, $item]);
    return (bool)$st->fetchColumn();
}

function lx_give_item(PDO $pdo, int $uid, int $item, string $source): void {
    if (!lx_owns($pdo, $uid, $item)) $pdo->prepare('INSERT INTO owned (user_id, item_id, source, created_at) VALUES (?,?,?,?)')->execute([$uid, $item, $source, lx_now()]);
}

/** What the store shows. $user is null for a visitor without an account. */
function lx_catalog(PDO $pdo, array $cfg, ?array $user): array {
    $dir = lx_library_dir($cfg);
    $owned = [];
    if ($user) {
        $st = $pdo->prepare('SELECT item_id FROM owned WHERE user_id = ?');
        $st->execute([$user['id']]);
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $i) $owned[(int)$i] = true;
    }
    $out = [];
    foreach ($pdo->query('SELECT * FROM items WHERE active = 1 ORDER BY sort, id')->fetchAll(PDO::FETCH_ASSOC) as $i) {
        $files = [];
        foreach (json_decode($i['files'], true) ?: [] as $f) {
            if (!lx_safe_name((string)$f) || !is_file("$dir/$f")) continue 2;      // a missing file hides the item
            $files[] = ['name' => $f, 'size' => filesize("$dir/$f")];
        }
        if (!$files) continue;
        $out[] = ['id' => (int)$i['id'], 'type' => $i['type'], 'title' => $i['title'], 'description' => $i['description'], 'level' => $i['level'],
            'price' => (int)$i['price'], 'owned' => isset($owned[(int)$i['id']]), 'files' => $files];
    }
    return ['items' => $out, 'payments' => !empty($cfg['zarinpal_merchant_id']), 'bazaar' => !empty($cfg['bazaar_token'])];
}

/** The file a signed-in user may download now, as [path, name]; otherwise ApiError. */
function lx_download_file(PDO $pdo, array $cfg, array $user, int $id, int $n): array {
    $i = lx_item($pdo, $id);
    if (!$i) throw new ApiError(404, 'This item was not found.');
    $mine = lx_owns($pdo, $user['id'], $id);
    if (!$mine && !(int)$i['active']) throw new ApiError(404, 'This item was not found.');
    if (!$mine && (int)$i['price'] > 0) throw new ApiError(402, 'Buy this item to download it.', 'buy');
    $name = lx_safe_name((string)($i['files'][$n] ?? ''));
    $path = $name ? lx_library_dir($cfg) . '/' . $name : '';
    if (!$name || !is_file($path)) throw new ApiError(404, 'The file is not on the server.');
    return [$path, $name];
}

function lx_send_file(string $path, string $name): void {
    @set_time_limit(0);
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: application/octet-stream');
    header('Content-Length: ' . filesize($path));
    header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($name));
    $f = fopen($path, 'rb');
    while ($f && !feof($f)) { echo fread($f, 262144); flush(); }
    if ($f) fclose($f);
}

function lx_set_level(PDO $pdo, array $user, $level): array {
    if (!in_array($level, LX_LEVELS, true)) throw new ApiError(400, 'Unknown level.');
    $pdo->prepare('UPDATE users SET level = ? WHERE id = ?')->execute([$level, $user['id']]);
    return ['level' => $level];
}
