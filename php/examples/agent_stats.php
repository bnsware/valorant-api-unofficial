<?php
// Most played agents and maps. UGIAPI_KEY=... php agent_stats.php Name#Tag [region]
require __DIR__ . '/vendor/autoload.php'; // composer require bnsware/ugiapi

use UgiApi\UgiApiException;
use UgiApi\UgiApi;

try {
    // These totals come from matches ugiAPI has stored, not from the player's whole history.
    $stats = (new UgiApi(maxRetryWait: 60))->stats($argv[1] ?? '', $argv[2] ?? null, mode: 'competitive');
} catch (UgiApiException $e) {
    exit($e->errorCode === 'player_not_found' ? "Player not found.\n" : "Error: {$e->errorCode}\n");
} catch (InvalidArgumentException $e) {
    exit($e->getMessage() . "\nUsage: php agent_stats.php <Name#Tag> [region]\n");
}

echo "{$stats->name}#{$stats->tag}, {$stats->total->matches} stored competitive games\n";
foreach (['Agents' => $stats->agents, 'Maps' => $stats->maps] as $title => $rows) {
    echo $title, "\n";
    foreach (array_slice($rows, 0, 5) as $s) {
        printf("  %-12s %3d games  WR %s%%  K/D %s  ADR %s\n", $s->name ?? '?', $s->matches, $s->winRate ?? '-', $s->kd ?? '-', $s->adr ?? '-');
    }
}
