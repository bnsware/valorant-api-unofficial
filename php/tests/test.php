<?php
// Offline tests: php php/tests/test.php
// Live smoke test: UGIAPI_KEY=your_key php php/tests/test.php --live
declare(strict_types=1);

require __DIR__ . '/../ugiapi.php';

use UgiApi\UgiApiException;
use UgiApi\UgiApi;
use UgiApi\DiscordCard;
use UgiApi\WebhookReceiver;

$passed = 0;
function test(string $name, callable $fn): void
{
    global $passed;
    $fn();
    $passed++;
    echo "ok - $name\n";
}
function same(mixed $expected, mixed $actual): void
{
    if ($expected !== $actual) {
        throw new RuntimeException('expected ' . var_export($expected, true) . ', got ' . var_export($actual, true));
    }
}
function thrown(string $class, callable $fn): Throwable
{
    try {
        $fn();
    } catch (Throwable $e) {
        if ($e instanceof $class) {
            return $e;
        }
        throw $e;
    }
    throw new RuntimeException("expected $class");
}
/** @param list<array{0: int, 1?: mixed, 2?: array<string, string>}> $responses */
function fake(array $responses, ?array &$calls = null, mixed ...$options): UgiApi
{
    $calls = [];
    return new UgiApi('KEY', ...$options, transport: function (string $method, string $url, array $headers, ?string $body) use (&$responses, &$calls): array {
        $calls[] = ['method' => $method, 'url' => str_replace('https://api.ugilabs.com/v1', '', $url), 'headers' => $headers, 'body' => $body];
        $r = array_shift($responses) ?? throw new RuntimeException('unexpected request');
        return [$r[0], $r[2] ?? [], is_string($r[1] ?? null) ? $r[1] : (string)json_encode($r[1] ?? null)];
    });
}
$ok = static fn(mixed $data = [], array $headers = []): array => [200, ['status' => 200, 'data' => $data], $headers];
$puuid = '6f1d2c3b-0000-4000-8000-000000000001';

test('builds paths, query, auth header and meta', function () use ($ok) {
    $api = fake([$ok(['ok' => 1], ['x-cache' => 'MISS', 'x-upstream-cost' => '2', 'x-ratelimit-remaining' => '29'])], $calls);
    $r = $api->getMatches('eu', 'Some Name', '0001', size: 5, mode: 'competitive', start: 0);
    same(['ok' => 1], $r->data);
    same('/matches/eu/Some%20Name/0001?size=5&mode=competitive&start=0', $calls[0]['url']);
    same(true, in_array('Authorization: Bearer KEY', $calls[0]['headers'], true));
    same(['MISS', 2, 29, false], [$r->meta->cache, $r->meta->upstreamCost, $r->meta->rateLimit['remaining'], $r->meta->local]);
});
test('covers every endpoint', function () use ($ok, $puuid) {
    $api = fake(array_fill(0, 10, $ok()), $calls);
    $api->getAccount(puuid: $puuid);
    $api->getStoredRankHistory('eu', puuid: $puuid, page: 2);
    $api->getStats('eu', 'A', 'B', agent: 'KAY/O');
    $api->getStoredMatches('eu', 'A', 'B', map: 'Ascent');
    $api->getMatch($puuid, 'eu');
    $api->getLeaderboard('eu', size: 10, search: 'x y');
    $api->getContent('tr-TR');
    $api->getVersion();
    $api->getStatus('eu');
    $api->getWebhook();
    same(["/by-puuid/account/$puuid", "/by-puuid/stored-rank-history/eu/$puuid?page=2", '/stats/eu/A/B?agent=KAY%2FO', '/stored-matches/eu/A/B?map=Ascent',
        "/match/$puuid?region=eu", '/leaderboard/eu?size=10&search=x%20y', '/content?locale=tr-TR', '/version', '/status/eu', '/webhook'], array_column($calls, 'url'));
});
test('player shortcut accepts Name#Tag and PUUID', function () use ($ok, $puuid) {
    $api = fake([$ok(), $ok(['puuid' => $puuid, 'name' => 'New', 'tag' => 'EUW']), $ok(), $ok()], $calls);
    $p = $api->player('eu', 'Some Name#0001');
    $p->rank();
    same('New', $p->resolve()->name);
    $p->stats(mode: 'competitive');
    $api->player('na', $puuid)->rankHistory(size: 3);
    same(['/rank/eu/Some%20Name/0001', '/account/Some%20Name/0001?region=eu&enrich=false', "/by-puuid/stats/eu/$puuid?mode=competitive", "/by-puuid/rank-history/na/$puuid?size=3"], array_column($calls, 'url'));
    foreach (['NoTag', '#x', 'x#', ''] as $bad) {
        thrown(InvalidArgumentException::class, fn() => $api->player('eu', $bad));
    }
    thrown(InvalidArgumentException::class, fn() => $api->getRank('eu', 'only'));
});
test('errors carry code and request id', function () {
    $api = fake([[404, ['status' => 404, 'error' => 'Player not found', 'code' => 'player_not_found', 'request_id' => 'r1']], [502, '<html>']]);
    $e = thrown(UgiApiException::class, fn() => $api->getRank('eu', 'x', 'y'));
    same(['player_not_found', 404, 'r1'], [$e->errorCode, $e->status, $e->requestId]);
    same('http_error', thrown(UgiApiException::class, fn() => $api->getVersion())->errorCode);
});
test('retries short waits only', function () use ($ok) {
    $limited = static fn(string $code, string $wait): array => [429, ['code' => $code], ['retry-after' => $wait]];
    same(1, fake([$limited('rate_limited', '1'), $ok(1)], $calls)->getVersion()->data);
    same(2, count($calls));
    $api = fake([$limited('rate_limited', '50'), $limited('daily_quota_exceeded', '1')], $calls);
    same(50, thrown(UgiApiException::class, fn() => $api->getVersion())->retryAfter());
    same('daily_quota_exceeded', thrown(UgiApiException::class, fn() => $api->getVersion())->errorCode);
    same(2, count($calls));
});
test('waits when the minute is used up', function () use ($ok) {
    $api = fake([$ok(1, ['ratelimit' => '"minute";r=0;t=1, "day";r=5;t=900']), $ok(2)]);
    $t = microtime(true);
    $api->getVersion();
    $api->getVersion();
    same(true, microtime(true) - $t >= 1.0);
});
test('match pages follow next_start', function () use ($ok) {
    $page = static fn(?int $n): array => $ok(['pagination' => ['next_start' => $n]]);
    $api = fake([$page(5), $page(null)], $calls);
    same(2, count(iterator_to_array($api->player('eu', 'A#B')->matchPages(size: 5))));
    same('/matches/eu/A/B?size=5&start=5', $calls[1]['url']);
});
test('webhook players and images', function () use ($ok) {
    $png = "\x89PNG\r\n\x1a\n\xff";
    $api = fake([[201, ['status' => 201, 'data' => ['id' => 7]]], $ok(['removed' => true]), [200, $png], [400, ['code' => 'invalid_crosshair']]], $calls);
    same(7, $api->addWebhookPlayer('eu', 'A', 'B', label: 'me')->data['id']);
    $api->removeWebhookPlayer(7);
    same(['POST', '{"region":"eu","name":"A","tag":"B","label":"me"}'], [$calls[0]['method'], $calls[0]['body']]);
    same(['DELETE', '/webhook/players/7'], [$calls[1]['method'], $calls[1]['url']]);
    same($png, $api->getCrosshair('0;P', size: 64)->data);
    same('invalid_crosshair', thrown(UgiApiException::class, fn() => $api->getCrosshair('x'))->errorCode);
});
test('file cache: memory, ETag, force, images', function () use ($ok) {
    $dir = sys_get_temp_dir() . '/ugiapi-test-' . bin2hex(random_bytes(6));
    $png = "\x89PNG\xff";
    $responses = [$ok(['n' => 1], ['etag' => '"a"', 'x-cache-ttl' => '0']), [304, null, ['etag' => '"a"', 'x-cache-ttl' => '60']], $ok(), $ok(), [200, $png, ['x-cache-ttl' => '60']]];
    $api = fake($responses, $calls, cacheDir: $dir);
    $api->getVersion();
    same(['n' => 1], $api->getVersion()->data);
    same(true, in_array('If-None-Match: "a"', $calls[1]['headers'], true));
    same([['n' => 1], true, 2], [($r = $api->getVersion())->data, $r->meta->local, count($calls)]);
    $api->getRank('eu', 'a', 'b', force: true);
    $api->getRank('eu', 'a', 'b', force: true);
    $api->getCrosshair('0');
    same($png, $api->getCrosshair('0')->data);
    same(5, count($calls));
    foreach (glob("$dir/*") as $file) {
        same(false, str_contains((string)file_get_contents($file), 'KEY'));
    }
    $api->clearCache();
    same([], glob("$dir/*"));
    rmdir($dir);
});
test('key is hidden and header injection is refused', function () {
    same(false, str_contains(print_r(new UgiApi('SECRETKEY'), true), 'SECRETKEY'));
    thrown(InvalidArgumentException::class, fn() => (new UgiApi("a\r\nX: y"))->getVersion());
});
test('rank embed', function () {
    $rank = ['name' => 'A_b', 'tag' => 'T', 'peak' => ['tier_patched' => 'Immortal 1'], 'current_data' => ['currenttier' => 21, 'currenttierpatched' => 'Ascendant 1', 'ranking_in_tier' => 47, 'wins' => 31, 'games' => 58, 'tier_details' => ['icon' => 'https://x/i.png']]];
    $e = DiscordCard::rankEmbed($rank, ['history' => [['ranked_rating_earned' => 20], ['ranked_rating_earned' => -15], ['ranked_rating_earned' => null]]]);
    same(['A\\_b#T', '**Ascendant 1** · 47 RR', 0x34B27B, '+20  -15'], [$e['title'], $e['description'], $e['color'], $e['fields'][2]['value']]);
    $u = DiscordCard::rankEmbed(['name' => null, 'tag' => null, 'peak' => null, 'current_data' => ['currenttier' => 0, 'currenttierpatched' => 'Unranked']], locale: 'tr');
    same(['**Unranked**', '0 galibiyet / 0 maç'], [$u['description'], $u['fields'][1]['value']]);
});
test('simple use: auto region and short names', function () use ($ok) {
    $rank = ['name' => 'A_b', 'tag' => 'T', 'puuid' => 'p', 'peak' => ['tier_patched' => 'Immortal 1'], 'current_data' => ['currenttier' => 21, 'currenttierpatched' => 'Ascendant 1', 'ranking_in_tier' => 47, 'wins' => 31, 'games' => 58, 'tier_details' => ['icon' => 'i']]];
    $totals = ['matches' => 2, 'wins' => 1, 'losses' => 1, 'win_pct' => 50, 'kills' => 30, 'deaths' => 20, 'assists' => 5, 'kd' => 1.5, 'headshot_pct' => null, 'adr' => 140];
    $me = ['team' => 'Blue', 'character_details' => ['name' => 'Jett'], 'stats' => ['kills' => 20, 'deaths' => 10, 'assists' => 3], 'combat' => ['headshot_pct' => 30, 'adr' => 150.5]];
    $team = static fn(bool $won, int $rounds): array => ['won' => $won, 'rounds_won' => $rounds];
    $ugi = fake([
        $ok($rank, ['x-region' => 'eu']),
        $ok(['history' => [['match_id' => 'm', 'map_details' => ['name' => 'Ascent'], 'ranked_rating_earned' => 20, 'ranked_rating_after_update' => 47], ['match_id' => 'n', 'ranked_rating_earned' => -15]]]),
        $ok(['matches' => [
            ['match_id' => 'm', 'map_details' => ['name' => 'Ascent'], 'player' => $me, 'teams' => ['Blue' => $team(true, 13), 'Red' => $team(false, 9)]],
            ['match_id' => 'n', 'player' => $me, 'teams' => ['Blue' => $team(false, 14), 'Red' => $team(false, 14)]],
            ['match_id' => 'o', 'player' => null, 'teams' => []]]]),
        $ok(['name' => 'A', 'tag' => 'T', 'region' => 'eu', 'summary' => $totals, 'agents' => [['agent' => ['name' => 'Jett']] + $totals], 'maps' => [['map' => ['name' => 'Ascent']] + $totals]]),
        $ok(['name' => 'A', 'tag' => 'T', 'puuid' => 'p', 'account_level' => 99, 'card_details' => ['small' => 's'], 'title_details' => null]),
    ], $calls);
    $r = $ugi->rank('A_b#T');
    same(['Ascendant 1', 21, 47, 'Immortal 1', 'eu', 31], [$r->tier, $r->tierId, $r->rr, $r->peak, $r->region, $r->raw['current_data']['wins']]);
    $history = $ugi->history('A#T', size: 2);
    same(['Ascent', 20, 47], [$history[0]->map, $history[0]->change, $history[0]->rr]);
    [$won, $draw, $none] = $ugi->matches('A#T', 'EU', size: 3);
    same(['Ascent', 'Jett', 20, true, '13-9', 150.5], [$won->map, $won->agent, $won->kills, $won->won, $won->score, $won->adr]);
    same([null, '14-14', null, null], [$draw->won, $draw->score, $none->won, $none->kills]);
    $stats = $ugi->stats('A#T', mode: 'competitive');
    same([50.0, 'Jett', 1.5], [$stats->total->winRate, $stats->agents[0]->name, $stats->maps[0]->kd]);
    $account = $ugi->account('A#T', 'eu');
    same([99, 's', null, 'eu'], [$account->level, $account->card, $account->title, $account->region]);
    same(['/rank/auto/A_b/T', '/rank-history/auto/A/T?size=2', '/matches/eu/A/T?size=3', '/stats/auto/A/T?mode=competitive', '/account/A/T?region=eu'], array_column($calls, 'url'));
    $e = DiscordCard::rankEmbed($r, $history);
    same(['**Ascendant 1** · 47 RR', '+20  -15'], [$e['description'], $e['fields'][2]['value']]);
});
test('simple use: mistakes are explained before any request', function () {
    same(true, str_contains(thrown(InvalidArgumentException::class, fn() => (new UgiApi('K'))->rank('A#T', 'tr'))->getMessage(), 'eu (Europe, Türkiye)'));
    thrown(InvalidArgumentException::class, fn() => (new UgiApi('K'))->rank('A'));
    thrown(InvalidArgumentException::class, fn() => new UgiApi('K', region: 'xx'));
});
test('verifies webhook signatures', function () {
    $secret = 'whsec_test';
    $body = '{"event":"webhook.test"}';
    $ts = time();
    $sig = 'sha256=' . hash_hmac('sha256', "$ts.$body", $secret);
    same([true, false, false, false, false], [WebhookReceiver::verify($secret, $body, $sig, $ts), WebhookReceiver::verify($secret, $body . ' ', $sig, $ts),
        WebhookReceiver::verify($secret, $body, $sig, $ts, now: $ts + 3600), WebhookReceiver::verify('', $body, $sig, $ts), WebhookReceiver::verify($secret, $body, null, null)]);
});

if (in_array('--live', $argv, true)) {
    test('live: status and rank', function () {
        same(200, (new UgiApi())->getStatus('eu')->meta->status);
        $api = new UgiApi(getenv('UGIAPI_KEY') ?: null);
        $puuid = $api->getLeaderboard('eu', size: 1)->data['players'][0]['puuid'];
        same(true, is_int($api->player('eu', $puuid)->rank()->data['current_data']['currenttier']));
    });
}
echo "\n$passed passed\n";
