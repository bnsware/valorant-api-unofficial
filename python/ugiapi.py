"""ugiapi: Python client for ugiAPI, an unofficial Valorant API (https://api.ugilabs.com).

Single file, one dependency (requests). Python 3.8+.

    from ugiapi import UgiApi
    ugi = UgiApi("YOUR_API_KEY")
    rank = ugi.rank("Name#Tag")
    print(rank.tier, rank.rr)
"""
from __future__ import annotations

import asyncio
import copy
import functools
import hashlib
import hmac
import json as _json
import logging
import os
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from typing import Any, AsyncIterator, Callable, Dict, Iterator, List, Mapping, Optional, Tuple, Union
from urllib.parse import quote

import requests

__version__ = "1.5.0"
__all__ = ["UgiApi", "AsyncUgiApi", "Player", "AsyncPlayer", "UgiApiError", "Result", "Meta", "WebhookReceiver",
           "RankInfo", "HistoryInfo", "MatchInfo", "TotalsInfo", "StatsInfo", "AccountInfo",
           "rank_embed", "parse_player", "verify_webhook", "parse_ratelimit_header", "REGIONS", "MODES"]

DEFAULT_BASE_URL = "https://api.ugilabs.com"
REGIONS = ("eu", "na", "ap", "kr", "br", "latam")
_REGION_HELP = ("eu (Europe, Türkiye), na (North America), ap (Asia Pacific), kr (Korea), br (Brazil), "
                "latam (Latin America) or auto")
MODES = ("competitive", "unrated", "swiftplay", "spikerush", "deathmatch", "teamdeathmatch",
         "premier", "escalation", "replication", "snowball", "newmap", "custom")
_RETRYABLE = {"rate_limited", "upstream_rate_limited", "upstream_budget_exceeded", "service_unavailable", "maintenance"}


def _num(v: Optional[str]) -> Optional[float]:
    if v is None or v == "":
        return None
    try:
        f = float(v)
        return int(f) if f.is_integer() else f
    except ValueError:
        return None


def parse_ratelimit_header(value: Optional[str]) -> Dict[str, Dict[str, Optional[float]]]:
    """Parses an IETF RateLimit / RateLimit-Policy header into {name: {q, w, r, t}}."""
    out: Dict[str, Dict[str, Optional[float]]] = {}
    if not value:
        return out
    for item in value.split(","):
        item = item.strip()
        if not item.startswith('"') or '"' not in item[1:]:
            continue
        name, _, rest = item[1:].partition('"')
        entry = {}
        for kv in rest.split(";"):
            if "=" in kv:
                k, v = kv.split("=", 1)
                entry[k.strip()] = _num(v.strip())
        out[name] = entry
    return out


@dataclass
class Window:
    limit: Optional[float] = None
    remaining: Optional[float] = None
    reset: Optional[float] = None


@dataclass
class Meta:
    status: int
    request_id: Optional[str] = None
    cache: Optional[str] = None
    age: Optional[float] = None
    cache_ttl: Optional[float] = None
    etag: Optional[str] = None
    not_modified: bool = False
    retry_after: Optional[float] = None
    upstream_cost: Optional[float] = None
    rate_limit: Window = field(default_factory=Window)
    daily: Window = field(default_factory=Window)
    upstream: Window = field(default_factory=Window)
    upstream_daily: Window = field(default_factory=Window)
    policy: Dict[str, Dict[str, Optional[float]]] = field(default_factory=dict)
    windows: Dict[str, Dict[str, Optional[float]]] = field(default_factory=dict)
    deprecation: Optional[str] = None
    region: Optional[str] = None  # region the player was found in, on player endpoints
    local: bool = False  # True when the answer came from this client's own memory

    @classmethod
    def from_response(cls, r: requests.Response) -> "Meta":
        h = r.headers

        def win(prefix: str) -> Window:
            return Window(_num(h.get(prefix + "Limit")), _num(h.get(prefix + "Remaining")), _num(h.get(prefix + "Reset")))

        return cls(
            status=r.status_code,
            request_id=h.get("X-Request-Id"),
            cache=h.get("X-Cache"),
            age=_num(h.get("Age")),
            cache_ttl=_num(h.get("X-Cache-TTL")),
            etag=h.get("ETag"),
            not_modified=r.status_code == 304,
            retry_after=_num(h.get("Retry-After")),
            upstream_cost=_num(h.get("X-Upstream-Cost")),
            rate_limit=win("X-RateLimit-"),
            daily=win("X-RateLimit-Daily-"),
            upstream=win("X-RateLimit-Upstream-"),
            upstream_daily=win("X-RateLimit-Upstream-Daily-"),
            policy=parse_ratelimit_header(h.get("RateLimit-Policy")),
            windows=parse_ratelimit_header(h.get("RateLimit")),
            deprecation=h.get("Deprecation"),
            region=h.get("X-Region"),
        )


@dataclass
class Result:
    data: Any
    meta: Meta


class UgiApiError(Exception):
    """Raised for every non-2xx response. Branch on `code`, not on the message."""

    def __init__(self, status: int, code: str, message: str, request_id: Optional[str] = None,
                 details: Optional[dict] = None, meta: Optional[Meta] = None):
        super().__init__(f"{status} {code}: {message}")
        self.status = status
        self.code = code
        self.message = message
        self.request_id = request_id
        self.details = details
        self.meta = meta

    @property
    def retry_after(self) -> Optional[float]:
        return self.meta.retry_after if self.meta else None


def _q(v: str) -> str:
    return quote(str(v), safe="")


_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)


def parse_player(value: str) -> Dict[str, str]:
    """"Name#Tag" -> {"name", "tag"}; a PUUID -> {"puuid"}."""
    text = str(value or "").strip()
    if _UUID.fullmatch(text):
        return {"puuid": text}
    name, _, tag = text.rpartition("#")
    if not name.strip() or not tag.strip():
        raise ValueError('Pass a player as "Name#Tag" or a PUUID.')
    return {"name": name.strip(), "tag": tag.strip()}


def _parse_region(value: str) -> str:
    region = str(value or "").strip().lower()
    if region != "auto" and region not in REGIONS:
        raise ValueError(f'Unknown region "{value}". Use {_REGION_HELP}.')
    return region


# ---------------------------------------------------------------- simple answers
@dataclass
class RankInfo:
    name: Optional[str]
    tag: Optional[str]
    puuid: str
    region: str
    tier: str  # for example "Ascendant 1"
    tier_id: int
    rr: Optional[int]
    wins: Optional[int]
    games: Optional[int]
    peak: Optional[str]
    icon: Optional[str]
    raw: dict = field(repr=False)  # the full answer
    meta: Meta = field(repr=False)


@dataclass
class HistoryInfo:
    match_id: str
    map: Optional[str]
    change: Optional[int]  # RR won or lost
    rr: Optional[int]  # RR after the match
    tier: Optional[str]
    won: Optional[bool]
    date: Optional[str]


@dataclass
class MatchInfo:
    id: str
    map: Optional[str]
    mode: Optional[str]
    date: Optional[str]
    agent: Optional[str]
    kills: Optional[int]
    deaths: Optional[int]
    assists: Optional[int]
    won: Optional[bool]  # None for a draw and for modes without teams
    score: Optional[str]  # "13-9", own team first
    headshot_pct: Optional[float]
    adr: Optional[float]


@dataclass
class TotalsInfo:
    name: Optional[str]  # agent or map
    matches: int
    wins: int
    losses: int
    win_rate: Optional[float]
    kills: int
    deaths: int
    assists: int
    kd: Optional[float]
    headshot_pct: Optional[float]
    adr: Optional[float]


@dataclass
class StatsInfo(TotalsInfo):
    tag: Optional[str]
    region: str
    agents: List[TotalsInfo]
    maps: List[TotalsInfo]
    raw: dict = field(repr=False)
    meta: Meta = field(repr=False)


@dataclass
class AccountInfo:
    name: Optional[str]
    tag: Optional[str]
    puuid: str
    region: str
    level: Optional[int]
    card: Optional[str]  # image address
    title: Optional[str]
    raw: dict = field(repr=False)
    meta: Meta = field(repr=False)


def _totals(s: dict) -> Dict[str, Any]:
    return {"win_rate": s.get("win_pct"), **{k: s.get(k) for k in (
        "matches", "wins", "losses", "kills", "deaths", "assists", "kd", "headshot_pct", "adr")}}


def _match_info(m: dict) -> MatchInfo:
    me = m.get("player") or {}
    teams = m.get("teams") or {}
    own = teams.get(me.get("team"))
    other = next((t for k, t in teams.items() if k != me.get("team")), None) if own else None
    draw = other and own["rounds_won"] == other["rounds_won"]
    stats, combat = me.get("stats") or {}, me.get("combat") or {}
    return MatchInfo(
        id=m["match_id"], map=(m.get("map_details") or {}).get("name") or m.get("map"), mode=m.get("game_mode"),
        date=m.get("game_start"), agent=(me.get("character_details") or {}).get("name"),
        kills=stats.get("kills"), deaths=stats.get("deaths"), assists=stats.get("assists"),
        won=own["won"] if own and not draw else None,
        score=f"{own['rounds_won']}-{other['rounds_won']}" if other else None,
        headshot_pct=combat.get("headshot_pct"), adr=combat.get("adr"))


class _Pacer:
    """Limits parallel requests and pauses when the per-minute limit is used up."""

    def __init__(self, concurrency: int, max_wait: float):
        self.concurrency = max(1, concurrency)
        self.max_wait = max_wait
        self.active = 0
        self.remaining: Optional[float] = None
        self.reset_at = 0.0
        self.cond = threading.Condition()

    def acquire(self) -> None:
        with self.cond:
            while True:
                left = self.reset_at - time.monotonic()
                if left <= 0:
                    self.remaining = None
                # A reset further away than we may wait: send it and let the API decide.
                free = self.remaining is None or left > self.max_wait or self.remaining - self.active > 0
                if self.active < self.concurrency and free:
                    self.active += 1
                    return
                self.cond.wait(None if self.active > 0 else left + 0.05)

    def release(self) -> None:
        with self.cond:
            self.active -= 1
            self.cond.notify_all()

    def learn(self, remaining: Optional[float], seconds: Optional[float]) -> None:
        if remaining is None or not seconds or seconds <= 0:
            return
        with self.cond:
            reset_at = time.monotonic() + seconds
            # Responses can arrive out of order: within one window only the lowest value counts.
            if self.remaining is not None and abs(self.reset_at - reset_at) < 3:
                remaining = min(self.remaining, remaining)
            self.remaining, self.reset_at = remaining, reset_at


class _Entry:
    __slots__ = ("data", "meta", "etag", "fresh_until")

    def __init__(self, data: Any, meta: "Meta", etag: Optional[str], fresh_until: float):
        self.data, self.meta, self.etag, self.fresh_until = data, meta, etag, fresh_until


class UgiApi:
    """The client. Safe to share between threads.

    api_key         your key (default: the UGIAPI_KEY environment variable)
    region          region for rank(), matches(), stats()... (default "auto": found for you)
    retries         automatic retries on 429/503 using Retry-After
    max_retry_wait  never wait longer than this (seconds)
    concurrency     requests sent at the same time; other threads wait in line
    pace            pause when the per-minute limit is used up (default: on unless retries is 0)
    cache           True keeps answers in memory; a number also sets the seconds used when the API
                    does not say how long the data stays fresh (default 30)
    """

    def __init__(self, api_key: Optional[str] = None, base_url: str = DEFAULT_BASE_URL, retries: int = 2,
                 max_retry_wait: float = 60, timeout: float = 15, user_agent: Optional[str] = None,
                 session: Optional[requests.Session] = None, *, concurrency: int = 5,
                 pace: Optional[bool] = None, cache: Union[bool, float] = False, cache_size: int = 500,
                 region: str = "auto"):
        self.api_key = api_key or os.environ.get("UGIAPI_KEY")
        self.region = _parse_region(region)
        self.base_url = base_url.rstrip("/")
        self.retries = retries
        self.max_retry_wait = max_retry_wait
        self.timeout = timeout
        self._own_session = session
        self._local = threading.local()
        ua = f"ugiapi-python/{__version__}"
        self.user_agent = f"{user_agent} {ua}" if user_agent else ua
        self._pacer = _Pacer(concurrency, max_retry_wait if (retries > 0 if pace is None else pace) else -1)
        self._cache: Optional[Dict[str, _Entry]] = {} if cache is not False else None
        self._cache_ttl = 30.0 if isinstance(cache, bool) else float(cache)
        self._cache_size = cache_size
        self._cache_lock = threading.Lock()

    @property
    def session(self) -> requests.Session:
        """Your session if you passed one, otherwise one per thread."""
        if self._own_session is not None:
            return self._own_session
        if not hasattr(self._local, "session"):
            self._local.session = requests.Session()
        return self._local.session

    @session.setter
    def session(self, value: Optional[requests.Session]) -> None:
        self._own_session = value

    # ------------------------------------------------------------ core
    def request(self, path: str, params: Optional[Dict[str, Any]] = None, etag: Optional[str] = None, *,
                method: str = "GET", json: Optional[dict] = None, raw: bool = False) -> Result:
        """Low-level request. `json` is the request body; `raw=True` returns bytes (images)."""
        query = {k: v for k, v in (params or {}).items() if v is not None and v != "" and v is not False}
        if self._cache is None or method != "GET" or etag or "force" in query or path.startswith("/v1/webhook"):
            return self._send(path, query, etag, method, json, raw)

        key = path + "?" + "&".join(f"{k}={_q(v)}" for k, v in sorted(query.items()))
        with self._cache_lock:
            entry = self._cache.get(key)
        if entry and entry.fresh_until > time.monotonic():
            return Result(copy.deepcopy(entry.data), replace(entry.meta, local=True))
        res = self._send(path, query, entry.etag if entry else None, method, json, raw)
        data = entry.data if entry and res.meta.not_modified else res.data
        ttl = self._cache_ttl if res.meta.cache_ttl is None else res.meta.cache_ttl
        with self._cache_lock:
            self._cache.pop(key, None)
            self._cache[key] = _Entry(data, res.meta, res.meta.etag or (entry.etag if entry else None), time.monotonic() + ttl)
            if len(self._cache) > self._cache_size:
                self._cache.pop(next(iter(self._cache)))
        return Result(copy.deepcopy(data), res.meta)

    def clear_cache(self) -> None:
        """Forgets everything kept in memory."""
        if self._cache is not None:
            with self._cache_lock:
                self._cache.clear()

    def _send(self, path: str, query: Dict[str, Any], etag: Optional[str], method: str, json: Optional[dict], raw: bool) -> Result:
        headers = {"Accept": "*/*" if raw else "application/json", "User-Agent": self.user_agent}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if etag:
            headers["If-None-Match"] = etag
        attempt = 0
        while True:
            self._pacer.acquire()
            try:
                if method == "GET":
                    r = self.session.get(self.base_url + path, params=query, headers=headers, timeout=self.timeout)
                else:
                    r = self.session.request(method, self.base_url + path, params=query, json=json, headers=headers, timeout=self.timeout)
                meta = Meta.from_response(r)
                minute = meta.windows.get("minute", {})
                self._pacer.learn(minute.get("r"), minute.get("t"))
            finally:
                self._pacer.release()
            if r.status_code == 304:
                return Result(None, meta)
            if raw and r.ok:
                return Result(r.content, meta)
            try:
                body = r.json()
            except ValueError:
                body = None
            if r.ok and isinstance(body, dict) and "data" in body:
                return Result(body["data"], meta)
            body = body if isinstance(body, dict) else {}
            err = UgiApiError(r.status_code, body.get("code") or ("invalid_response" if r.ok else "http_error"),
                              body.get("error") or r.text[:200], body.get("request_id") or meta.request_id,
                              body.get("details"), meta)
            wait = meta.retry_after if meta.retry_after is not None else (5 if r.status_code == 503 else None)
            if err.code == "rate_limited":
                self._pacer.learn(0, wait)
            if attempt < self.retries and err.code in _RETRYABLE and wait is not None and wait <= self.max_retry_wait:
                attempt += 1
                time.sleep(max(1, wait))
                continue
            raise err

    # ------------------------------------------------------------ simple use
    # Every method takes "Name#Tag" or a PUUID, and an optional region.
    def rank(self, player: str, region: Optional[str] = None, *, force: bool = False) -> RankInfo:
        """rank = ugi.rank("Name#Tag"); rank.tier; rank.rr"""
        region = _parse_region(region or self.region)
        res = self.get_rank(region, **parse_player(player), force=force)
        d, now = res.data, res.data["current_data"]
        return RankInfo(
            name=d.get("name"), tag=d.get("tag"), puuid=d["puuid"], region=res.meta.region or region,
            tier=now["currenttierpatched"], tier_id=now["currenttier"], rr=now.get("ranking_in_tier"),
            wins=now.get("wins"), games=now.get("games"), peak=(d.get("peak") or {}).get("tier_patched"),
            icon=(now.get("tier_details") or {}).get("icon"), raw=d, meta=res.meta)

    def history(self, player: str, region: Optional[str] = None, *, size: Optional[int] = None,
                force: bool = False) -> List[HistoryInfo]:
        """Last RR changes, newest first."""
        res = self.get_rank_history(_parse_region(region or self.region), **parse_player(player), size=size, force=force)
        return [HistoryInfo(
            match_id=h["match_id"], map=(h.get("map_details") or {}).get("name") or h.get("map"),
            change=h.get("ranked_rating_earned"), rr=h.get("ranked_rating_after_update"), tier=h.get("tier"),
            won=h.get("won"), date=h.get("date")) for h in res.data["history"]]

    def matches(self, player: str, region: Optional[str] = None, *, size: Optional[int] = None,
                mode: Optional[str] = None, start: Optional[int] = None, force: bool = False) -> List[MatchInfo]:
        """Last matches, newest first."""
        res = self.get_matches(_parse_region(region or self.region), **parse_player(player), size=size, mode=mode,
                               start=start, force=force)
        return [_match_info(m) for m in res.data["matches"]]

    def stats(self, player: str, region: Optional[str] = None, *, mode: Optional[str] = None,
              map: Optional[str] = None, agent: Optional[str] = None, season: Optional[str] = None) -> StatsInfo:
        """Totals, best agents and maps from the matches ugiAPI has stored."""
        res = self.get_stats(_parse_region(region or self.region), **parse_player(player), mode=mode, map=map,
                             agent=agent, season=season)
        d = res.data
        return StatsInfo(
            name=d.get("name"), tag=d.get("tag"), region=res.meta.region or d["region"], **_totals(d["summary"]),
            agents=[TotalsInfo(name=a["agent"]["name"], **_totals(a)) for a in d["agents"]],
            maps=[TotalsInfo(name=m["map"]["name"], **_totals(m)) for m in d["maps"]], raw=d, meta=res.meta)

    def account(self, player: str, region: Optional[str] = None) -> AccountInfo:
        """account = ugi.account("Name#Tag"); account.level"""
        region = _parse_region(region or self.region)
        res = self.get_account(**parse_player(player), region=region)
        d = res.data
        return AccountInfo(
            name=d.get("name"), tag=d.get("tag"), puuid=d["puuid"], region=res.meta.region or region,
            level=d.get("account_level"), card=(d.get("card_details") or {}).get("small"),
            title=(d.get("title_details") or {}).get("text"), raw=d, meta=res.meta)

    # ------------------------------------------------------------ player shortcut
    def player(self, region: str, player: str) -> "Player":
        """Everything about one player: api.player("eu", "Name#Tag").rank(). Also takes a PUUID."""
        return Player(self, region, **parse_player(player))

    @staticmethod
    def _player(route: str, region: str, name: Optional[str], tag: Optional[str], puuid: Optional[str]) -> str:
        if puuid:
            return f"/v1/by-puuid/{route}/{_q(region)}/{_q(puuid)}"
        if not name or not tag:
            raise TypeError(f"{route}: pass either puuid=... or name=... and tag=...")
        return f"/v1/{route}/{_q(region)}/{_q(name)}/{_q(tag)}"

    # ------------------------------------------------------------ account
    def get_account(self, name: Optional[str] = None, tag: Optional[str] = None, *, puuid: Optional[str] = None,
                    region: Optional[str] = None, enrich: bool = True, etag: Optional[str] = None) -> Result:
        """Account by Riot ID (name, tag) or puuid."""
        if puuid:
            path = f"/v1/by-puuid/account/{_q(puuid)}"
        elif name and tag:
            path = f"/v1/account/{_q(name)}/{_q(tag)}"
        else:
            raise TypeError("get_account: pass name and tag, or puuid")
        return self.request(path, {"region": region, "enrich": None if enrich else "false"}, etag)

    # ------------------------------------------------------------ rank
    def get_rank(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                 puuid: Optional[str] = None, force: bool = False, etag: Optional[str] = None) -> Result:
        """Current rank, all-time peak and per-act summary."""
        return self.request(self._player("rank", region, name, tag, puuid), {"force": "true" if force else None}, etag)

    def get_rank_history(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                         puuid: Optional[str] = None, size: Optional[int] = None, force: bool = False,
                         etag: Optional[str] = None) -> Result:
        """Recent competitive RR changes (size 1-20)."""
        return self.request(self._player("rank-history", region, name, tag, puuid),
                            {"size": size, "force": "true" if force else None}, etag)

    # ------------------------------------------------------------ matches
    def get_matches(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                    puuid: Optional[str] = None, size: Optional[int] = None, mode: Optional[str] = None,
                    start: Optional[int] = None, force: bool = False, etag: Optional[str] = None) -> Result:
        """Recent matches. `mode` is applied before `size`; page back with start=pagination['next_start']."""
        return self.request(self._player("matches", region, name, tag, puuid),
                            {"size": size, "mode": mode, "start": start, "force": "true" if force else None}, etag)

    def iter_match_pages(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                         puuid: Optional[str] = None, size: Optional[int] = None, mode: Optional[str] = None,
                         start: int = 0, max_pages: int = 5) -> Iterator[Result]:
        """Yields match pages following pagination.next_start. Each page costs Riot queries."""
        for _ in range(max_pages):
            page = self.get_matches(region, name, tag, puuid=puuid, size=size, mode=mode, start=start)
            yield page
            nxt = (page.data or {}).get("pagination", {}).get("next_start")
            if nxt is None:
                return
            start = nxt

    def get_stored_matches(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                           puuid: Optional[str] = None, mode: Optional[str] = None, map: Optional[str] = None,
                           agent: Optional[str] = None, season: Optional[str] = None, size: Optional[int] = None,
                           page: Optional[int] = None, etag: Optional[str] = None) -> Result:
        """Matches kept in the ugiAPI match store, with a summary. No Riot query cost."""
        return self.request(self._player("stored-matches", region, name, tag, puuid),
                            {"mode": mode, "map": map, "agent": agent, "season": season, "size": size, "page": page}, etag)

    def get_stored_rank_history(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                                puuid: Optional[str] = None, season: Optional[str] = None, size: Optional[int] = None,
                                page: Optional[int] = None, etag: Optional[str] = None) -> Result:
        """RR changes kept by ugiAPI, newest first, with a summary. No Riot query cost."""
        return self.request(self._player("stored-rank-history", region, name, tag, puuid),
                            {"season": season, "size": size, "page": page}, etag)

    def get_stats(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                  puuid: Optional[str] = None, mode: Optional[str] = None, map: Optional[str] = None,
                  agent: Optional[str] = None, season: Optional[str] = None, etag: Optional[str] = None) -> Result:
        """Totals per agent and per map from stored matches (not lifetime totals). No Riot query cost."""
        return self.request(self._player("stats", region, name, tag, puuid),
                            {"mode": mode, "map": map, "agent": agent, "season": season}, etag)

    def get_match(self, match_id: str, region: Optional[str] = None, etag: Optional[str] = None) -> Result:
        """Full match details. `region` is an optional hint."""
        return self.request(f"/v1/match/{_q(match_id)}", {"region": region}, etag)

    # ------------------------------------------------------------ other
    def get_leaderboard(self, region: str, *, act_id: Optional[str] = None, size: Optional[int] = None,
                        start: Optional[int] = None, search: Optional[str] = None, etag: Optional[str] = None) -> Result:
        return self.request(f"/v1/leaderboard/{_q(region)}", {"actId": act_id, "size": size, "start": start, "search": search}, etag)

    def get_content(self, locale: Optional[str] = None, etag: Optional[str] = None) -> Result:
        return self.request("/v1/content", {"locale": locale}, etag)

    def get_status(self, region: str, etag: Optional[str] = None) -> Result:
        """Service status. No API key needed."""
        return self.request(f"/v1/status/{_q(region)}", None, etag)

    def get_version(self, etag: Optional[str] = None) -> Result:
        """Current game version."""
        return self.request("/v1/version", None, etag)

    def get_crosshair(self, code: str, size: Optional[int] = None, format: Optional[str] = None,
                      etag: Optional[str] = None) -> Result:
        """Crosshair code as an image. `.data` is the PNG or SVG file as bytes."""
        return self.request("/v1/crosshair", {"code": code, "size": size, "format": format}, etag, raw=True)

    # ------------------------------------------------------------ webhook players (depends on your plan)
    def get_webhook(self) -> Result:
        """Your webhook status and player limit."""
        return self.request("/v1/webhook")

    def get_webhook_players(self) -> Result:
        return self.request("/v1/webhook/players")

    def add_webhook_player(self, region: str, name: Optional[str] = None, tag: Optional[str] = None, *,
                           puuid: Optional[str] = None, label: Optional[str] = None) -> Result:
        """Track a player by name and tag, or by puuid."""
        self._player("webhook/players", region, name, tag, puuid)
        body = {"region": region, "puuid": puuid} if puuid else {"region": region, "name": name, "tag": tag}
        if label:
            body["label"] = label
        return self.request("/v1/webhook/players", method="POST", json=body)

    def remove_webhook_player(self, player_id: int) -> Result:
        """Stop tracking. The id comes from get_webhook_players()."""
        return self.request(f"/v1/webhook/players/{_q(player_id)}", method="DELETE")


class Player:
    """One player. Create it with api.player(region, "Name#Tag")."""

    def __init__(self, api: UgiApi, region: str, name: Optional[str] = None, tag: Optional[str] = None,
                 puuid: Optional[str] = None):
        self.api = api
        self.region = region
        self.name = name
        self.tag = tag
        self.puuid = puuid

    def _who(self) -> Dict[str, Any]:
        return {"puuid": self.puuid} if self.puuid else {"name": self.name, "tag": self.tag}

    def resolve(self) -> "Player":
        """Looks the PUUID up once; later calls use it, so they keep working after a name change."""
        data = self.account(enrich=False).data
        self.puuid = data["puuid"]
        self.name = data.get("name") or self.name
        self.tag = data.get("tag") or self.tag
        return self

    def account(self, **options: Any) -> Result:
        return self.api.get_account(region=self.region, **self._who(), **options)

    def rank(self, **options: Any) -> Result:
        return self.api.get_rank(self.region, **self._who(), **options)

    def rank_history(self, **options: Any) -> Result:
        return self.api.get_rank_history(self.region, **self._who(), **options)

    def matches(self, **options: Any) -> Result:
        return self.api.get_matches(self.region, **self._who(), **options)

    def iter_match_pages(self, **options: Any) -> Iterator[Result]:
        return self.api.iter_match_pages(self.region, **self._who(), **options)

    def stored_matches(self, **options: Any) -> Result:
        return self.api.get_stored_matches(self.region, **self._who(), **options)

    def stored_rank_history(self, **options: Any) -> Result:
        return self.api.get_stored_rank_history(self.region, **self._who(), **options)

    def stats(self, **options: Any) -> Result:
        return self.api.get_stats(self.region, **self._who(), **options)


# ---------------------------------------------------------------- asyncio
def _in_thread(name: str, source: Any) -> Callable[..., Any]:
    @functools.wraps(getattr(source, name))
    async def call(self: Any, *args: Any, **kwargs: Any) -> Any:
        return await self._run(functools.partial(getattr(self.sync, name), *args, **kwargs))
    return call


async def _pages(run: Callable[..., Any], pages: Iterator[Result]) -> AsyncIterator[Result]:
    while True:
        page = await run(functools.partial(next, pages, None))
        if page is None:
            return
        yield page


class AsyncUgiApi:
    """The same client for asyncio (discord.py, FastAPI, aiohttp...). Takes the same options as UgiApi.

        async with AsyncUgiApi("YOUR_API_KEY") as ugi:
            rank = await ugi.rank("Name#Tag")

    Requests run in a small thread pool, so your event loop never blocks and nothing extra has to be installed.
    """

    def __init__(self, api_key: Optional[str] = None, *args: Any, **options: Any):
        self.sync = UgiApi(api_key, *args, **options)
        self._pool = ThreadPoolExecutor(max_workers=self.sync._pacer.concurrency, thread_name_prefix="ugiapi")

    async def _run(self, call: Callable[[], Any]) -> Any:
        return await asyncio.get_running_loop().run_in_executor(self._pool, call)

    def player(self, region: str, player: str) -> "AsyncPlayer":
        return AsyncPlayer(self, self.sync.player(region, player))

    def iter_match_pages(self, *args: Any, **options: Any) -> AsyncIterator[Result]:
        return _pages(self._run, self.sync.iter_match_pages(*args, **options))

    def clear_cache(self) -> None:
        self.sync.clear_cache()

    def close(self) -> None:
        self._pool.shutdown(wait=False)

    async def __aenter__(self) -> "AsyncUgiApi":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        self.close()


for _name in [n for n in vars(UgiApi) if n.startswith(("get_", "add_", "remove_"))] + [
        "request", "rank", "history", "matches", "stats", "account"]:
    setattr(AsyncUgiApi, _name, _in_thread(_name, UgiApi))


class AsyncPlayer:
    """One player for asyncio. Create it with api.player(region, "Name#Tag")."""

    def __init__(self, api: AsyncUgiApi, player: Player):
        self.api = api
        self.sync = player
        self._run = api._run

    region = property(lambda self: self.sync.region)
    name = property(lambda self: self.sync.name)
    tag = property(lambda self: self.sync.tag)
    puuid = property(lambda self: self.sync.puuid)

    async def resolve(self) -> "AsyncPlayer":
        """Looks the PUUID up once; later calls use it, so they keep working after a name change."""
        await self._run(self.sync.resolve)
        return self

    def iter_match_pages(self, **options: Any) -> AsyncIterator[Result]:
        return _pages(self._run, self.sync.iter_match_pages(**options))


for _name in ("account", "rank", "rank_history", "matches", "stored_matches", "stored_rank_history", "stats"):
    setattr(AsyncPlayer, _name, _in_thread(_name, Player))
del _name


# ---------------------------------------------------------------- Discord
# Iron, Bronze, Silver, Gold, Platinum, Diamond, Ascendant, Immortal, Radiant
_TIER_COLORS = (0x6B6E73, 0xA5744A, 0xB9C2C7, 0xE3B341, 0x3FA6B5, 0xB48CF5, 0x34B27B, 0xC8385A, 0xFFEFA0)
_CARD_TEXT = {
    "en": {"peak": "Peak", "act": "This act", "last": "Last games", "record": "{} wins / {} games"},
    "tr": {"peak": "En yüksek", "act": "Bu act", "last": "Son maçlar", "record": "{} galibiyet / {} maç"},
}


def rank_embed(rank: Union[RankInfo, dict], history: Union[List[HistoryInfo], dict, None] = None, locale: str = "en") -> dict:
    """Turns a rank into a Discord embed: discord.Embed.from_dict(rank_embed(ugi.rank(...), ugi.history(...))).

    Also takes the full data of get_rank() and get_rank_history().
    """
    if isinstance(rank, RankInfo):
        rank = rank.raw
    text = _CARD_TEXT.get(locale, _CARD_TEXT["en"])
    now = rank["current_data"]
    tier = now.get("currenttier") or 0
    title = f"{rank.get('name') or '?'}#{rank.get('tag') or '?'}"
    embed = {
        "title": re.sub(r"([\\*_~`|])", r"\\\1", title),
        "description": f"**{now['currenttierpatched']}**" + (f" · {now.get('ranking_in_tier') or 0} RR" if tier > 2 else ""),
        "color": _TIER_COLORS[min(max(tier // 3 - 1, 0), 8)],
        "fields": [
            {"name": text["peak"], "value": (rank.get("peak") or {}).get("tier_patched") or "-", "inline": True},
            {"name": text["act"], "value": text["record"].format(now.get("wins") or 0, now.get("games") or 0), "inline": True},
        ],
    }
    if isinstance(history, list):
        changes = [h.change for h in history]
    else:
        changes = [h.get("ranked_rating_earned") for h in (history or {}).get("history", [])]
    changes = [f"{v:+d}" if v else "0" for v in changes if v is not None]
    if changes:
        embed["fields"].append({"name": text["last"], "value": "  ".join(changes), "inline": False})
    icon = (now.get("tier_details") or {}).get("icon")
    if icon:
        embed["thumbnail"] = {"url": icon}
    return embed


# ---------------------------------------------------------------- Webhooks
class WebhookReceiver:
    """Receives webhooks: checks the signature, drops repeats and calls your functions.

        hooks = WebhookReceiver(os.environ["UGIAPI_WEBHOOK_SECRET"])

        @hooks.on("match.new")
        def new_match(event):
            print(event["label"], event["data"]["last_match"])

        # in any web framework: status = hooks.handle(raw_body, headers)
    """

    def __init__(self, secret: str, tolerance_seconds: int = 300, remember: int = 1000):
        if not secret:
            raise ValueError("WebhookReceiver needs your webhook secret.")
        self._secret = secret
        self._tolerance = tolerance_seconds
        self._remember = remember
        self._seen: "OrderedDict[str, None]" = OrderedDict()
        self._lock = threading.Lock()
        self._handlers: Dict[str, List[Callable[[dict], Any]]] = {}

    def on(self, event_type: str) -> Callable[[Callable[[dict], Any]], Callable[[dict], Any]]:
        """Decorator. "match.new", "rank.changed", "account.level_changed", "webhook.test" or "*" for all."""
        def add(fn: Callable[[dict], Any]) -> Callable[[dict], Any]:
            self._handlers.setdefault(event_type, []).append(fn)
            return fn
        return add

    def read(self, body: Union[bytes, str], headers: Mapping[str, str]) -> Tuple[int, Optional[dict]]:
        """Checks one delivery without calling functions: (status, event). event is None when it must be ignored."""
        lower = {str(k).lower(): v for k, v in headers.items()}
        if not verify_webhook(self._secret, body, lower.get("x-ugi-signature"), lower.get("x-ugi-timestamp"), self._tolerance):
            return 401, None
        try:
            event = _json.loads(body)
        except ValueError:
            return 400, None
        if not isinstance(event, dict):
            return 400, None
        # The id inside the signed body is used; the header itself is not signed.
        delivery = event.get("delivery_id")
        if delivery:
            with self._lock:
                if delivery in self._seen:
                    return 200, None
                self._seen[delivery] = None
                if len(self._seen) > self._remember:
                    self._seen.popitem(last=False)
        return 200, event

    def handle(self, body: Union[bytes, str], headers: Mapping[str, str], background: bool = True) -> int:
        """Checks a delivery, calls your functions and returns the HTTP status to answer with.

        Functions run in a background thread so the answer is sent in time; background=False waits for them.
        """
        status, event = self.read(body, headers)
        if event is not None:
            if background:
                threading.Thread(target=self.emit, args=(event,), daemon=True).start()
            else:
                self.emit(event)
        return status

    def emit(self, event: dict) -> None:
        """Calls the functions of an event. An error is logged and does not stop the others."""
        for fn in self._handlers.get(event.get("event", ""), []) + self._handlers.get("*", []):
            try:
                fn(event)
            except Exception:
                logging.getLogger("ugiapi").exception("webhook function failed")


def verify_webhook(secret: str, body: Union[bytes, str], signature: Optional[str], timestamp: Union[str, int, None],
                   tolerance_seconds: int = 300, now: Optional[float] = None) -> bool:
    """Verifies an ugiAPI webhook: signature == "sha256=" + HMAC_SHA256(secret, f"{timestamp}.{raw_body}").

    Pass the RAW request body (bytes), not re-encoded JSON.
    """
    if not secret or not signature or timestamp is None:
        return False
    try:
        ts = int(str(timestamp))
    except ValueError:
        return False
    if abs((now if now is not None else time.time()) - ts) > tolerance_seconds:
        return False
    raw = body.encode() if isinstance(body, str) else body
    expected = "sha256=" + hmac.new(secret.encode(), str(timestamp).encode() + b"." + raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip().lower())
