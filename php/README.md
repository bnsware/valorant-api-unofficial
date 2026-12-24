# ugiapi for PHP

The client for [ugiAPI](https://api.ugilabs.com), an unofficial Valorant API. One file, PHP 8.1+ with the `curl` extension, no packages.

New here? [Create a free key](https://api.ugilabs.com/panel/) first. The [main README](../README.md) explains endpoints, limits and error codes.

## Install

```bash
composer require bnsware/ugiapi
```

No Composer? Copy [`ugiapi.php`](ugiapi.php) into your project and `require` it instead.

```php
require 'vendor/autoload.php';

use UgiApi\UgiApiException;
use UgiApi\UgiApi;

$api = new UgiApi(getenv('UGIAPI_KEY'));

try {
    $res = $api->player('eu', 'Name#Tag')->rank();
    echo $res->data['current_data']['currenttierpatched'], ', peak ', $res->data['peak']['tier_patched'] ?? '-', "\n";
    echo 'cache: ', $res->meta->cache, ', riot queries spent: ', $res->meta->upstreamCost, "\n";
} catch (UgiApiException $e) {
    if ($e->errorCode !== 'player_not_found') {
        throw $e;
    }
    echo "No such player\n";
}
```

## Options

```php
new UgiApi(
    'YOUR_API_KEY',              // from https://api.ugilabs.com/panel/
    retries: 2,                  // automatic retries on 429/503 using Retry-After
    maxRetryWait: 10,            // never wait longer than this (seconds); raise it for scripts and cron jobs
    timeout: 15,                 // seconds per request
    userAgent: 'my-app/1.0',     // put in front of the User-Agent
    cacheDir: '/path/to/cache',  // keep answers in this folder, see Cache
);
```

## One player

`$api->player($region, $player)` takes `Name#Tag` or a PUUID and keeps it for you:

```php
$player = $api->player('eu', 'Name#Tag');
$rank = $player->rank()->data;
$games = $player->matches(size: 5, mode: 'competitive')->data['matches'];
```

It has `account`, `rank`, `rankHistory`, `matches`, `matchPages`, `storedMatches`, `storedRankHistory` and `stats`. For several calls, start with `$player->resolve()`: it looks the PUUID up once and the later calls use it.

## Cache

On a website every page load starts from zero, so without a cache every visitor costs a request. Give the client a folder:

```php
$api = new UgiApi(getenv('UGIAPI_KEY'), cacheDir: __DIR__ . '/../cache');
```

Answers are kept as long as the API says they are fresh (`$res->meta->local` is `true` when no request was sent). After that the ETag is checked, so unchanged data is not downloaded again. Keep the folder **outside your web root**. Your key is never written to it. `force`, webhook calls and your own `etag` skip the cache; `$api->clearCache()` empties it.

## All methods

Every method returns a `Result` with `->data` and `->meta`. Player methods take `$name, $tag` or `puuid:`. Use named arguments for the rest.

| Method | Endpoint | Extra parameters |
| --- | --- | --- |
| `getAccount($name, $tag)` / `getAccount(puuid: …)` | `/v1/account` | `region`, `enrich` |
| `getRank($region, $name, $tag)` | `/v1/rank` | `force` (Premium) |
| `getRankHistory($region, $name, $tag)` | `/v1/rank-history` | `size` (1–20), `force` |
| `getMatches($region, $name, $tag)` | `/v1/matches` | `size`, `mode`, `start`, `force` |
| `matchPages($region, $name, $tag)` | `/v1/matches` | generator that follows `pagination.next_start`; `maxPages` |
| `getStoredMatches($region, $name, $tag)` | `/v1/stored-matches` | `mode`, `map`, `agent`, `season`, `size`, `page` |
| `getStoredRankHistory($region, $name, $tag)` | `/v1/stored-rank-history` | `season`, `size`, `page` |
| `getStats($region, $name, $tag)` | `/v1/stats` | `mode`, `map`, `agent`, `season` |
| `getMatch($matchId)` | `/v1/match` | `region` |
| `getLeaderboard($region)` | `/v1/leaderboard` | `actId`, `size`, `start`, `search` |
| `getContent()` | `/v1/content` | `locale` |
| `getStatus($region)` | `/v1/status` | no key needed |
| `getVersion()` | `/v1/version` | |
| `getCrosshair($code)` | `/v1/crosshair` | `size` (32–1024), `format` (`png`, `svg`); `->data` is the image file |
| `getWebhook()` | `/v1/webhook` | status and player limit |
| `getWebhookPlayers()` | `/v1/webhook/players` | |
| `addWebhookPlayer($region, $name, $tag)` | `POST /v1/webhook/players` | `puuid`, `label` |
| `removeWebhookPlayer($id)` | `DELETE /v1/webhook/players/{id}` | |
| `request($path, $query)` | any | low-level escape hatch |

`meta` fields: `local`, `cache`, `age`, `cacheTtl`, `upstreamCost`, `rateLimit`, `daily`, `upstream`, `upstreamDaily` (each `['limit', 'remaining', 'reset']`), `etag`, `notModified`, `requestId`, `retryAfter`, `deprecation`.

## Errors

Every failed request throws a `UgiApi\UgiApiException`:

```php
} catch (UgiApiException $e) {
    if ($e->status === 429) {
        echo 'try again in ', $e->retryAfter(), " s\n";
    }
    error_log($e->errorCode . ' ' . $e->requestId);   // send requestId when you ask for help
}
```

Use `$e->errorCode`, not `$e->getCode()` (that is the HTTP status). Short waits are handled for you; a used-up daily quota is not retried.

## Discord card

```php
use UgiApi\DiscordCard;

$embed = DiscordCard::rankEmbed($player->rank()->data, $player->rankHistory(size: 5)->data, 'en'); // or 'tr'
$message = json_encode(['embeds' => [$embed]]);
```

## Webhooks

Manage tracked players from code (Premium):

```php
$added = $api->addWebhookPlayer('eu', 'Name', 'Tag', label: 'Main account')->data;
$api->removeWebhookPlayer($added['id']);
```

Receive them:

```php
use UgiApi\WebhookReceiver;

$event = WebhookReceiver::fromRequest(getenv('UGIAPI_WEBHOOK_SECRET'));
if ($event === null) {
    http_response_code(401);   // not from us
    exit;
}
```

Retries keep the same `$event['delivery_id']`: store it and skip the ones you have seen. With a framework, use `WebhookReceiver::verify($secret, $rawBody, $signature, $timestamp)`.

## Examples

- [`rank_page.php`](examples/rank_page.php): a small rank page with a cache
- [`discord_rank.php`](examples/discord_rank.php): posts a rank card to a Discord channel
- [`agent_stats.php`](examples/agent_stats.php): most played agents and maps
- [`webhook.php`](examples/webhook.php): webhook receiver

## Tests

```bash
php php/tests/test.php                                # offline
UGIAPI_KEY=your_key php php/tests/test.php --live     # live smoke test
```
