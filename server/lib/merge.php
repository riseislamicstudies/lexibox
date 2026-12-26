<?php
// Merging two versions of one card. Must behave exactly like mergeEntry() in js/leitner.js;
// tests/merge-vectors.json is checked by both.

function lx_event_key(array $h): string {
    if (!empty($h['id'])) return (string)$h['id'];
    return ($h['at'] ?? '') . '|' . ($h['d'] ?? '') . '|' . (!empty($h['ok']) ? 1 : 0);
}
function lx_event_time(array $h): string { return (string)($h['at'] ?? ($h['d'] ?? '')); }
function lx_tie_key(array $e): string {
    return str_pad((string)($e['reps'] ?? 0), 9, '0', STR_PAD_LEFT) . '|' . ($e['due'] ?? '') . '|' . ($e['box'] ?? 0);
}

function lx_merge_entry(array $a, array $b): array {
    $ua = (string)($a['updated'] ?? '');
    $ub = (string)($b['updated'] ?? '');
    if ($ub > $ua) $winner = $b;
    elseif ($ua > $ub) $winner = $a;
    else $winner = strcmp(lx_tie_key($b), lx_tie_key($a)) > 0 ? $b : $a;
    $out = $winner;

    $seen = [];
    $hist = [];
    foreach (array_merge($a['history'] ?? [], $b['history'] ?? []) as $h) {
        $k = lx_event_key($h);
        if (!isset($seen[$k])) { $seen[$k] = true; $hist[] = $h; }
    }
    usort($hist, function ($x, $y) {
        $tx = lx_event_time($x); $ty = lx_event_time($y);
        if ($tx !== $ty) return strcmp($tx, $ty);
        return strcmp(lx_event_key($x), lx_event_key($y));
    });
    $out['history'] = $hist;
    // Unique events give a lower bound; older imports can lack history.
    $out['reps'] = max(count($hist), (int)($a['reps'] ?? 0), (int)($b['reps'] ?? 0));
    $misses = count(array_filter($hist, fn($h) => ($h['ok'] ?? null) === false));
    $out['lapses'] = max($misses, (int)($a['lapses'] ?? 0), (int)($b['lapses'] ?? 0));
    $out['updated'] = $ua > $ub ? $ua : $ub;
    $la = (string)($a['lastReview'] ?? '');
    $lb = (string)($b['lastReview'] ?? '');
    $lr = $la > $lb ? $la : $lb;
    $out['lastReview'] = $lr === '' ? null : $lr;
    return $out;
}
