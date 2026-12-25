// ugiapi: JavaScript client for ugiAPI, an unofficial Valorant API (https://api.ugilabs.com).
// Zero dependencies. Works in Node.js 18+, Deno, Bun and modern browsers.

const DEFAULT_BASE_URL = 'https://api.ugilabs.com';
const VERSION = '1.5.0';
const RETRYABLE_CODES = new Set(['rate_limited', 'upstream_rate_limited', 'upstream_budget_exceeded', 'service_unavailable', 'maintenance']);

export const REGIONS = Object.freeze(['eu', 'na', 'ap', 'kr', 'br', 'latam']);
const REGION_HELP = 'eu (Europe, Türkiye), na (North America), ap (Asia Pacific), kr (Korea), br (Brazil), latam (Latin America) or auto';
export const MODES = Object.freeze([
  'competitive', 'unrated', 'swiftplay', 'spikerush', 'deathmatch', 'teamdeathmatch',
  'premier', 'escalation', 'replication', 'snowball', 'newmap', 'custom',
]);

/** Error thrown for every non-2xx response. Branch on `code`, not on `message`. */
export class UgiApiError extends Error {
  constructor({ status, code, message, requestId = null, details = null, meta = null }) {
    super(message || code || `HTTP ${status}`);
    this.name = 'UgiApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
    this.meta = meta;
  }
  /** Seconds the server asked us to wait (Retry-After), or null. */
  get retryAfter() {
    return this.meta?.retryAfter ?? null;
  }
}

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

/** Parses an IETF RateLimit / RateLimit-Policy header into { name: { q, w, r, t } }. */
export function parseRateLimitHeader(value) {
  const out = {};
  if (!value) return out;
  for (const item of value.split(',')) {
    const m = item.trim().match(/^"([^"]+)"(.*)$/);
    if (!m) continue;
    const entry = {};
    for (const kv of m[2].split(';')) {
      const [k, v] = kv.split('=');
      if (k && v !== undefined) entry[k.trim()] = num(v.trim());
    }
    out[m[1]] = entry;
  }
  return out;
}

function readMeta(res) {
  const h = (name) => res.headers.get(name);
  const window = (prefix) => ({ limit: num(h(`${prefix}Limit`)), remaining: num(h(`${prefix}Remaining`)), reset: num(h(`${prefix}Reset`)) });
  return {
    status: res.status,
    requestId: h('x-request-id'),
    region: h('x-region'),
    cache: h('x-cache'),
    age: num(h('age')),
    cacheTtl: num(h('x-cache-ttl')),
    etag: h('etag'),
    notModified: res.status === 304,
    retryAfter: num(h('retry-after')),
    upstreamCost: num(h('x-upstream-cost')),
    rateLimit: window('x-ratelimit-'),
    daily: window('x-ratelimit-daily-'),
    upstream: window('x-ratelimit-upstream-'),
    upstreamDaily: window('x-ratelimit-upstream-daily-'),
    policy: parseRateLimitHeader(h('ratelimit-policy')),
    windows: parseRateLimitHeader(h('ratelimit')),
    deprecation: h('deprecation'),
    local: false,
  };
}

function player(params, route) {
  if (params.puuid) return { by: 'puuid', path: `/v1/by-puuid/${route}` };
  if (!params.name || !params.tag) throw new TypeError(`${route}: pass either { puuid } or { name, tag }`);
  return { by: 'riotid', path: `/v1/${route}` };
}

function need(value, name) {
  if (value === undefined || value === null || value === '') throw new TypeError(`Missing parameter: ${name}`);
  return value;
}

const enc = encodeURIComponent;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Name#Tag" -> { name, tag }; a PUUID -> { puuid }. */
export function parsePlayer(value) {
  if (value && typeof value === 'object') {
    if (value.puuid) return { puuid: value.puuid };
    if (value.name && value.tag) return { name: value.name, tag: value.tag };
  } else {
    const text = String(value ?? '').trim();
    if (UUID.test(text)) return { puuid: text };
    const at = text.lastIndexOf('#');
    if (at > 0 && at < text.length - 1) return { name: text.slice(0, at).trim(), tag: text.slice(at + 1).trim() };
  }
  throw new TypeError('Pass a player as "Name#Tag", a PUUID, { name, tag } or { puuid }.');
}

/** "EU" -> "eu". Explains the choices when the region is not known. */
function parseRegion(value) {
  const region = String(value ?? '').trim().toLowerCase();
  if (region === 'auto' || REGIONS.includes(region)) return region;
  throw new TypeError(`Unknown region "${value}". Use ${REGION_HELP}.`);
}

function envKey() {
  try { return globalThis.process?.env?.UGIAPI_KEY; } catch { return undefined; }
}

/** Adds the full answer without filling console.log() and JSON with it. */
function withRaw(info, { data, meta }) {
  return Object.defineProperties(info, { raw: { value: data }, meta: { value: meta } });
}

function totals(s) {
  return {
    matches: s.matches, wins: s.wins, losses: s.losses, winRate: s.win_pct,
    kills: s.kills, deaths: s.deaths, assists: s.assists, kd: s.kd, headshotPct: s.headshot_pct, adr: s.adr,
  };
}

function matchInfo(m) {
  const me = m.player;
  const own = m.teams?.[me?.team];
  const other = own && Object.entries(m.teams).find(([id]) => id !== me.team)?.[1];
  const draw = other && own.rounds_won === other.rounds_won;
  return {
    id: m.match_id,
    map: m.map_details?.name ?? m.map ?? null,
    mode: m.game_mode ?? null,
    date: m.game_start ?? null,
    agent: me?.character_details?.name ?? null,
    kills: me?.stats?.kills ?? null,
    deaths: me?.stats?.deaths ?? null,
    assists: me?.stats?.assists ?? null,
    won: own && !draw ? own.won : null,
    score: other ? `${own.rounds_won}-${other.rounds_won}` : null,
    headshotPct: me?.combat?.headshot_pct ?? null,
    adr: me?.combat?.adr ?? null,
  };
}

/** Resolves with `promise`, or rejects as soon as `signal` aborts. */
function orAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Limits parallel requests and pauses when the per-minute limit is used up. */
class Pacer {
  constructor(concurrency, maxWaitMs) {
    this.concurrency = Math.max(1, concurrency);
    this.maxWaitMs = maxWaitMs;
    this.active = 0;
    this.waiting = [];
    this.window = null; // { remaining, resetAt }
  }

  async acquire(signal) {
    for (;;) {
      if (signal?.aborted) throw signal.reason;
      const left = this.window ? this.window.resetAt - Date.now() : 0;
      if (left <= 0) this.window = null;
      // A reset further away than we may wait: send it and let the API decide.
      const free = !this.window || left > this.maxWaitMs || this.window.remaining - this.active > 0;
      if (this.active < this.concurrency && free) {
        this.active++;
        return;
      }
      await (this.active > 0 ? orAbort(new Promise((r) => this.waiting.push(r)), signal) : sleep(left + 50, signal));
    }
  }

  release() {
    this.active--;
    for (const wake of this.waiting.splice(0)) wake();
  }

  /** Learns the state of the minute window from a response. */
  learn(remaining, seconds) {
    if (remaining === null || remaining === undefined || !(seconds > 0)) return;
    const resetAt = Date.now() + seconds * 1000;
    // Responses can arrive out of order: within one window only the lowest value counts.
    const same = this.window && Math.abs(this.window.resetAt - resetAt) < 3000;
    this.window = { remaining: same ? Math.min(this.window.remaining, remaining) : remaining, resetAt };
  }
}

export class UgiApi {
  /**
   * `new UgiApi('YOUR_API_KEY')`, or an object with options.
   * @param {string|object} [options]
   * @param {string} [options.apiKey]    Your key from https://api.ugilabs.com/panel/ (default: UGIAPI_KEY environment variable)
   * @param {string} [options.region]    Region for rank(), matches(), stats()... (default "auto")
   * @param {string} [options.baseUrl]   Defaults to https://api.ugilabs.com
   * @param {number} [options.retries]   Automatic retries on 429/503 with Retry-After (default 2)
   * @param {number} [options.maxRetryWait] Longest Retry-After (seconds) we are willing to wait (default 60)
   * @param {number} [options.concurrency] Requests sent at the same time (default 5); the rest wait in line
   * @param {boolean} [options.pace]     Pause when the per-minute limit is used up (default: on unless retries is 0)
   * @param {boolean|{ ttl?: number, maxEntries?: number }} [options.cache] Keep answers in memory (default off).
   *   `ttl` (seconds, default 30) is used when the API does not say how long the data stays fresh.
   * @param {number} [options.timeout]   Request timeout in ms (default 15000)
   * @param {string} [options.userAgent] Extra User-Agent (Node only; browsers ignore it)
   * @param {typeof fetch} [options.fetch] Custom fetch implementation
   */
  constructor(options = {}) {
    const { apiKey = envKey(), region = 'auto', baseUrl = DEFAULT_BASE_URL, retries = 2, maxRetryWait = 60, timeout = 15000, concurrency = 5, pace = retries > 0, cache = false, userAgent, fetch: fetchImpl } = typeof options === 'string' ? { apiKey: options } : options;
    this.apiKey = apiKey || null;
    this.region = parseRegion(region);
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.retries = retries;
    this.maxRetryWait = maxRetryWait;
    this.timeout = timeout;
    this.userAgent = userAgent ? `${userAgent} ugiapi-js/${VERSION}` : `ugiapi-js/${VERSION}`;
    this._fetch = fetchImpl || globalThis.fetch?.bind(globalThis);
    this._pacer = new Pacer(concurrency, pace ? maxRetryWait * 1000 : -1);
    this._cache = cache ? { ttl: 30, maxEntries: 500, ...(cache === true ? {} : cache), entries: new Map(), pending: new Map() } : null;
    if (!this._fetch) throw new Error('No fetch implementation found. Use Node.js 18+ or pass { fetch }.');
  }

  /**
   * Low-level request (GET by default). Returns { data, meta }. Throws UgiApiError on errors.
   * @param {string} path  e.g. "/v1/rank/eu/Name/Tag"
   * @param {object} [query]
   * @param {{ etag?: string, signal?: AbortSignal, method?: string, body?: object, raw?: boolean }} [opts]
   *   `body` is sent as JSON; `raw` returns the response as a Uint8Array (images).
   */
  async request(path, query = {}, options = {}) {
    const cache = this._cache;
    const { etag, signal, method = 'GET' } = options;
    if (!cache || method !== 'GET' || etag || query.force || path.startsWith('/v1/webhook')) return this._send(path, query, options);

    const key = `${path}?${JSON.stringify(Object.entries(query).filter(([, v]) => v !== undefined).sort())}`;
    const entry = cache.entries.get(key);
    if (entry && entry.freshUntil > Date.now()) return { data: structuredClone(entry.data), meta: { ...entry.meta, local: true } };

    // The same question asked twice at once is sent once.
    const load = async () => {
      let { data, meta } = await this._send(path, query, { ...options, etag: entry?.etag });
      if (meta.notModified && entry) data = entry.data;
      cache.entries.delete(key);
      cache.entries.set(key, { data, meta, etag: meta.etag ?? entry?.etag, freshUntil: Date.now() + (meta.cacheTtl ?? cache.ttl) * 1000 });
      if (cache.entries.size > cache.maxEntries) cache.entries.delete(cache.entries.keys().next().value);
      return { data, meta };
    };
    let job = signal ? null : cache.pending.get(key);
    if (!job) {
      job = load();
      if (!signal) {
        cache.pending.set(key, job);
        const done = () => cache.pending.delete(key);
        job.then(done, done);
      }
    }
    const { data, meta } = await job;
    return { data: structuredClone(data), meta };
  }

  /** Forgets everything kept in memory. */
  clearCache() {
    this._cache?.entries.clear();
  }

  async _send(path, query = {}, { etag, signal, method = 'GET', body: payload, raw = false } = {}) {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '' && v !== false) url.searchParams.set(k, String(v));
    }
    const headers = { Accept: raw ? '*/*' : 'application/json' };
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    if (etag) headers['If-None-Match'] = etag;
    if (typeof window === 'undefined') headers['User-Agent'] = this.userAgent;

    for (let attempt = 0; ; attempt++) {
      await this._pacer.acquire(signal);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new Error(`Request timed out after ${this.timeout} ms`)), this.timeout);
      const onAbort = () => ctrl.abort(signal.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
      let res, bytes, text;
      try {
        res = await this._fetch(url, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload), signal: ctrl.signal });
        if (raw && res.ok) bytes = new Uint8Array(await res.arrayBuffer());
        else if (res.status !== 304) text = await res.text();
        const minute = readMeta(res).windows.minute;
        this._pacer.learn(minute?.r, minute?.t);
      } finally {
        this._pacer.release();
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
      const meta = readMeta(res);
      if (res.status === 304) return { data: null, meta };
      if (bytes) return { data: bytes, meta };

      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }

      if (res.ok && body && 'data' in body) return { data: body.data, meta };

      const err = new UgiApiError({
        status: res.status,
        code: body?.code || (res.ok ? 'invalid_response' : 'http_error'),
        message: body?.error || text.slice(0, 200) || `HTTP ${res.status}`,
        requestId: body?.request_id || meta.requestId,
        details: body?.details || null,
        meta,
      });
      const wait = meta.retryAfter ?? (res.status === 503 ? 5 : null);
      if (err.code === 'rate_limited') this._pacer.learn(0, wait);
      if (attempt < this.retries && RETRYABLE_CODES.has(err.code) && wait !== null && wait <= this.maxRetryWait) {
        await sleep(Math.max(1, wait) * 1000, signal);
        continue;
      }
      throw err;
    }
  }

  // ---------------------------------------------------------------- Simple use
  // Every method takes "Name#Tag" or a PUUID, and an optional { region }.
  _ask(method, player, { region = this.region, ...options } = {}) {
    return this[method]({ ...options, region: parseRegion(region), ...parsePlayer(player) });
  }

  /** `const rank = await ugi.rank('Name#Tag'); rank.tier; rank.rr` */
  async rank(player, options = {}) {
    const res = await this._ask('getRank', player, options);
    const now = res.data.current_data;
    return withRaw({
      name: res.data.name, tag: res.data.tag, puuid: res.data.puuid,
      region: res.meta.region ?? options.region ?? this.region,
      tier: now.currenttierpatched, tierId: now.currenttier, rr: now.ranking_in_tier,
      wins: now.wins, games: now.games, peak: res.data.peak?.tier_patched ?? null, icon: now.tier_details?.icon ?? null,
    }, res);
  }

  /** Last RR changes, newest first: `[{ change, rr, tier, map, ... }]`. Options: size. */
  async history(player, options) {
    const { data } = await this._ask('getRankHistory', player, options);
    return data.history.map((h) => ({
      matchId: h.match_id, map: h.map_details?.name ?? h.map ?? null, change: h.ranked_rating_earned,
      rr: h.ranked_rating_after_update, tier: h.tier, won: h.won ?? null, date: h.date,
    }));
  }

  /** Last matches, newest first: `[{ map, agent, kills, won, ... }]`. Options: size, mode. */
  async matches(player, options) {
    const { data } = await this._ask('getMatches', player, options);
    return data.matches.map(matchInfo);
  }

  /** Totals, best agents and maps from the matches ugiAPI has stored. Options: mode, map, agent, season. */
  async stats(player, options = {}) {
    const res = await this._ask('getStats', player, options);
    return withRaw({
      name: res.data.name, tag: res.data.tag, region: res.meta.region ?? res.data.region,
      ...totals(res.data.summary),
      agents: res.data.agents.map((a) => ({ name: a.agent.name, ...totals(a) })),
      maps: res.data.maps.map((m) => ({ name: m.map.name, ...totals(m) })),
    }, res);
  }

  /** `const account = await ugi.account('Name#Tag'); account.level` */
  async account(player, options = {}) {
    const res = await this._ask('getAccount', player, options);
    return withRaw({
      name: res.data.name, tag: res.data.tag, puuid: res.data.puuid,
      region: res.meta.region ?? options.region ?? this.region, level: res.data.account_level,
      card: res.data.card_details?.small ?? null, title: res.data.title_details?.text ?? null,
    }, res);
  }

  // ---------------------------------------------------------------- Player shortcut
  /** Everything about one player: `api.player('eu', 'Name#Tag').rank()`. Also takes a PUUID. */
  player(region, player) {
    return new Player(this, need(region, 'region'), parsePlayer(player));
  }

  // ---------------------------------------------------------------- Account
  /** Account by Riot ID ({ name, tag }) or PUUID ({ puuid }). */
  getAccount({ name, tag, puuid, region, enrich, etag, signal } = {}) {
    const p = puuid ? `/v1/by-puuid/account/${enc(puuid)}` : `/v1/account/${enc(need(name, 'name'))}/${enc(need(tag, 'tag'))}`;
    return this.request(p, { region, enrich: enrich === false ? 'false' : undefined }, { etag, signal });
  }

  // ---------------------------------------------------------------- Rank
  /** Current rank, all-time peak and per-act summary. */
  getRank({ region, name, tag, puuid, force, etag, signal } = {}) {
    const { by, path } = player({ name, tag, puuid }, 'rank');
    const tail = by === 'puuid' ? enc(puuid) : `${enc(name)}/${enc(tag)}`;
    return this.request(`${path}/${enc(need(region, 'region'))}/${tail}`, { force: force ? 'true' : undefined }, { etag, signal });
  }

  /** Recent competitive RR changes (size 1-20). */
  getRankHistory({ region, name, tag, puuid, size, force, etag, signal } = {}) {
    const { by, path } = player({ name, tag, puuid }, 'rank-history');
    const tail = by === 'puuid' ? enc(puuid) : `${enc(name)}/${enc(tag)}`;
    return this.request(`${path}/${enc(need(region, 'region'))}/${tail}`, { size, force: force ? 'true' : undefined }, { etag, signal });
  }

  // ---------------------------------------------------------------- Matches
  /** Recent matches. `mode` is applied before `size`; page back with `start` = pagination.next_start. */
  getMatches({ region, name, tag, puuid, size, mode, start, force, etag, signal } = {}) {
    const { by, path } = player({ name, tag, puuid }, 'matches');
    const tail = by === 'puuid' ? enc(puuid) : `${enc(name)}/${enc(tag)}`;
    return this.request(`${path}/${enc(need(region, 'region'))}/${tail}`, { size, mode, start, force: force ? 'true' : undefined }, { etag, signal });
  }

  /**
   * Async iterator over match pages: `for await (const page of api.matchPages({...})) { ... }`.
   * Each page costs Riot queries; stop with `maxPages`.
   */
  async *matchPages({ maxPages = 5, ...params } = {}) {
    let start = params.start ?? 0;
    for (let i = 0; i < maxPages; i++) {
      const res = await this.getMatches({ ...params, start });
      yield res;
      const next = res.data?.pagination?.next_start;
      if (next === null || next === undefined) return;
      start = next;
    }
  }

  /** Matches kept in the ugiAPI match store, with a summary. No Riot query cost. */
  getStoredMatches({ region, name, tag, puuid, mode, map, agent, season, size, page, etag, signal } = {}) {
    const { by, path } = player({ name, tag, puuid }, 'stored-matches');
    const tail = by === 'puuid' ? enc(puuid) : `${enc(name)}/${enc(tag)}`;
    return this.request(`${path}/${enc(need(region, 'region'))}/${tail}`, { mode, map, agent, season, size, page }, { etag, signal });
  }

  /** RR changes kept by ugiAPI, newest first, with a summary. No Riot query cost. */
  getStoredRankHistory({ region, name, tag, puuid, season, size, page, etag, signal } = {}) {
    const { by, path } = player({ name, tag, puuid }, 'stored-rank-history');
    const tail = by === 'puuid' ? enc(puuid) : `${enc(name)}/${enc(tag)}`;
    return this.request(`${path}/${enc(need(region, 'region'))}/${tail}`, { season, size, page }, { etag, signal });
  }

  /** Totals per agent and per map from stored matches (not lifetime totals). No Riot query cost. */
  getStats({ region, name, tag, puuid, mode, map, agent, season, etag, signal } = {}) {
    const { by, path } = player({ name, tag, puuid }, 'stats');
    const tail = by === 'puuid' ? enc(puuid) : `${enc(name)}/${enc(tag)}`;
    return this.request(`${path}/${enc(need(region, 'region'))}/${tail}`, { mode, map, agent, season }, { etag, signal });
  }

  /** Full match details. `region` is an optional hint (faster when given). */
  getMatch({ matchId, region, etag, signal } = {}) {
    return this.request(`/v1/match/${enc(need(matchId, 'matchId'))}`, { region }, { etag, signal });
  }

  // ---------------------------------------------------------------- Other
  getLeaderboard({ region, actId, size, start, search, etag, signal } = {}) {
    return this.request(`/v1/leaderboard/${enc(need(region, 'region'))}`, { actId, size, start, search }, { etag, signal });
  }

  getContent({ locale, etag, signal } = {}) {
    return this.request('/v1/content', { locale }, { etag, signal });
  }

  /** Current game version. */
  getVersion({ etag, signal } = {}) {
    return this.request('/v1/version', {}, { etag, signal });
  }

  /** Crosshair code as an image. `data` is a Uint8Array (PNG or SVG file). */
  getCrosshair({ code, size, format, etag, signal } = {}) {
    return this.request('/v1/crosshair', { code: need(code, 'code'), size, format }, { etag, signal, raw: true });
  }

  /** Service status. No API key needed. */
  getStatus({ region, etag, signal } = {}) {
    return this.request(`/v1/status/${enc(need(region, 'region'))}`, {}, { etag, signal });
  }

  // ---------------------------------------------------------------- Webhook players (depends on your plan)
  /** Your webhook status and player limit. */
  getWebhook({ signal } = {}) {
    return this.request('/v1/webhook', {}, { signal });
  }

  getWebhookPlayers({ signal } = {}) {
    return this.request('/v1/webhook/players', {}, { signal });
  }

  /** Track a player: { region, puuid } or { region, name, tag }, optional label. */
  addWebhookPlayer({ region, name, tag, puuid, label, signal } = {}) {
    player({ name, tag, puuid }, 'webhook/players');
    const body = puuid ? { region: need(region, 'region'), puuid } : { region: need(region, 'region'), name, tag };
    if (label) body.label = label;
    return this.request('/v1/webhook/players', {}, { signal, method: 'POST', body });
  }

  /** Stop tracking. `id` comes from getWebhookPlayers(). */
  removeWebhookPlayer({ id, signal } = {}) {
    return this.request(`/v1/webhook/players/${enc(need(id, 'id'))}`, {}, { signal, method: 'DELETE' });
  }
}

/** One player. Create it with `api.player(region, 'Name#Tag')`. */
export class Player {
  constructor(api, region, ref) {
    this.api = api;
    this.region = region;
    this.name = ref.name ?? null;
    this.tag = ref.tag ?? null;
    this.puuid = ref.puuid ?? null;
  }

  _params(options) {
    const who = this.puuid ? { puuid: this.puuid, name: undefined, tag: undefined } : { name: this.name, tag: this.tag };
    return { ...options, region: this.region, ...who };
  }

  /** Looks the PUUID up once; later calls use it, so they keep working after a name change. */
  async resolve() {
    const { data } = await this.account({ enrich: false });
    this.puuid = data.puuid;
    this.name = data.name ?? this.name;
    this.tag = data.tag ?? this.tag;
    return this;
  }

  account(options) { return this.api.getAccount(this._params(options)); }
  rank(options) { return this.api.getRank(this._params(options)); }
  rankHistory(options) { return this.api.getRankHistory(this._params(options)); }
  matches(options) { return this.api.getMatches(this._params(options)); }
  matchPages(options) { return this.api.matchPages(this._params(options)); }
  storedMatches(options) { return this.api.getStoredMatches(this._params(options)); }
  storedRankHistory(options) { return this.api.getStoredRankHistory(this._params(options)); }
  stats(options) { return this.api.getStats(this._params(options)); }
}

// ---------------------------------------------------------------- Discord
// Iron, Bronze, Silver, Gold, Platinum, Diamond, Ascendant, Immortal, Radiant
const TIER_COLORS = [0x6b6e73, 0xa5744a, 0xb9c2c7, 0xe3b341, 0x3fa6b5, 0xb48cf5, 0x34b27b, 0xc8385a, 0xffefa0];
const CARD_TEXT = {
  en: { peak: 'Peak', act: 'This act', last: 'Last games', record: (w, g) => `${w} wins / ${g} games` },
  tr: { peak: 'En yüksek', act: 'Bu act', last: 'Son maçlar', record: (w, g) => `${w} galibiyet / ${g} maç` },
};

/**
 * Turns rank data into a Discord embed: `interaction.reply({ embeds: [rankEmbed(rank, { history })] })`.
 * @param {object} rank      ugi.rank(), or `data` of getRank()
 * @param {object} [options]
 * @param {object} [options.history] ugi.history(), or `data` of getRankHistory(): adds the last RR changes
 * @param {'en'|'tr'} [options.locale]
 */
export function rankEmbed(rank, { history, locale = 'en' } = {}) {
  const text = CARD_TEXT[locale] ?? CARD_TEXT.en;
  rank = rank.raw ?? rank;
  const now = rank.current_data;
  const embed = {
    title: `${rank.name ?? '?'}#${rank.tag ?? '?'}`.replace(/[\\*_~`|]/g, '\\$&'),
    description: `**${now.currenttierpatched}**` + (now.currenttier > 2 ? ` · ${now.ranking_in_tier ?? 0} RR` : ''),
    color: TIER_COLORS[Math.floor(now.currenttier / 3) - 1] ?? TIER_COLORS[0],
    fields: [
      { name: text.peak, value: rank.peak?.tier_patched ?? '-', inline: true },
      { name: text.act, value: text.record(now.wins ?? 0, now.games ?? 0), inline: true },
    ],
  };
  const changes = (Array.isArray(history) ? history.map((h) => h.change) : (history?.history ?? []).map((h) => h.ranked_rating_earned)).filter((v) => typeof v === 'number');
  if (changes.length) embed.fields.push({ name: text.last, value: changes.map((v) => (v > 0 ? `+${v}` : `${v}`)).join('  '), inline: false });
  if (now.tier_details?.icon) embed.thumbnail = { url: now.tier_details.icon };
  return embed;
}

// ---------------------------------------------------------------- Webhooks
function toBytes(body) {
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('body must be the raw request body (string, Buffer, Uint8Array or ArrayBuffer)');
}

function timingSafeEqualHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifies an ugiAPI webhook delivery.
 * signature = "sha256=" + HMAC_SHA256(secret, timestamp + "." + raw_body)
 * @param {{ secret: string, body: string|Uint8Array|ArrayBuffer, signature: string, timestamp: string|number, toleranceSeconds?: number, now?: number }} p
 * @returns {Promise<boolean>}
 */
export async function verifyWebhook({ secret, body, signature, timestamp, toleranceSeconds = 300, now = Date.now() / 1000 }) {
  if (!secret || !signature || !timestamp) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > toleranceSeconds) return false;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto is not available (use Node.js 18+).');
  const key = await subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const raw = toBytes(body);
  const msg = new Uint8Array(String(timestamp).length + 1 + raw.length);
  msg.set(new TextEncoder().encode(`${timestamp}.`), 0);
  msg.set(raw, String(timestamp).length + 1);
  const mac = new Uint8Array(await subtle.sign('HMAC', key, msg));
  const expected = 'sha256=' + Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  return timingSafeEqualHex(expected, String(signature).trim().toLowerCase());
}

/**
 * Receives webhooks: checks the signature, drops repeats and calls your functions.
 *
 *   const hooks = new WebhookReceiver(process.env.UGIAPI_WEBHOOK_SECRET);
 *   hooks.on('match.new', (event) => console.log(event.label, event.data.last_match));
 *   http.createServer(hooks.node()).listen(3000);
 */
export class WebhookReceiver {
  constructor(secret, { toleranceSeconds = 300, remember = 1000, maxBytes = 1_000_000 } = {}) {
    if (!secret) throw new TypeError('WebhookReceiver needs your webhook secret.');
    this._secret = secret;
    this._tolerance = toleranceSeconds;
    this._remember = remember;
    this._maxBytes = maxBytes;
    this._seen = new Set();
    this._handlers = new Map();
  }

  /** `type`: "match.new", "rank.changed", "account.level_changed", "webhook.test", "*" (all) or "error". */
  on(type, handler) {
    this._handlers.set(type, [...(this._handlers.get(type) ?? []), handler]);
    return this;
  }

  /** Checks one delivery without calling handlers. `event` is null when it must be ignored. */
  async read({ body, headers }) {
    const get = (name) => (typeof headers.get === 'function' ? headers.get(name) : headers[name]);
    const valid = await verifyWebhook({
      secret: this._secret, body, signature: get('x-ugi-signature'), timestamp: get('x-ugi-timestamp'), toleranceSeconds: this._tolerance,
    });
    if (!valid) return { status: 401, event: null, duplicate: false };
    let event;
    try { event = JSON.parse(new TextDecoder().decode(toBytes(body))); } catch { return { status: 400, event: null, duplicate: false }; }
    // The id inside the signed body is used; the header itself is not signed.
    const id = event?.delivery_id;
    if (id && this._seen.has(id)) return { status: 200, event: null, duplicate: true };
    if (id) {
      this._seen.add(id);
      if (this._seen.size > this._remember) this._seen.delete(this._seen.values().next().value);
    }
    return { status: 200, event, duplicate: false };
  }

  /** Calls the handlers of an event. A failing handler goes to "error" and does not stop the others. */
  async emit(event) {
    for (const handler of [...(this._handlers.get(event.event) ?? []), ...(this._handlers.get('*') ?? [])]) {
      try {
        await handler(event);
      } catch (error) {
        const listeners = this._handlers.get('error') ?? [];
        if (!listeners.length) console.error('ugiapi webhook handler failed:', error);
        for (const listener of listeners) {
          try { await listener(error, event); } catch (e) { console.error('ugiapi webhook error handler failed:', e); }
        }
      }
    }
  }

  /** Request listener for node:http and Express. Mount it before body parsers such as express.json(). */
  node() {
    return async (req, res) => {
      const answer = (status) => { res.statusCode = status; res.end(); };
      if (req.method !== 'POST') return answer(405);
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > this._maxBytes) return answer(413);
          chunks.push(chunk);
        }
        const body = new Uint8Array(size);
        let at = 0;
        for (const chunk of chunks) { body.set(chunk, at); at += chunk.length; }
        const { status, event } = await this.read({ body, headers: req.headers });
        answer(status); // answer first: the API waits 5 seconds at most
        if (event) await this.emit(event);
      } catch (error) {
        console.error('ugiapi webhook failed:', error);
        if (!res.writableEnded) answer(400);
      }
    };
  }

  /** Handler for the Fetch API (Deno, Bun, Hono, Next.js): Request in, Response out. Waits for your functions. */
  fetch() {
    return async (request) => {
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      const body = new Uint8Array(await request.arrayBuffer());
      if (body.length > this._maxBytes) return new Response(null, { status: 413 });
      const { status, event } = await this.read({ body, headers: request.headers });
      if (event) await this.emit(event);
      return new Response(null, { status });
    };
  }
}

export default UgiApi;
