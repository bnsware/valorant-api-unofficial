"""Offline tests: python -m pytest python/tests   (or: python python/tests/test_ugiapi.py)
Live smoke test: UGIAPI_KEY=your_key python python/tests/test_ugiapi.py --live
"""
import asyncio
import hashlib
import hmac
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import requests  # noqa: E402

from ugiapi import (AsyncUgiApi, UgiApi, UgiApiError, WebhookReceiver, parse_player, parse_ratelimit_header,  # noqa: E402
                    rank_embed, verify_webhook)  # noqa: E402


class FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def get(self, url, params=None, headers=None, timeout=None):
        self.calls.append((url, params, headers))
        status, body, hdrs = self.responses.pop(0)
        r = requests.Response()
        r.status_code = status
        r._content = b"" if body is None else json.dumps(body).encode()
        r.headers.update(hdrs or {})
        return r


def test_paths_and_meta():
    s = FakeSession([(200, {"status": 200, "data": {"ok": 1}}, {"X-Upstream-Cost": "2", "X-Cache": "MISS", "X-RateLimit-Remaining": "29"})])
    api = UgiApi("KEY", session=s)
    res = api.get_matches("eu", "Some Name", "0001", size=5, mode="competitive")
    assert res.data == {"ok": 1}
    url, params, headers = s.calls[0]
    assert url == "https://api.ugilabs.com/v1/matches/eu/Some%20Name/0001"
    assert params == {"size": 5, "mode": "competitive"}
    assert headers["Authorization"] == "Bearer KEY"
    assert res.meta.upstream_cost == 2 and res.meta.cache == "MISS" and res.meta.rate_limit.remaining == 29


def test_by_puuid():
    s = FakeSession([(200, {"status": 200, "data": {}}, {})])
    UgiApi("K", session=s).get_stored_matches("na", puuid="abc", map="Ascent", page=2)
    assert s.calls[0][0] == "https://api.ugilabs.com/v1/by-puuid/stored-matches/na/abc"
    assert s.calls[0][1] == {"map": "Ascent", "page": 2}


def test_new_reads():
    ok = (200, {"status": 200, "data": {}}, {})
    s = FakeSession([ok, ok, ok])
    api = UgiApi("K", session=s)
    api.get_stats("eu", "A B", "T", agent="Jett")
    api.get_stored_rank_history("eu", puuid="p", page=2)
    api.get_version()
    base = "https://api.ugilabs.com/v1/"
    assert [c[0] for c in s.calls] == [base + "stats/eu/A%20B/T", base + "by-puuid/stored-rank-history/eu/p", base + "version"]
    assert s.calls[0][1] == {"agent": "Jett"} and s.calls[1][1] == {"page": 2}


def test_crosshair_bytes():
    s = FakeSession([(200, {"x": 1}, {})])
    assert UgiApi("K", session=s).get_crosshair("0;P;c;5", size=128).data == b'{"x": 1}'
    assert s.calls[0][1] == {"code": "0;P;c;5", "size": 128}


def test_webhook_players():
    s = FakeSession([(201, {"status": 201, "data": {"id": 7}}, {}), (200, {"status": 200, "data": {"id": 7, "removed": True}}, {})])
    sent = []

    def request(method, url, params=None, json=None, headers=None, timeout=None):
        sent.append((method, url, json))
        return s.get(url, params, headers, timeout)

    s.request = request
    api = UgiApi("K", session=s)
    assert api.add_webhook_player("eu", "A", "B", label="me").data["id"] == 7
    assert api.remove_webhook_player(7).data["removed"] is True
    assert sent == [
        ("POST", "https://api.ugilabs.com/v1/webhook/players", {"region": "eu", "name": "A", "tag": "B", "label": "me"}),
        ("DELETE", "https://api.ugilabs.com/v1/webhook/players/7", None),
    ]


def test_error():
    s = FakeSession([(404, {"status": 404, "error": "Player not found", "code": "player_not_found", "request_id": "r1"}, {})])
    try:
        UgiApi("K", session=s).get_account("x", "y")
        raise AssertionError("expected error")
    except UgiApiError as e:
        assert e.code == "player_not_found" and e.status == 404 and e.request_id == "r1"


def test_retry_then_success():
    s = FakeSession([
        (429, {"status": 429, "error": "slow", "code": "rate_limited", "request_id": "a"}, {"Retry-After": "1"}),
        (200, {"status": 200, "data": {"ok": True}}, {}),
    ])
    assert UgiApi("K", session=s).get_status("eu").data == {"ok": True}
    assert len(s.calls) == 2


def test_no_retry_daily_quota():
    s = FakeSession([(429, {"status": 429, "error": "q", "code": "daily_quota_exceeded", "request_id": "b"}, {"Retry-After": "1"})])
    try:
        UgiApi("K", session=s).get_status("eu")
        raise AssertionError("expected error")
    except UgiApiError as e:
        assert e.code == "daily_quota_exceeded"
    assert len(s.calls) == 1


def test_not_modified():
    s = FakeSession([(304, None, {})])
    res = UgiApi("K", session=s).get_content(etag='"abc"')
    assert res.data is None and res.meta.not_modified
    assert s.calls[0][2]["If-None-Match"] == '"abc"'


def test_pages():
    page = lambda n: (200, {"status": 200, "data": {"pagination": {"next_start": n}, "matches": []}}, {})
    s = FakeSession([page(5), page(10), page(None)])
    assert len(list(UgiApi("K", session=s).iter_match_pages("eu", puuid="p", size=5, max_pages=10))) == 3
    assert s.calls[2][1]["start"] == 10


def test_ratelimit_header():
    p = parse_ratelimit_header('"minute";r=29;t=41, "riot-day";r=399;t=8000')
    assert p["minute"] == {"r": 29, "t": 41} and p["riot-day"]["r"] == 399


def test_webhook():
    secret = "whsec_" + "ab" * 24
    body = b'{"event":"webhook.test"}'
    ts = int(time.time())
    sig = "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    assert verify_webhook(secret, body, sig, ts)
    assert verify_webhook(secret, body.decode(), sig, str(ts))
    assert not verify_webhook(secret, body + b" ", sig, ts)
    assert not verify_webhook(secret, body, sig, ts - 3600)


PUUID = "6f1d2c3b-0000-4000-8000-000000000001"


def test_player_shortcut():
    ok = (200, {"status": 200, "data": {}}, {})
    s = FakeSession([ok, (200, {"status": 200, "data": {"puuid": PUUID, "name": "New", "tag": "EUW"}}, {}), ok, ok])
    api = UgiApi("K", session=s)
    p = api.player("eu", "Some Name#0001")
    p.rank()
    assert p.resolve().name == "New"
    p.stats(mode="competitive")
    api.player("na", PUUID).rank_history(size=3)
    base = "https://api.ugilabs.com/v1/"
    assert [c[0] for c in s.calls] == [base + "rank/eu/Some%20Name/0001", base + "account/Some%20Name/0001",
                                       base + "by-puuid/stats/eu/" + PUUID, base + "by-puuid/rank-history/na/" + PUUID]
    for bad in ("NoTag", "#x", "x#", "", None):
        try:
            parse_player(bad)
            raise AssertionError(bad)
        except ValueError:
            pass


class LimitedSession:
    """Six requests per window, like the real API."""

    def __init__(self, limit=6, window=1.5):
        self.limit, self.window, self.lock = limit, window, threading.Lock()
        self.used = self.active = self.peak = self.refused = self.sent = 0
        self.reset = time.monotonic() + window

    def get(self, url, params=None, headers=None, timeout=None):
        with self.lock:
            self.sent += 1
            self.active += 1
            self.peak = max(self.peak, self.active)
            if time.monotonic() >= self.reset:
                self.used, self.reset = 0, time.monotonic() + self.window
            over = self.used >= self.limit
            self.used += not over
            self.refused += over
            t = max(1, int(self.reset - time.monotonic() + 0.999))
            left = self.limit - self.used
        time.sleep(0.01)
        with self.lock:
            self.active -= 1
        r = requests.Response()
        r.status_code = 429 if over else 200
        r._content = b'{"status":429,"code":"rate_limited"}' if over else b'{"status":200,"data":1}'
        r.headers.update({"RateLimit": f'"minute";r={left};t={t}', **({"Retry-After": str(t)} if over else {})})
        return r


def test_paces_threads():
    s = LimitedSession()
    api = UgiApi("K", session=s, concurrency=3)
    with ThreadPoolExecutor(10) as pool:
        assert [r.data for r in pool.map(lambda _: api.get_version(), range(10))] == [1] * 10
    assert (s.refused, s.sent, s.peak) == (0, 10, 3)


def test_async_client():
    s = LimitedSession(limit=100)

    async def main():
        ticks = 0

        async def tick():
            nonlocal ticks
            while True:
                ticks += 1
                await asyncio.sleep(0.001)

        t = asyncio.ensure_future(tick())
        async with AsyncUgiApi("K", session=s, concurrency=2) as api:
            res = await asyncio.gather(*(api.get_version() for _ in range(6)))
            assert (await api.player("eu", "A#B").rank()).data == 1
        t.cancel()
        assert [r.data for r in res] == [1] * 6 and ticks > 5

        page = lambda n: (200, {"status": 200, "data": {"pagination": {"next_start": n}}}, {})  # noqa: E731
        async with AsyncUgiApi("K", session=FakeSession([page(5), page(None), (404, {"code": "player_not_found"}, {})])) as api:
            assert len([p async for p in api.player("eu", "A#B").iter_match_pages()]) == 2
            try:
                await api.get_rank("eu", "x", "y")
                raise AssertionError("expected error")
            except UgiApiError as e:
                assert e.code == "player_not_found"

    asyncio.run(main())


def test_cache():
    s = FakeSession([
        (200, {"status": 200, "data": {"n": 1}}, {"ETag": '"a"', "X-Cache-TTL": "0"}),
        (304, None, {"ETag": '"a"', "X-Cache-TTL": "60"}),
        (200, {"status": 200, "data": {"n": 9}}, {}),
    ])
    api = UgiApi("K", session=s, cache=True)
    api.get_version().data["n"] = "changed by the caller"
    assert api.get_version().data == {"n": 1}
    assert s.calls[1][2]["If-None-Match"] == '"a"'
    res = api.get_version()
    assert res.data == {"n": 1} and res.meta.local and len(s.calls) == 2
    api.clear_cache()
    assert api.get_version().data == {"n": 9}


def test_cache_skips_force_and_webhooks():
    s = FakeSession([(200, {"status": 200, "data": {}}, {"X-Cache-TTL": "60"})] * 5)
    api = UgiApi("K", session=s, cache=10)
    for _ in range(2):
        api.get_rank("eu", "a", "b")
        api.get_rank("eu", "a", "b", force=True)
        api.get_webhook_players()
    assert len(s.calls) == 5


def test_rank_embed():
    rank = {"name": "A_b", "tag": "T", "peak": {"tier_patched": "Immortal 1"}, "current_data": {
        "currenttier": 21, "currenttierpatched": "Ascendant 1", "ranking_in_tier": 47, "wins": 31, "games": 58,
        "tier_details": {"icon": "https://x/i.png"}}}
    e = rank_embed(rank, {"history": [{"ranked_rating_earned": 20}, {"ranked_rating_earned": -15}, {"ranked_rating_earned": None}]})
    assert e["title"] == "A\\_b#T" and e["description"] == "**Ascendant 1** · 47 RR" and e["color"] == 0x34B27B
    assert e["fields"][2]["value"] == "+20  -15" and e["thumbnail"]["url"] == "https://x/i.png"
    u = rank_embed({"name": None, "tag": None, "peak": None, "current_data": {"currenttier": 0, "currenttierpatched": "Unranked"}}, locale="tr")
    assert u["description"] == "**Unranked**" and u["fields"][1]["value"] == "0 galibiyet / 0 maç"


RANK = {"name": "A_b", "tag": "T", "puuid": "p", "peak": {"tier_patched": "Immortal 1"}, "current_data": {
    "currenttier": 21, "currenttierpatched": "Ascendant 1", "ranking_in_tier": 47, "wins": 31, "games": 58,
    "tier_details": {"icon": "https://x/i.png"}}}
TOTALS = {"matches": 2, "wins": 1, "losses": 1, "win_pct": 50, "kills": 30, "deaths": 20, "assists": 5, "kd": 1.5,
          "headshot_pct": 25, "adr": 140}


def _ok(data, headers=None):
    return 200, {"status": 200, "data": data}, headers or {}


def test_simple_use():
    def team(won, rounds):
        return {"won": won, "rounds_won": rounds}

    me = {"team": "Blue", "character_details": {"name": "Jett"}, "stats": {"kills": 20, "deaths": 10, "assists": 3},
          "combat": {"headshot_pct": 30, "adr": 150}}
    s = FakeSession([
        _ok(RANK, {"X-Region": "eu"}),
        _ok({"history": [{"match_id": "m", "map_details": {"name": "Ascent"}, "ranked_rating_earned": 20,
                          "ranked_rating_after_update": 47, "tier": "Ascendant 1", "won": True, "date": "d"},
                         {"match_id": "n", "ranked_rating_earned": -15}]}),
        _ok({"matches": [
            {"match_id": "m", "map_details": {"name": "Ascent"}, "player": me, "teams": {"Blue": team(True, 13), "Red": team(False, 9)}},
            {"match_id": "n", "player": me, "teams": {"Blue": team(False, 14), "Red": team(False, 14)}},
            {"match_id": "o", "player": None, "teams": {}}]}),
        _ok({"name": "A", "tag": "T", "region": "eu", "summary": TOTALS, "agents": [{"agent": {"name": "Jett"}, **TOTALS}],
             "maps": [{"map": {"name": "Ascent"}, **TOTALS}]}),
        _ok({"name": "A", "tag": "T", "puuid": "p", "account_level": 99, "card_details": {"small": "s"}, "title_details": None}),
    ])
    ugi = UgiApi("KEY", session=s)
    rank = ugi.rank("A_b#T")
    assert (rank.tier, rank.tier_id, rank.rr, rank.peak, rank.region) == ("Ascendant 1", 21, 47, "Immortal 1", "eu")
    assert rank.raw["current_data"]["wins"] == rank.wins == 31 and "raw" not in repr(rank)
    history = ugi.history("A#T", size=2)
    assert (history[0].map, history[0].change, history[0].rr) == ("Ascent", 20, 47)
    won, draw, none = ugi.matches("A#T", "EU", size=3)
    assert (won.map, won.agent, won.kills, won.won, won.score, won.adr) == ("Ascent", "Jett", 20, True, "13-9", 150)
    assert (draw.won, draw.score, none.won, none.kills) == (None, "14-14", None, None)
    stats = ugi.stats("A#T", mode="competitive")
    assert (stats.win_rate, stats.agents[0].name, stats.maps[0].kd) == (50, "Jett", 1.5)
    account = ugi.account("A#T", region="eu")
    assert (account.level, account.card, account.title, account.region) == (99, "s", None, "eu")
    assert [c[0].replace("https://api.ugilabs.com/v1", "") for c in s.calls] == [
        "/rank/auto/A_b/T", "/rank-history/auto/A/T", "/matches/eu/A/T", "/stats/auto/A/T", "/account/A/T"]
    embed = rank_embed(rank, history)
    assert embed["description"] == "**Ascendant 1** · 47 RR" and embed["fields"][2]["value"] == "+20  -15"


def test_simple_use_explains_mistakes():
    ugi = UgiApi("KEY", session=FakeSession([]))
    for call, text in ((lambda: ugi.rank("A#T", "tr"), "eu (Europe, Türkiye)"), (lambda: ugi.rank("A"), "Name#Tag"),
                       (lambda: UgiApi("K", region="xx"), "Unknown region")):
        try:
            call()
        except ValueError as e:
            assert text in str(e)
        else:
            raise AssertionError("expected ValueError")


def test_simple_use_async():
    async def main():
        async with AsyncUgiApi("KEY", session=FakeSession([_ok(RANK)]), region="eu") as ugi:
            return await ugi.rank("A_b#T")

    rank = asyncio.run(main())
    assert (rank.tier, rank.region) == ("Ascendant 1", "eu")


def test_webhook_receiver():
    hooks, got = WebhookReceiver("whsec_test"), []

    @hooks.on("match.new")
    def broken(event):
        raise RuntimeError("boom")

    @hooks.on("*")
    def every(event):
        got.append(event["delivery_id"])

    def make(i, key="whsec_test"):
        body, ts = json.dumps({"event": "match.new", "delivery_id": i}).encode(), str(int(time.time()))
        sig = hmac.new(key.encode(), ts.encode() + b"." + body, hashlib.sha256).hexdigest()
        return body, {"X-UGI-Signature": "sha256=" + sig, "x-ugi-timestamp": ts}

    import logging
    logging.getLogger("ugiapi").disabled = True
    assert hooks.handle(*make("1"), background=False) == 200
    assert hooks.handle(*make("1"), background=False) == 200
    assert hooks.handle(*make("2", "wrong"), background=False) == 401
    assert got == ["1"]


def live():
    key = os.environ.get("UGIAPI_KEY")
    if not key:
        raise SystemExit("Set UGIAPI_KEY to run the live smoke test.")
    api = UgiApi(key)
    assert UgiApi().get_status("eu").meta.status == 200
    puuid = api.get_leaderboard("eu", size=1).data["players"][0]["puuid"]
    assert isinstance(api.get_rank("eu", puuid=puuid).data["current_data"]["currenttier"], int)
    assert isinstance(api.get_rank_history("eu", puuid=puuid, size=1).data["history"], list)
    assert api.get_matches("eu", puuid=puuid, size=1, mode="competitive").data["mode"] == "competitive"
    stored = api.get_stored_matches("eu", puuid=puuid, size=1)
    assert isinstance(stored.data["summary"]["matches"], int) and stored.meta.policy
    try:
        api.get_matches("eu", "a", "b", mode="nope")
        raise AssertionError("expected invalid_mode")
    except UgiApiError as e:
        assert e.code == "invalid_mode"
    print("ok - live smoke test")


if __name__ == "__main__":
    n = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            n += 1
            print(f"ok - {name}")
    if "--live" in sys.argv:
        live()
    print(f"\n{n} offline tests passed")
