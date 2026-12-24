<?php
// Most played agents and maps from stored data. UGIAPI_KEY=... php agent_stats.php eu Name#Tag
require __DIR__ . '/../ugiapi.php'; // with Composer: require 'vendor/autoload.php';

use UgiApi\UgiApiException;
use UgiApi\UgiApi;

[, $region, $riotId] = $argv + [null, 'eu', ''];
try {
    $player = (new UgiApi(getenv('UGIAPI_KEY') ?: null, maxRetryWait: 60))->player($region, $riotId)->resolve();
    $stats = $player->stats(mode: 'competitive')->data;
} catch (UgiApiException $e) {
    exit($e->errorCode === 'player_not_found' ? "Player not found.\n" : "Error: {$e->errorCode}\n");
} catch (InvalidArgumentException) {
    exit("Usage: php agent_stats.php <region> <Name#Tag>\n");
}

echo "{$player->name}#{$player->tag}, {$stats['summary']['matches']} stored competitive games\n";
foreach (['agents' => 'agent', 'maps' => 'map'] as $list => $key) {
    echo ucfirst($list), "\n";
    foreach (array_slice($stats[$list], 0, 5) as $s) {
        printf("  %-12s %3d games  WR %s%%  K/D %s  ADR %s\n", $s[$key]['name'] ?? '?', $s['matches'], $s['win_pct'] ?? '-', $s['kd'] ?? '-', $s['adr'] ?? '-');
    }
}
