# ugiapi for JavaScript and TypeScript

The client for [ugiAPI](https://api.ugilabs.com), an unofficial Valorant API. No dependencies, TypeScript definitions included. Runs on Node.js 18+, Deno and Bun.

New here? [Create a free key](https://api.ugilabs.com/panel/) first. The [main README](../README.md) explains endpoints, limits and error codes.

## Install

```bash
npm install github:bnsware/valorant-api-unofficial
```

```js
import { UgiApi, UgiApiError } from 'ugiapi';

const api = new UgiApi({ apiKey: process.env.UGIAPI_KEY });

try {
  const { data, meta } = await api.player('eu', 'Name#Tag').rank();
  console.log(data.current_data.currenttierpatched, data.peak?.tier_patched);
  console.log('cache:', meta.cache, 'riot queries spent:', meta.upstreamCost);
} catch (e) {
  if (e instanceof UgiApiError && e.code === 'player_not_found') console.log('No such player');
  else throw e;
}
```

## Options

```js
new UgiApi({
  apiKey: 'YOUR_API_KEY',   // from https://api.ugilabs.com/panel/
  retries: 2,               // automatic retries on 429/503 using Retry-After
  maxRetryWait: 60,         // never wait longer than this (seconds)
  timeout: 15000,           // ms per request
  concurrency: 5,           // requests at the same time; the rest wait in line
  pace: true,               // pause when the per-minute limit is used up
  cache: false,             // true keeps answers in memory, see Cache
  userAgent: 'my-app/1.0',  // prepended to the User-Agent (Node only)
  fetch: customFetch,       // optional fetch implementation
});
```

> Do not ship your key to browsers. In a web app, call the API from your server.

## One player

`api.player(region, player)` takes `Name#Tag` or a PUUID and keeps it for you:

```js
const player = api.player('eu', 'Name#Tag');
const { data: rank } = await player.rank();
const { data: games } = await player.matches({ size: 5, mode: 'competitive' });
```

It has `account`, `rank`, `rankHistory`, `matches`, `matchPages`, `storedMatches`, `storedRankHistory` and `stats`. For several calls, start with `await player.resolve()`: it looks the PUUID up once and the later calls use it.

## Many players

Ask for as many as you like; the client sends five at a time and waits when the minute is used up:

```js
const ranks = await Promise.all(list.map((id) => api.player('eu', id).rank()));
```

## Cache

```js
const api = new UgiApi({ apiKey, cache: true });
```

Answers stay in memory as long as the API says they are fresh (`meta.local` is `true` when no request was sent). After that the ETag is checked, so unchanged data is not downloaded again. `force`, webhook calls and your own `etag` skip the cache; `api.clearCache()` empties it.

## Discord card

```js
import { rankEmbed } from 'ugiapi';

const { data: rank } = await player.rank();
const { data: history } = await player.rankHistory({ size: 5 });
await interaction.reply({ embeds: [rankEmbed(rank, { history, locale: 'en' })] }); // or 'tr'
```

## All methods

Every method takes one object and returns `Promise<{ data, meta }>`. Player methods accept either `{ name, tag }` or `{ puuid }`. All of them also accept `etag` and `signal` (AbortSignal).

| Method | Endpoint | Extra parameters |
| --- | --- | --- |
| `getAccount({ name, tag } \| { puuid })` | `/v1/account` | `region`, `enrich` |
| `getRank({ region, … })` | `/v1/rank` | `force` (Premium) |
| `getRankHistory({ region, … })` | `/v1/rank-history` | `size` (1–20), `force` |
| `getMatches({ region, … })` | `/v1/matches` | `size`, `mode`, `start`, `force` |
| `matchPages({ region, …, maxPages })` | `/v1/matches` | async iterator that follows `pagination.next_start` |
| `getStoredMatches({ region, … })` | `/v1/stored-matches` | `mode`, `map`, `agent`, `season`, `size`, `page` |
| `getStoredRankHistory({ region, … })` | `/v1/stored-rank-history` | `season`, `size`, `page` |
| `getStats({ region, … })` | `/v1/stats` | `mode`, `map`, `agent`, `season` |
| `getMatch({ matchId })` | `/v1/match` | `region` |
| `getLeaderboard({ region })` | `/v1/leaderboard` | `actId`, `size`, `start`, `search` |
| `getContent()` | `/v1/content` | `locale` |
| `getStatus({ region })` | `/v1/status` | no key needed |
| `getVersion()` | `/v1/version` | |
| `getCrosshair({ code })` | `/v1/crosshair` | `size` (32–1024), `format` (`png`, `svg`); `data` is a `Uint8Array` |
| `getWebhook()` | `/v1/webhook` | status and player limit |
| `getWebhookPlayers()` | `/v1/webhook/players` | |
| `addWebhookPlayer({ region, … })` | `POST /v1/webhook/players` | `label` |
| `removeWebhookPlayer({ id })` | `DELETE /v1/webhook/players/{id}` | |
| `request(path, query, opts)` | any | low-level escape hatch |

## `meta`

| Field | Meaning |
| --- | --- |
| `local` | `true` when the answer came from this client's memory |
| `cache`, `age`, `cacheTtl` | `HIT`/`MISS`, age of the data, seconds still fresh for your plan |
| `upstreamCost` | Riot queries this call spent (`0` = cache) |
| `rateLimit`, `daily` | `{ limit, remaining, reset }` for your request limits |
| `upstream`, `upstreamDaily` | `{ limit, remaining, reset }` for your Riot query budget |
| `policy`, `windows` | Parsed IETF `RateLimit-Policy` / `RateLimit` headers |
| `etag`, `notModified` | Pass `etag` on the next call; `notModified` is `true` on `304` |
| `requestId`, `retryAfter`, `deprecation` | Support id, `Retry-After` seconds, `Deprecation` header |

## Pagination

```js
for await (const { data } of api.matchPages({ region: 'eu', name: 'Name', tag: 'Tag', mode: 'competitive', size: 10, maxPages: 3 })) {
  for (const m of data.matches) console.log(m.match_id, m.player?.combat?.adr);
}
```

Each new page costs Riot queries. For long-term stats, prefer `getStoredMatches` (no Riot query cost).

## Errors

Every failed request throws a `UgiApiError`:

```js
try {
  await api.getRank({ region: 'eu', name: 'Name', tag: 'Tag' });
} catch (e) {
  if (!(e instanceof UgiApiError)) throw e;      // network problem or a bug
  if (e.code === 'player_not_found') return null;
  if (e.status === 429) console.log('try again in', e.retryAfter, 's');
  console.error(e.code, e.requestId);            // send requestId when you ask for help
}
```

Short waits are handled for you: the client retries `429` and `503` up to `retries` times, unless the wait is longer than `maxRetryWait` or a daily quota is used up.

## Agent and map stats

```js
const { data } = await api.getStats({ region: 'eu', name: 'Name', tag: 'Tag', mode: 'competitive' });
for (const s of data.agents) console.log(s.agent.name, s.matches, `${s.win_pct}%`, s.kd);
```

These totals come from matches stored by ugiAPI, not from the player's whole history.

## Crosshair image

```js
import { writeFile } from 'node:fs/promises';

const { data } = await api.getCrosshair({ code: '0;P;c;5;h;0', size: 256 });
await writeFile('crosshair.png', data);
```

## Webhooks

Manage tracked players from code (Premium):

```js
const { data: added } = await api.addWebhookPlayer({ region: 'eu', name: 'Name', tag: 'Tag', label: 'Main account' });
await api.removeWebhookPlayer({ id: added.id });
```

Receive them. The signature is checked, repeats are skipped and the answer is sent in time:

```js
import { WebhookReceiver } from 'ugiapi';

const hooks = new WebhookReceiver(process.env.UGIAPI_WEBHOOK_SECRET);
hooks.on('match.new', (event) => console.log(event.label, event.data.last_match));

app.post('/ugi', hooks.node());   // Express: before express.json(). Also works with node:http
// export default { fetch: hooks.fetch() }   for Deno, Bun and other fetch-style servers
```

Only need the check?

```js
import { verifyWebhook } from 'ugiapi';

const ok = await verifyWebhook({
  secret: process.env.UGIAPI_WEBHOOK_SECRET, // whsec_…
  body: rawBody,                             // raw bytes or string, NOT re-encoded JSON
  signature: req.headers['x-ugi-signature'],
  timestamp: req.headers['x-ugi-timestamp'],
});
```

Full example: [`examples/webhook-server.js`](examples/webhook-server.js).

## Tests

```bash
npm test                                  # offline
UGIAPI_KEY=your_key node js/test/test.mjs --live   # live smoke test
```
