# ugiapi for Python

The client for [ugiAPI](https://api.ugilabs.com), an unofficial Valorant API. One file, Python 3.8+, needs only `requests`.

New here? [Create a free key](https://api.ugilabs.com/panel/) first. The [main README](https://github.com/bnsware/valorant-api-unofficial#readme) explains endpoints, limits and error codes.

## Install

```bash
pip install "git+https://github.com/bnsware/valorant-api-unofficial#subdirectory=python"
```

Or just copy [`ugiapi.py`](https://github.com/bnsware/valorant-api-unofficial/blob/main/python/ugiapi.py) into your project.

```python
from ugiapi import UgiApi, UgiApiError

api = UgiApi("YOUR_API_KEY")

try:
    res = api.player("eu", "Name#Tag").rank()
    print(res.data["current_data"]["currenttierpatched"], (res.data["peak"] or {}).get("tier_patched"))
    print("cache:", res.meta.cache, "riot queries spent:", res.meta.upstream_cost)
except UgiApiError as e:
    if e.code == "player_not_found":
        print("No such player")
    else:
        raise
```

## Options

```python
UgiApi(
    "YOUR_API_KEY",           # from https://api.ugilabs.com/panel/
    retries=2,                # automatic retries on 429/503 using Retry-After
    max_retry_wait=60,        # never wait longer than this (seconds)
    timeout=15,               # seconds per request
    user_agent="my-app/1.0",  # prepended to the User-Agent
    concurrency=5,            # requests at the same time; the rest wait in line
    pace=True,                # pause when the per-minute limit is used up
    cache=False,              # True keeps answers in memory, see Cache
    session=None,             # optional requests.Session
)
```

## One player

`api.player(region, player)` takes `Name#Tag` or a PUUID and keeps it for you:

```python
player = api.player("eu", "Name#Tag")
rank = player.rank().data
games = player.matches(size=5, mode="competitive").data["matches"]
```

It has `account`, `rank`, `rank_history`, `matches`, `match_pages`, `stored_matches`, `stored_rank_history` and `stats`. For several calls, start with `player.resolve()`: it looks the PUUID up once and the later calls use it.

## asyncio

For discord.py, FastAPI and other async programs. Same methods, with `await`:

```python
from ugiapi import AsyncUgiApi

async with AsyncUgiApi("YOUR_API_KEY") as api:
    rank = (await api.player("eu", "Name#Tag").rank()).data
    many = await asyncio.gather(*(api.player("eu", p).rank() for p in players))
```

Requests run in a small thread pool, so nothing extra has to be installed. Five are sent at a time and the client waits when the minute is used up.

## Cache

```python
api = UgiApi("YOUR_API_KEY", cache=True)
```

Answers stay in memory as long as the API says they are fresh (`meta.local` is `True` when no request was sent). After that the ETag is checked, so unchanged data is not downloaded again. `force`, webhook calls and your own `etag` skip the cache; `api.clear_cache()` empties it.

## Discord card

```python
from ugiapi import rank_embed

card = rank_embed(player.rank().data, history=player.rank_history(size=5).data, locale="en")  # or "tr"
embed = discord.Embed.from_dict(card)
```

## All methods

Every method returns a `Result` with `.data` and `.meta`. Player methods take `name, tag` or `puuid=...`. All of them accept `etag=...`.

| Method | Endpoint | Extra parameters |
| --- | --- | --- |
| `get_account(name, tag)` / `get_account(puuid=…)` | `/v1/account` | `region`, `enrich` |
| `get_rank(region, name, tag)` | `/v1/rank` | `force` (Premium) |
| `get_rank_history(region, name, tag)` | `/v1/rank-history` | `size` (1–20), `force` |
| `get_matches(region, name, tag)` | `/v1/matches` | `size`, `mode`, `start`, `force` |
| `iter_match_pages(region, name, tag)` | `/v1/matches` | generator that follows `pagination.next_start`; `max_pages` |
| `get_stored_matches(region, name, tag)` | `/v1/stored-matches` | `mode`, `map`, `agent`, `season`, `size`, `page` |
| `get_stored_rank_history(region, name, tag)` | `/v1/stored-rank-history` | `season`, `size`, `page` |
| `get_stats(region, name, tag)` | `/v1/stats` | `mode`, `map`, `agent`, `season` |
| `get_match(match_id)` | `/v1/match` | `region` |
| `get_leaderboard(region)` | `/v1/leaderboard` | `act_id`, `size`, `start`, `search` |
| `get_content()` | `/v1/content` | `locale` |
| `get_status(region)` | `/v1/status` | no key needed |
| `get_version()` | `/v1/version` | |
| `get_crosshair(code)` | `/v1/crosshair` | `size` (32–1024), `format` (`png`, `svg`); `.data` is `bytes` |
| `get_webhook()` | `/v1/webhook` | status and player limit |
| `get_webhook_players()` | `/v1/webhook/players` | |
| `add_webhook_player(region, name, tag)` | `POST /v1/webhook/players` | `puuid`, `label` |
| `remove_webhook_player(id)` | `DELETE /v1/webhook/players/{id}` | |
| `request(path, params)` | any | low-level escape hatch |

`meta` fields: `local`, `cache`, `age`, `cache_ttl`, `upstream_cost`, `rate_limit`, `daily`, `upstream`, `upstream_daily` (each `Window(limit, remaining, reset)`), `policy`, `windows` (parsed IETF headers), `etag`, `not_modified`, `request_id`, `retry_after`, `deprecation`.

## Long-term stats

```python
s = api.get_stored_matches("eu", "Name", "Tag", mode="competitive", agent="Jett").data
print(s["summary"])          # matches, wins, losses, win_pct, kd, headshot_pct, adr, acs, ...
for m in s["matches"]:
    print(m["started_at"], m["map"]["name"], m["player"]["kills"], m["result"]["won"])
```

These numbers come from matches stored by ugiAPI, not from the player's whole history.

## Agent and map stats

```python
stats = api.get_stats("eu", "Name", "Tag", mode="competitive").data
for s in stats["agents"]:
    print(s["agent"]["name"], s["matches"], s["win_pct"], s["kd"])
```

## Errors

Every failed request raises a `UgiApiError`:

```python
try:
    api.get_rank("eu", "Name", "Tag")
except UgiApiError as e:
    if e.status == 429:
        print("try again in", e.retry_after, "s")
    print(e.code, e.request_id)   # send request_id when you ask for help
```

Short waits are handled for you: the client retries `429` and `503` up to `retries` times, unless the wait is longer than `max_retry_wait` or a daily quota is used up.

## Crosshair image

```python
png = api.get_crosshair("0;P;c;5;h;0", size=256).data
with open("crosshair.png", "wb") as f:
    f.write(png)
```

## Webhooks

Manage tracked players from code (Premium):

```python
added = api.add_webhook_player("eu", "Name", "Tag", label="Main account").data
api.remove_webhook_player(added["id"])
```

Receive them. The signature is checked, repeats are skipped and your functions run in the background, so the answer is sent in time:

```python
from ugiapi import WebhookReceiver

hooks = WebhookReceiver(os.environ["UGIAPI_WEBHOOK_SECRET"])

@hooks.on("match.new")
def new_match(event):
    print(event["label"], event["data"]["last_match"])

@app.post("/ugi")          # Flask; any framework works
def ugi():
    return "", hooks.handle(request.get_data(), request.headers)
```

Only need the check?

```python
from ugiapi import verify_webhook

ok = verify_webhook(secret, raw_body, request.headers["X-UGI-Signature"], request.headers["X-UGI-Timestamp"])
```

Full examples: [`webhook_flask.py`](https://github.com/bnsware/valorant-api-unofficial/blob/main/python/examples/webhook_flask.py), [`discord_bot.py`](https://github.com/bnsware/valorant-api-unofficial/blob/main/python/examples/discord_bot.py).

## Tests

```bash
python python/tests/test_ugiapi.py                          # offline
UGIAPI_KEY=your_key python python/tests/test_ugiapi.py --live   # live smoke test
```
