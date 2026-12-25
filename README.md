<p align="center">
  <a href="https://api.ugilabs.com"><img src="https://api.ugilabs.com/assets/logo.png" alt="ugiAPI" width="88"></a>
</p>

<h1 align="center">ugiAPI · Unofficial Valorant API</h1>

<p align="center">
  Ranks, RR history, matches, agent stats and leaderboards as clean JSON.<br>
  Free to start, with ready-made JavaScript, Python and PHP clients.
</p>

<p align="center">
  <a href="https://api.ugilabs.com/changelog"><img alt="API version 1.5.0" src="https://img.shields.io/badge/API-v1.5.0-FF4D64?style=flat-square"></a>
  <a href="js/"><img alt="Node.js 18+" src="https://img.shields.io/badge/Node.js-18%2B-141B2A?style=flat-square"></a>
  <a href="python/"><img alt="Python 3.8+" src="https://img.shields.io/badge/Python-3.8%2B-141B2A?style=flat-square"></a>
  <a href="php/"><img alt="PHP 8.1+" src="https://img.shields.io/badge/PHP-8.1%2B-141B2A?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/ugiapi"><img alt="npm" src="https://img.shields.io/npm/v/ugiapi?style=flat-square&color=141B2A"></a>
  <a href="https://pypi.org/project/ugiapi/"><img alt="PyPI" src="https://img.shields.io/pypi/v/ugiapi?style=flat-square&color=141B2A"></a>
  <a href="https://packagist.org/packages/bnsware/ugiapi"><img alt="Packagist" src="https://img.shields.io/packagist/v/bnsware/ugiapi?style=flat-square&color=141B2A"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-141B2A?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://api.ugilabs.com/panel/"><b>Get a free key</b></a> ·
  <a href="https://api.ugilabs.com/docs/">Docs</a> ·
  <a href="https://api.ugilabs.com/examples">Examples</a> ·
  <a href="https://api.ugilabs.com/status">Status</a> ·
  <a href="README.tr.md">Türkçe</a>
</p>

---

This repository holds the **open-source clients** for [ugiAPI](https://api.ugilabs.com), working examples and the OpenAPI description. The API itself is a hosted service: you create a key and call it over HTTPS, there is nothing to run yourself.

**What people build with it:** Discord rank bots, stream overlays, stat pages for their own team, match notifications, RR graphs.

## Contents

- [Quick start](#quick-start)
- [Which endpoint do I need?](#which-endpoint-do-i-need)
- [All endpoints](#all-endpoints)
- [Clients](#clients)
- [Recipes](#recipes)
- [Plans and limits](#plans-and-limits)
- [Saving requests](#saving-requests)
- [Errors](#errors)
- [Webhooks](#webhooks)
- [FAQ](#faq)
- [Rules](#rules)
- [Legal](#legal)

## Quick start

**1. Create a key.** Sign in to the [developer panel](https://api.ugilabs.com/panel/) with Discord and create an API key. You can lock it to your server's IP addresses or your site's origins.

**2. Install the client and ask for a rank.** Pick your language, write your key in place of `YOUR_API_KEY` and a Riot ID in place of `Name#Tag`.

**JavaScript / TypeScript** · [npm](https://www.npmjs.com/package/ugiapi)

```bash
npm install ugiapi
```

```js
import { UgiApi } from 'ugiapi';

const ugi = new UgiApi('YOUR_API_KEY');
const rank = await ugi.rank('Name#Tag');

console.log(rank.tier, rank.rr);   // Ascendant 1 47
```

**Python** · [PyPI](https://pypi.org/project/ugiapi/)

```bash
pip install ugiapi
```

```python
from ugiapi import UgiApi

ugi = UgiApi("YOUR_API_KEY")
rank = ugi.rank("Name#Tag")

print(rank.tier, rank.rr)   # Ascendant 1 47
```

**PHP** · [Packagist](https://packagist.org/packages/bnsware/ugiapi)

```bash
composer require bnsware/ugiapi
```

```php
require 'vendor/autoload.php';

$ugi = new UgiApi\UgiApi('YOUR_API_KEY');
$rank = $ugi->rank('Name#Tag');

echo $rank->tier, ' ', $rank->rr;   // Ascendant 1 47
```

That is all. The other commands work the same way:

| Command | Gives you |
| --- | --- |
| `rank` | Tier, RR, wins this act, peak rank |
| `history` | RR won and lost in the last games |
| `matches` | Last matches: map, agent, K/D/A, score |
| `stats` | Win rate, K/D, most played agents and maps |
| `account` | Level, player card, title |

Sharing your code? Do not write the key in it: put it in the `UGIAPI_KEY` environment variable and leave the brackets empty (`new UgiApi()`, `UgiApi()`).

### Do I have to write the region?

No. Leave it out and ugiAPI finds the player's region (`auto`). Write it if you know it, the first request is then cheaper and faster: `ugi.rank('Name#Tag', { region: 'eu' })` (in Python and PHP `ugi.rank("Name#Tag", "eu")`).

| Region | For players in |
| --- | --- |
| `eu` | Europe, **Türkiye**, Middle East, Africa, Russia |
| `na` | North America |
| `ap` | Asia Pacific, Japan, India, Australia |
| `kr` | Korea |
| `br` | Brazil |
| `latam` | Latin America |

**What does `auto` cost?** Regions are tried in the order `eu`, `na`, `ap`, `kr`, and each one tried takes 1 query from your Riot query budget: 4 if the player is found in the fourth. The region found is remembered for 30 days, so later requests spend nothing on the search. Players from Brazil and Latin America are reported as `na`, they share its servers. If the player has no matches in any region you get `region_not_found`; write the region yourself then.

**Another language?** It is a plain HTTPS API, so any HTTP tool works:

```bash
curl "https://api.ugilabs.com/v1/rank/eu/Name/Tag" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

**3. Calling the API without a client?** Successful responses put the result in `data`:

```jsonc
{
  "status": 200,
  "data": {
    "name": "Name",
    "tag": "Tag",
    "puuid": "6f1d2c3b-…",
    "current_data": {
      "currenttier": 21,
      "currenttierpatched": "Ascendant 1",
      "ranking_in_tier": 47,          // RR
      "wins": 31,                     // this act
      "games": 58
    },
    "peak": { "tier": 22, "tier_patched": "Ascendant 2" },
    "by_season": [ /* one entry per act */ ]
  }
}
```

> [!WARNING]
> Treat your key like a password. Keep it on your server or in an environment variable, never in browser code, a public repository or a screenshot. If it leaks, regenerate it in the panel.

`X-API-Key: YOUR_API_KEY` works too. `?api_key=` is there for tools that cannot send headers, but keys in URLs end up in logs.

## Which endpoint do I need?

| I want to… | Use |
| --- | --- |
| show someone's current rank and peak | `rank` |
| show the last games' RR gains and losses | `rank-history` (up to 20 games) |
| draw a longer RR graph | `stored-rank-history` |
| list the latest matches | `matches` |
| look further back, or filter by map, agent or act | `stored-matches` |
| compare a player's results per agent and map | `stats` |
| show a full scoreboard | `match` |
| be told when a player finishes a game | [webhooks](#webhooks) instead of polling |

**`stored-*` and `stats` read our own records.** They cost no Riot queries when you ask by PUUID, but they only contain what has been fetched through ugiAPI. There can be gaps, so do not present them as lifetime totals.

## All endpoints

Base URL `https://api.ugilabs.com`. Regions: `eu`, `na`, `ap`, `kr`, `br`, `latam`, or `auto` on player endpoints ([what it costs](#do-i-have-to-write-the-region)). URL-encode names (`Some%20Player`); the clients do it for you.

**Player**

| Endpoint | Returns | Options |
| --- | --- | --- |
| `GET /v1/account/{name}/{tag}` | PUUID, Riot ID, level, player card, title | `region`, `enrich=false` |
| `GET /v1/rank/{region}/{name}/{tag}` | Tier, RR, wins and games, all-time peak, per-act summary | `force` |
| `GET /v1/rank-history/{region}/{name}/{tag}` | RR changes: before and after, bonus, refunds, derank protection | `size` 1–20, `force` |
| `GET /v1/stored-rank-history/{region}/{name}/{tag}` | Stored RR changes and a summary (net RR, peak) | `season`, `size`, `page` |
| `GET /v1/stats/{region}/{name}/{tag}` | Totals per agent and per map | `mode`, `map`, `agent`, `season` |

**Matches**

| Endpoint | Returns | Options |
| --- | --- | --- |
| `GET /v1/matches/{region}/{name}/{tag}` | Recent matches with K/D/A, headshot %, ADR, first kills, economy | `size`, `mode`, `start`, `force` |
| `GET /v1/stored-matches/{region}/{name}/{tag}` | Stored matches and a summary (win %, K/D, HS %, ADR, ACS) | `mode`, `map`, `agent`, `season`, `size`, `page` |
| `GET /v1/match/{matchId}` | Every player, both teams, every round | `region` |

**Game**

| Endpoint | Returns | Options |
| --- | --- | --- |
| `GET /v1/leaderboard/{region}` | Ranked leaderboard | `actId`, `size` 1–200, `start`, `search` |
| `GET /v1/content` | Agents, maps, acts, modes, cards, titles | `locale` (`en-US`, `tr-TR`) |
| `GET /v1/crosshair` | A crosshair code as an image | `code`, `size` 32–1024, `format` (`png`, `svg`) |
| `GET /v1/version` | Current game version | |
| `GET /v1/status/{region}` | API and Riot service status, **no key needed** | |

**Webhook players**

| Endpoint | Does |
| --- | --- |
| `GET /v1/webhook` | Webhook status and player limit |
| `GET /v1/webhook/players` | Lists tracked players |
| `POST /v1/webhook/players` | Starts tracking a player |
| `DELETE /v1/webhook/players/{id}` | Stops tracking a player |

- **By PUUID:** every player route also exists as `/v1/by-puuid/…`, for example `/v1/by-puuid/rank/{region}/{puuid}`. PUUIDs stay the same when a player changes their name.
- **`mode`:** `competitive`, `unrated`, `swiftplay`, `spikerush`, `deathmatch`, `teamdeathmatch`, `premier`, `escalation`, `replication`, `snowball`, `newmap`, `custom`.
- **`season`:** an act UUID from `/v1/content`.
- **Turkish names:** add `?lang=tr` for Turkish map, agent and rank names where available.

Every field is described in the [documentation](https://api.ugilabs.com/docs/) and in [`openapi.json`](openapi.json) (OpenAPI 3.1).

## Clients

| | JavaScript / TypeScript | Python | PHP |
| --- | --- | --- | --- |
| Needs | Node.js 18+, Deno or Bun | Python 3.8+, `requests` | PHP 8.1+ with `curl` |
| Install | `npm install ugiapi` | `pip install ugiapi` | `composer require bnsware/ugiapi` |
| Guide | [`js/README.md`](js/README.md) | [`python/README.md`](python/README.md) | [`php/README.md`](php/README.md) |

The short commands give you the fields people need most. The full answer is in `raw` and your remaining limits are in `meta`:

```js
const rank = await ugi.rank('Name#Tag');

rank.raw.by_season;               // every field, as in the docs
rank.meta.rateLimit.remaining;    // requests left this minute
```

Every endpoint also has a full command (`getMatch`, `getLeaderboard`, `getStoredMatches`…), listed in the guides.

All three cover every endpoint and do the tedious parts for you:

- **Limits:** they slow down when the minute is used up, and retry `429` and `503` when the API says how long to wait. A used-up daily quota is not retried.
- **Cache:** switch it on and repeated questions are answered without a request. Older answers are checked with their ETag.
- **Errors:** one error type with a stable `code`; limits, cache state and cost are in `meta`.
- **Discord:** turn rank data into a finished embed with one call.
- **Webhooks:** check the signature of a delivery. JavaScript and Python also skip repeats and call your function for each event.
- **Python and asyncio:** `AsyncUgiApi` has the same methods with `await`, so a Discord bot never freezes.

Another language? Generate a client from [`openapi.json`](openapi.json) with [OpenAPI Generator](https://openapi-generator.tech/), or import the file into Postman.

## Recipes

| Example | JavaScript | Python | PHP |
| --- | --- | --- | --- |
| Discord bot with a `/rank` command | [discord-bot.js](js/examples/discord-bot.js) | [discord_bot.py](python/examples/discord_bot.py) | |
| Player overview in the terminal | [player-stats.js](js/examples/player-stats.js) | [player_stats.py](python/examples/player_stats.py) | |
| Most played agents and maps, RR trend | [agent-stats.js](js/examples/agent-stats.js) | [agent_stats.py](python/examples/agent_stats.py) | [agent_stats.php](php/examples/agent_stats.php) |
| Ranks of a whole team at once | [team-ranks.js](js/examples/team-ranks.js) | [team_ranks.py](python/examples/team_ranks.py) | |
| Webhook receiver | [webhook-server.js](js/examples/webhook-server.js) | [webhook_flask.py](python/examples/webhook_flask.py) | [webhook.php](php/examples/webhook.php) |
| Post a rank card to a Discord channel | |  | [discord_rank.php](php/examples/discord_rank.php) |
| Small rank page with a cache | |  | [rank_page.php](php/examples/rank_page.php) |

Every example uses the published package. Copy a file into an empty folder, run the install command written at its top and start it with your key.

More, with previews: [api.ugilabs.com/examples](https://api.ugilabs.com/examples).

**Streaming?** You may not need code at all. The panel's [stream tools](https://api.ugilabs.com/panel/stream) give you a live rank box for OBS and a `!rank` command for Nightbot and StreamElements.

## Plans and limits

| | Basic | Advanced | Premium |
| --- | :-: | :-: | :-: |
| Price | Free | Free, on application | Paid |
| Matches per request | 5 | 10 | 20 |
| Stored records per page | 20 | 50 | 100 |
| Skip the cache with `?force=true` | – | – | ✓ |
| [Webhooks](#webhooks) | – | – | ✓ |

Three things are counted for each key:

1. **Requests per minute**
2. **Requests per day**, reset at 00:00 UTC
3. **Riot query budget**: spent only when we have to ask Riot for fresh data. Cached answers are free.

Current numbers and data freshness for each plan are in the [live table](https://api.ugilabs.com/docs/#rate-limiting). They can change, so read them from the response headers instead of hard-coding them.

## Saving requests

- **Save the PUUID.** Look a Riot ID up once, then use the `by-puuid` routes.
- **Reuse the ETag.** Send it back as `If-None-Match`; unchanged data comes back as an empty `304`.
- **Use webhooks** instead of asking for the same player every minute.
- **Watch the headers** and slow down before you reach zero.

| Header | Meaning |
| --- | --- |
| `X-RateLimit-Limit`, `-Remaining`, `-Reset` | Requests this minute (`X-RateLimit-Daily-*` for the day) |
| `X-RateLimit-Upstream-*` | Riot query budget per minute (`X-RateLimit-Upstream-Daily-*` for the day) |
| `X-Upstream-Cost` | Riot queries this request spent; `0` means none |
| `X-Cache`, `Age`, `X-Cache-TTL` | `HIT` or `MISS`, age in seconds, seconds it still counts as fresh |
| `RateLimit`, `RateLimit-Policy` | The same limits in the IETF draft format |
| `Retry-After` | Seconds to wait before trying again |
| `X-Region` | The region found when you asked with `auto` |
| `X-Request-Id` | Include it when you ask for help |

## Errors

```json
{ "status": 404, "error": "Player not found", "code": "player_not_found", "request_id": "ab85df05829198f2" }
```

Check `code` in your program. The `error` text is for people and may change.

| HTTP | What happened | Codes |
| :-: | --- | --- |
| 400 | Something in the request is wrong | `bad_request`, `missing_parameters`, `invalid_region`, `invalid_name`, `invalid_tag`, `invalid_puuid`, `invalid_match_id`, `invalid_act`, `invalid_locale`, `invalid_mode`, `invalid_map`, `invalid_agent`, `invalid_parameter`, `invalid_body`, `invalid_crosshair`, `act_unknown`, `force_not_allowed` |
| 401 | The key is missing or not valid | `api_key_missing`, `api_key_invalid` |
| 403 | The key may not do this | `ip_not_allowed`, `origin_not_allowed`, `forbidden`, `tier_locked` |
| 404 | Nothing found | `player_not_found`, `region_not_found`, `not_found`, `endpoint_not_found` |
| 405 | Wrong HTTP method | `method_not_allowed` |
| 409 | Webhook player conflict | `limit_reached`, `already_tracked` |
| 414 | The address is too long | `bad_request` |
| 429 | A limit is used up | `rate_limited`, `daily_quota_exceeded`, `user_daily_quota_exceeded`, `upstream_budget_exceeded` |
| 503 | Temporarily unavailable | `service_unavailable`, `maintenance` |

## Webhooks

Instead of asking again and again, let us call you. Set a URL in the [panel](https://api.ugilabs.com/panel/webhooks) and add the players to track there or through the API. Webhooks are part of the **Premium** plan; the current player limit and check interval are in the [docs](https://api.ugilabs.com/docs/#webhooks).

| Event | Sent when |
| --- | --- |
| `match.new` | a new match appears in the player's history |
| `rank.changed` | the tier or RR changes |
| `account.level_changed` | the account level changes |
| `webhook.test` | you press the test button in the panel |

```jsonc
{
  "event": "match.new",
  "delivery_id": "3f2a9c1e7b4d4f0a8e6b2c5d1a9f7e3b",
  "puuid": "44444444-…",
  "region": "eu",
  "label": "Main account",
  "changes": { "rr": { "from": 50, "to": 71 } },   // only what changed
  "data": {                                        // the state right now
    "account": { "name": "Name", "tag": "Tag", "account_level": 41 },
    "rank": { "tier": 12, "tier_name": "Gold 1", "rr": 71 },
    "last_match": { "queue": "competitive", "won": true, "kills": 20, "deaths": 10, "assists": 5 }
  },
  "sent_at": "2026-11-17T20:15:03Z"
}
```

Handling a delivery safely:

1. **Verify it.** `WebhookReceiver` (JavaScript, Python) or `WebhookReceiver::fromRequest` (PHP) does it. If you write it yourself, use the raw body, not re-encoded JSON.
2. **Answer `2xx` within 5 seconds**, then do the slow work.
3. **Skip repeats.** Retries keep the same `X-UGI-Delivery` id.

Failed deliveries are retried after 1, 5 and 30 minutes. After 20 failures in a row the webhook is switched off until you turn it on again.

**Only need messages in Discord?** Paste a Discord channel webhook URL in the panel and you get finished cards, with no server of your own.

## FAQ

**Is it free?**
Basic is free, and so is Advanced once your application is approved. Premium is paid.

**The rank I see is a few minutes old. Why?**
Answers come from a shared cache. How old they may be depends on your plan; `Age` tells you the exact number of seconds.

**`matches` shows a game but `stored-matches` does not?**
Stored data grows as matches are fetched through ugiAPI, and it can have gaps.

**Can I call it straight from my website?**
Call it from your server. Anything in browser code can be read by visitors, including your key.

**What is not available?**
Stores, inventories, live or pre-game matches, console players, Premier teams and esports data.

**The old `/v1/mmr` address still works. Should I switch?**
Yes, to `/v1/rank` and `/v1/rank-history`. The old routes are deprecated.

**Where do I get help?**
Open a ticket on the Support page of the [panel](https://api.ugilabs.com/panel/support) and include the `request_id`. For a problem in these clients, [open an issue](https://github.com/bnsware/valorant-api-unofficial/issues). Never post your key.

## Rules

The [Terms of Use](https://api.ugilabs.com/legal/terms) apply. The short version:

- Keep your key to yourself and stay within its limits.
- Do not offer tools that show other players' stores, wallets or inventories.
- Do not reveal hidden player names, and do not check accounts for sale, purchase or valuation.
- Do not collect player data or profile players at scale without their knowledge or consent.
- Do not use the data to harass, stalk or harm anyone, or for anything unlawful.

Breaking them can cost you your key and account.

## Legal

ugiAPI isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, Valorant and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

The code in this repository is released under the [MIT License](LICENSE). The API is provided "as is", without guarantees of uptime or data accuracy. Images of agents, maps and ranks come from [valorant-api.com](https://valorant-api.com).
