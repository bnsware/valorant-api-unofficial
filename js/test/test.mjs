// Offline tests (no network): node js/test/test.mjs
// Optional live smoke test: UGIAPI_KEY=your_key node js/test/test.mjs --live
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { UgiApi, UgiApiError, WebhookReceiver, parsePlayer, rankEmbed, verifyWebhook, parseRateLimitHeader } from '../src/index.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

function mockFetch(responses, calls = []) {
  return async (url, init) => {
    calls.push({ url: String(url), headers: init.headers, method: init.method, body: init.body });
    const r = responses.shift();
    const status = r.status ?? 200;
    const body = status === 304 || r.body === undefined ? null : JSON.stringify(r.body);
    return new Response(body, { status, headers: r.headers ?? {} });
  };
}

await test('builds Riot ID path, query and auth header', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'KEY', fetch: mockFetch([{ body: { status: 200, data: { ok: 1 } }, headers: { 'X-Cache': 'MISS', 'X-Upstream-Cost': '2', 'X-RateLimit-Remaining': '29' } }], calls) });
  const { data, meta } = await api.getMatches({ region: 'eu', name: 'Some Name', tag: '0001', size: 5, mode: 'competitive', start: 0 });
  assert.deepEqual(data, { ok: 1 });
  assert.equal(calls[0].url, 'https://api.ugilabs.com/v1/matches/eu/Some%20Name/0001?size=5&mode=competitive&start=0');
  assert.equal(calls[0].headers.Authorization, 'Bearer KEY');
  assert.equal(meta.cache, 'MISS');
  assert.equal(meta.upstreamCost, 2);
  assert.equal(meta.rateLimit.remaining, 29);
});

await test('uses by-puuid routes', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([{ body: { status: 200, data: {} } }, { body: { status: 200, data: {} } }], calls) });
  await api.getStoredMatches({ region: 'na', puuid: 'abc', map: 'Ascent', page: 2 });
  await api.getRank({ region: 'eu', puuid: 'abc', force: true });
  assert.equal(calls[0].url, 'https://api.ugilabs.com/v1/by-puuid/stored-matches/na/abc?map=Ascent&page=2');
  assert.equal(calls[1].url, 'https://api.ugilabs.com/v1/by-puuid/rank/eu/abc?force=true');
});

await test('throws UgiApiError with code and request id', async () => {
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([{ status: 404, body: { status: 404, error: 'Player not found', code: 'player_not_found', request_id: 'r1' } }]) });
  await assert.rejects(api.getAccount({ name: 'x', tag: 'y' }), (e) => e instanceof UgiApiError && e.code === 'player_not_found' && e.status === 404 && e.requestId === 'r1');
});

await test('retries 429 with Retry-After, then succeeds', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([
    { status: 429, body: { status: 429, error: 'slow down', code: 'rate_limited', request_id: 'a' }, headers: { 'Retry-After': '1' } },
    { body: { status: 200, data: { ok: true } } },
  ], calls) });
  const { data } = await api.getStatus({ region: 'eu' });
  assert.equal(data.ok, true);
  assert.equal(calls.length, 2);
});

await test('does not retry daily quota errors', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([{ status: 429, body: { status: 429, error: 'quota', code: 'daily_quota_exceeded', request_id: 'b' }, headers: { 'Retry-After': '1' } }], calls) });
  await assert.rejects(api.getStatus({ region: 'eu' }), (e) => e.code === 'daily_quota_exceeded');
  assert.equal(calls.length, 1);
});

await test('304 with etag returns notModified', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([{ status: 304 }], calls) });
  const { data, meta } = await api.getContent({ etag: '"abc"' });
  assert.equal(data, null);
  assert.equal(meta.notModified, true);
  assert.equal(calls[0].headers['If-None-Match'], '"abc"');
});

await test('matchPages follows next_start', async () => {
  const calls = [];
  const page = (next) => ({ body: { status: 200, data: { pagination: { next_start: next }, matches: [] } } });
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([page(5), page(10), page(null)], calls) });
  let n = 0;
  for await (const _ of api.matchPages({ region: 'eu', puuid: 'p', size: 5, maxPages: 10 })) n++;
  assert.equal(n, 3);
  assert.match(calls[2].url, /start=10/);
});

await test('rejects missing player reference', async () => {
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([]) });
  assert.throws(() => api.getRank({ region: 'eu', name: 'only' }), TypeError);
});

await test('stats, stored rank history and version', async () => {
  const calls = [];
  const ok = () => ({ body: { status: 200, data: {} } });
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([ok(), ok(), ok()], calls) });
  await api.getStats({ region: 'eu', name: 'A B', tag: 'T', agent: 'Jett' });
  await api.getStoredRankHistory({ region: 'eu', puuid: 'p', page: 2 });
  await api.getVersion();
  assert.deepEqual(calls.map((c) => c.url), [
    'https://api.ugilabs.com/v1/stats/eu/A%20B/T?agent=Jett',
    'https://api.ugilabs.com/v1/by-puuid/stored-rank-history/eu/p?page=2',
    'https://api.ugilabs.com/v1/version',
  ]);
});

await test('crosshair returns bytes, and JSON errors still throw', async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const calls = [];
  const replies = [new Response(png, { headers: { 'Content-Type': 'image/png' } }), new Response(JSON.stringify({ status: 400, error: 'bad', code: 'invalid_crosshair' }), { status: 400 })];
  const api = new UgiApi({ apiKey: 'K', fetch: async (url) => { calls.push(String(url)); return replies.shift(); } });
  assert.deepEqual((await api.getCrosshair({ code: '0;P;c;5', size: 128 })).data, png);
  assert.equal(calls[0], 'https://api.ugilabs.com/v1/crosshair?code=0%3BP%3Bc%3B5&size=128');
  await assert.rejects(api.getCrosshair({ code: 'x' }), (e) => e.code === 'invalid_crosshair');
});

await test('adds and removes webhook players', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([{ status: 201, body: { status: 201, data: { id: 7 } } }, { body: { status: 200, data: { id: 7, removed: true } } }], calls) });
  assert.equal((await api.addWebhookPlayer({ region: 'eu', name: 'A', tag: 'B', label: 'me' })).data.id, 7);
  await api.removeWebhookPlayer({ id: 7 });
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body), { region: 'eu', name: 'A', tag: 'B', label: 'me' });
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.equal(calls[1].method, 'DELETE');
  assert.equal(calls[1].url, 'https://api.ugilabs.com/v1/webhook/players/7');
});

await test('parses IETF RateLimit headers', async () => {
  const p = parseRateLimitHeader('"minute";r=29;t=41, "riot-day";r=399;t=8000');
  assert.deepEqual(p.minute, { r: 29, t: 41 });
  assert.equal(p['riot-day'].r, 399);
});

await test('verifies webhook signatures', async () => {
  const secret = 'whsec_' + 'ab'.repeat(24);
  const body = '{"event":"webhook.test"}';
  const ts = Math.floor(Date.now() / 1000);
  const sig = 'sha256=' + createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
  assert.equal(await verifyWebhook({ secret, body, signature: sig, timestamp: ts }), true);
  assert.equal(await verifyWebhook({ secret, body: body + ' ', signature: sig, timestamp: ts }), false);
  assert.equal(await verifyWebhook({ secret, body, signature: sig, timestamp: ts - 3600 }), false);
  assert.equal(await verifyWebhook({ secret, body: Buffer.from(body), signature: sig, timestamp: String(ts) }), true);
});

await test('player shortcut accepts Name#Tag and PUUID', async () => {
  const calls = [];
  const puuid = '6f1d2c3b-0000-4000-8000-000000000001';
  const ok = (data = {}) => ({ body: { status: 200, data } });
  const api = new UgiApi({ apiKey: 'K', fetch: mockFetch([ok(), ok({ puuid, name: 'New', tag: 'EUW' }), ok(), ok()], calls) });
  const p = api.player('eu', 'Some Name#0001');
  await p.rank();
  await p.resolve();
  await p.stats({ mode: 'competitive' });
  await api.player('na', puuid).rankHistory({ size: 3 });
  assert.equal(p.name, 'New');
  assert.deepEqual(calls.map((c) => c.url.replace('https://api.ugilabs.com/v1', '')), [
    '/rank/eu/Some%20Name/0001', '/account/Some%20Name/0001?region=eu&enrich=false',
    `/by-puuid/stats/eu/${puuid}?mode=competitive`, `/by-puuid/rank-history/na/${puuid}?size=3`,
  ]);
  for (const bad of ['NoTag', '#x', 'x#', '', null, {}]) assert.throws(() => parsePlayer(bad), TypeError);
});

await test('sends a few requests at a time and waits when the minute is used up', async () => {
  let active = 0, peak = 0, sent = 0, used = 0, refused = 0;
  let resetAt = Date.now() + 1500;
  const LIMIT = 6;
  const api = new UgiApi({ apiKey: 'K', concurrency: 3, fetch: async () => {
    sent++; active++; peak = Math.max(peak, active);
    if (Date.now() >= resetAt) { used = 0; resetAt = Date.now() + 1500; }
    const t = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
    const over = used >= LIMIT;
    if (over) refused++; else used++;
    const headers = { RateLimit: `"minute";r=${LIMIT - used};t=${t}`, ...(over ? { 'Retry-After': String(t) } : {}) };
    await new Promise((r) => setTimeout(r, 10));
    active--;
    return over ? new Response(JSON.stringify({ status: 429, code: 'rate_limited' }), { status: 429, headers }) : new Response('{"status":200,"data":1}', { headers });
  } });
  const all = await Promise.all(Array.from({ length: 10 }, () => api.getVersion()));
  assert.equal(all.length, 10);
  assert.equal(refused, 0);
  assert.equal(sent, 10);
  assert.equal(peak, 3);
});

await test('a waiting request can be aborted', async () => {
  const api = new UgiApi({ apiKey: 'K', fetch: async () => new Response('{"status":200,"data":1}', { headers: { RateLimit: '"minute";r=0;t=30' } }) });
  await api.getVersion();
  const t = Date.now();
  await assert.rejects(api.getVersion({ signal: AbortSignal.timeout(50) }));
  assert.ok(Date.now() - t < 2000);
});

await test('cache answers from memory, revalidates with ETag and merges equal requests', async () => {
  const calls = [];
  const api = new UgiApi({ apiKey: 'K', cache: true, fetch: mockFetch([
    { body: { status: 200, data: { n: 1 } }, headers: { ETag: '"a"', 'X-Cache-TTL': '0' } },
    { status: 304, headers: { ETag: '"a"', 'X-Cache-TTL': '60' } },
    { body: { status: 200, data: { n: 9 } } },
  ], calls) });
  const [a, b] = await Promise.all([api.getVersion(), api.getVersion()]);
  assert.equal(calls.length, 1);
  a.data.n = 'changed by the caller';
  assert.equal(b.data.n, 1);
  const c = await api.getVersion();
  assert.equal(calls[1].headers['If-None-Match'], '"a"');
  assert.deepEqual(c.data, { n: 1 });
  const d = await api.getVersion();
  assert.equal(calls.length, 2);
  assert.equal(d.meta.local, true);
  api.clearCache();
  assert.equal((await api.getVersion()).data.n, 9);
});

await test('cache never serves force or webhook calls and does not keep errors', async () => {
  const calls = [];
  const ok = { body: { status: 200, data: {} }, headers: { 'X-Cache-TTL': '60' } };
  const api = new UgiApi({ apiKey: 'K', cache: true, fetch: mockFetch([{ status: 404, body: { code: 'player_not_found' } }, ok, ok, ok, ok, ok], calls) });
  const p = { region: 'eu', name: 'a', tag: 'b' };
  await assert.rejects(api.getRank(p));
  await api.getRank(p);
  await api.getRank({ ...p, force: true });
  await api.getRank({ ...p, force: true });
  await api.getWebhookPlayers();
  await api.getWebhookPlayers();
  assert.equal(calls.length, 6);
});

await test('rankEmbed builds a Discord embed', async () => {
  const rank = { name: 'A_b', tag: 'T', peak: { tier_patched: 'Immortal 1' }, current_data: { currenttier: 21, currenttierpatched: 'Ascendant 1', ranking_in_tier: 47, wins: 31, games: 58, tier_details: { icon: 'https://x/i.png' } } };
  const e = rankEmbed(rank, { history: { history: [{ ranked_rating_earned: 20 }, { ranked_rating_earned: -15 }, { ranked_rating_earned: null }] } });
  assert.equal(e.title, 'A\\_b#T');
  assert.equal(e.description, '**Ascendant 1** · 47 RR');
  assert.equal(e.color, 0x34b27b);
  assert.equal(e.fields[2].value, '+20  -15');
  assert.equal(e.thumbnail.url, 'https://x/i.png');
  const u = rankEmbed({ name: null, tag: null, peak: null, current_data: { currenttier: 0, currenttierpatched: 'Unranked' } }, { locale: 'tr' });
  assert.equal(u.description, '**Unranked**');
  assert.equal(u.fields[1].value, '0 galibiyet / 0 maç');
});

await test('WebhookReceiver verifies, drops repeats and calls handlers', async () => {
  const secret = 'whsec_test';
  const got = [];
  const failed = [];
  const hooks = new WebhookReceiver(secret, { maxBytes: 500 })
    .on('match.new', (e) => got.push(e.delivery_id))
    .on('match.new', () => { throw new Error('boom'); })
    .on('*', (e) => got.push(`*${e.event}`))
    .on('error', (e) => failed.push(e.message));
  const make = (id, key = secret) => {
    const body = JSON.stringify({ event: 'match.new', delivery_id: id });
    const ts = String(Math.floor(Date.now() / 1000));
    return { body, headers: { 'x-ugi-timestamp': ts, 'x-ugi-signature': 'sha256=' + createHmac('sha256', key).update(`${ts}.${body}`).digest('hex') } };
  };
  const server = createServer(hooks.node());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const post = (d) => fetch(url, { method: 'POST', ...d }).then((r) => r.status);
  assert.equal(await post(make('1')), 200);
  assert.equal(await post(make('1')), 200);
  assert.equal(await post(make('2', 'wrong')), 401);
  assert.equal(await post({ body: 'x'.repeat(600) }), 413);
  assert.equal((await fetch(url)).status, 405);
  server.closeAllConnections();
  server.close();
  assert.deepEqual(got, ['1', '*match.new']);
  assert.deepEqual(failed, ['boom']);
  const res = await hooks.fetch()(new Request('https://x/', { method: 'POST', ...make('3') }));
  assert.equal(res.status, 200);
  assert.equal(got.length, 4);
});

const RANK = { name: 'A_b', tag: 'T', puuid: 'p', peak: { tier_patched: 'Immortal 1' }, current_data: {
  currenttier: 21, currenttierpatched: 'Ascendant 1', ranking_in_tier: 47, wins: 31, games: 58, tier_details: { icon: 'https://x/i.png' } } };
const TOTALS = { matches: 2, wins: 1, losses: 1, win_pct: 50, kills: 30, deaths: 20, assists: 5, kd: 1.5, headshot_pct: 25, adr: 140 };

await test('simple use: key as a string, auto region, short names', async () => {
  const calls = [];
  const answer = (data, headers) => ({ body: { status: 200, data }, headers });
  const team = (won, rounds_won) => ({ won, rounds_won });
  const me = { team: 'Blue', character_details: { name: 'Jett' }, stats: { kills: 20, deaths: 10, assists: 3 }, combat: { headshot_pct: 30, adr: 150 } };
  const ugi = new UgiApi('KEY');
  assert.equal(ugi.region, 'auto');
  ugi._fetch = mockFetch([
    answer(RANK, { 'X-Region': 'eu' }),
    answer({ history: [{ match_id: 'm', map_details: { name: 'Ascent' }, ranked_rating_earned: 20, ranked_rating_after_update: 47, tier: 'Ascendant 1', won: true, date: 'd' }, { match_id: 'n', ranked_rating_earned: -15 }] }),
    answer({ matches: [
      { match_id: 'm', map: '/x', map_details: { name: 'Ascent' }, game_mode: 'competitive', game_start: 'd', player: me, teams: { Blue: team(true, 13), Red: team(false, 9) } },
      { match_id: 'n', player: me, teams: { Blue: team(false, 14), Red: team(false, 14) } },
      { match_id: 'o', player: null, teams: {} }] }),
    answer({ name: 'A', tag: 'T', region: 'eu', summary: TOTALS, agents: [{ agent: { name: 'Jett' }, ...TOTALS }], maps: [{ map: { name: 'Ascent' }, ...TOTALS }] }),
    answer({ name: 'A', tag: 'T', puuid: 'p', account_level: 99, card_details: { small: 's' }, title_details: null }),
  ], calls);

  const rank = await ugi.rank('A_b#T');
  assert.deepEqual({ ...rank }, { name: 'A_b', tag: 'T', puuid: 'p', region: 'eu', tier: 'Ascendant 1', tierId: 21, rr: 47, wins: 31, games: 58, peak: 'Immortal 1', icon: 'https://x/i.png' });
  assert.equal(rank.raw.current_data.currenttier, 21);
  assert.equal(rank.meta.region, 'eu');
  const history = await ugi.history('A#T', { size: 2 });
  assert.deepEqual(history[0], { matchId: 'm', map: 'Ascent', change: 20, rr: 47, tier: 'Ascendant 1', won: true, date: 'd' });
  const [won, draw, none] = await ugi.matches('A#T', { region: 'EU', size: 3 });
  assert.deepEqual(won, { id: 'm', map: 'Ascent', mode: 'competitive', date: 'd', agent: 'Jett', kills: 20, deaths: 10, assists: 3, won: true, score: '13-9', headshotPct: 30, adr: 150 });
  assert.deepEqual([draw.won, draw.score, none.won, none.kills], [null, '14-14', null, null]);
  const stats = await ugi.stats('A#T', { mode: 'competitive' });
  assert.deepEqual([stats.winRate, stats.agents[0].name, stats.maps[0].kd], [50, 'Jett', 1.5]);
  assert.deepEqual({ ...(await ugi.account('A#T', { region: 'eu' })) }, { name: 'A', tag: 'T', puuid: 'p', region: 'eu', level: 99, card: 's', title: null });
  assert.deepEqual(calls.map((c) => c.url.replace('https://api.ugilabs.com/v1', '')), [
    '/rank/auto/A_b/T', '/rank-history/auto/A/T?size=2', '/matches/eu/A/T?size=3', '/stats/auto/A/T?mode=competitive', '/account/A/T?region=eu']);
  assert.equal(calls[0].headers.Authorization, 'Bearer KEY');
  const embed = rankEmbed(rank, { history });
  assert.equal(embed.description, '**Ascendant 1** · 47 RR');
  assert.equal(embed.fields[2].value, '+20  -15');
});

await test('simple use: a wrong region or player is explained before any request', async () => {
  const ugi = new UgiApi('KEY');
  await assert.rejects(ugi.rank('A#T', { region: 'tr' }), /Unknown region "tr".*eu \(Europe, Türkiye\).*auto/);
  await assert.rejects(ugi.rank('A'), /Name#Tag/);
  assert.throws(() => new UgiApi({ region: 'xx' }), /Unknown region/);
});

if (process.argv.includes('--live')) {
  const apiKey = process.env.UGIAPI_KEY;
  if (!apiKey) throw new Error('Set UGIAPI_KEY to run the live smoke test.');
  const api = new UgiApi({ apiKey });
  await test('live: status (no key needed)', async () => {
    const { meta } = await new UgiApi().getStatus({ region: 'eu' });
    assert.equal(meta.status, 200);
  });
  await test('live: leaderboard -> rank -> history -> matches -> stored', async () => {
    const lb = await api.getLeaderboard({ region: 'eu', size: 1 });
    const puuid = lb.data.players[0].puuid;
    assert.ok(puuid);
    const rank = await api.getRank({ region: 'eu', puuid });
    assert.equal(typeof rank.data.current_data.currenttier, 'number');
    const hist = await api.getRankHistory({ region: 'eu', puuid, size: 1 });
    assert.ok(Array.isArray(hist.data.history));
    const m = await api.getMatches({ region: 'eu', puuid, size: 1, mode: 'competitive' });
    assert.equal(m.data.mode, 'competitive');
    const s = await api.getStoredMatches({ region: 'eu', puuid, size: 1 });
    assert.equal(typeof s.data.summary.matches, 'number');
    assert.ok(Object.keys(s.meta.policy).length > 0);
  });
  await test('live: invalid mode -> UgiApiError(invalid_mode)', async () => {
    await assert.rejects(api.getMatches({ region: 'eu', name: 'a', tag: 'b', mode: 'nope' }), (e) => e.code === 'invalid_mode');
  });
}

console.log(`\n${passed} passed`);
