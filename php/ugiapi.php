<?php
/**
 * ugiapi: PHP client for ugiAPI, an unofficial Valorant API (https://api.ugilabs.com).
 * One file, no packages. Needs PHP 8.1+ with the curl extension.
 *
 *     require 'ugiapi.php';
 *     $ugi = new UgiApi\UgiApi('YOUR_API_KEY');
 *     $rank = $ugi->rank('Name#Tag');
 *     echo $rank->tier, ' ', $rank->rr;
 */
declare(strict_types=1);

namespace UgiApi;

const VERSION = '1.5.0';
const REGIONS = ['eu', 'na', 'ap', 'kr', 'br', 'latam'];
const REGION_HELP = 'eu (Europe, Türkiye), na (North America), ap (Asia Pacific), kr (Korea), br (Brazil), latam (Latin America) or auto';
const MODES = ['competitive', 'unrated', 'swiftplay', 'spikerush', 'deathmatch', 'teamdeathmatch',
    'premier', 'escalation', 'replication', 'snowball', 'newmap', 'custom'];

/** Thrown for every failed request. Check $e->errorCode, not the message. */
final class UgiApiException extends \RuntimeException
{
    /** @param array<string, mixed>|null $details */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly ?string $requestId = null,
        public readonly ?array $details = null,
        public readonly ?Meta $meta = null,
        ?\Throwable $previous = null,
    ) {
        parent::__construct($message !== '' ? $message : $errorCode, $status, $previous);
    }

    /** Seconds the server asked us to wait, or null. */
    public function retryAfter(): ?int
    {
        return $this->meta?->retryAfter;
    }
}

/** Limits, cache state and cost of a response. */
final class Meta
{
    public readonly ?string $requestId;
    /** "HIT" or "MISS" */
    public readonly ?string $cache;
    public readonly ?int $age;
    /** Seconds the data still counts as fresh for your plan */
    public readonly ?int $cacheTtl;
    public readonly ?string $etag;
    public readonly bool $notModified;
    public readonly ?int $retryAfter;
    /** Riot queries this request spent (0 = none) */
    public readonly ?int $upstreamCost;
    /** @var array{limit: ?int, remaining: ?int, reset: ?int} */
    public readonly array $rateLimit;
    /** @var array{limit: ?int, remaining: ?int, reset: ?int} */
    public readonly array $daily;
    /** @var array{limit: ?int, remaining: ?int, reset: ?int} */
    public readonly array $upstream;
    /** @var array{limit: ?int, remaining: ?int, reset: ?int} */
    public readonly array $upstreamDaily;
    public readonly ?string $deprecation;
    /** Region the player was found in, on player endpoints */
    public readonly ?string $region;

    /**
     * @param array<string, string> $headers lower-case names
     * @param bool $local true when the answer came from this client's own cache and no request was sent
     */
    public function __construct(public readonly int $status, public readonly array $headers, public readonly bool $local = false)
    {
        $int = static fn(string $name): ?int => isset($headers[$name]) && is_numeric($headers[$name]) ? (int)$headers[$name] : null;
        $window = static fn(string $prefix): array => ['limit' => $int($prefix . 'limit'), 'remaining' => $int($prefix . 'remaining'), 'reset' => $int($prefix . 'reset')];
        $this->requestId = $headers['x-request-id'] ?? null;
        $this->cache = $headers['x-cache'] ?? null;
        $this->age = $int('age');
        $this->cacheTtl = $int('x-cache-ttl');
        $this->etag = $headers['etag'] ?? null;
        $this->notModified = $status === 304;
        $this->retryAfter = $int('retry-after');
        $this->upstreamCost = $int('x-upstream-cost');
        $this->rateLimit = $window('x-ratelimit-');
        $this->daily = $window('x-ratelimit-daily-');
        $this->upstream = $window('x-ratelimit-upstream-');
        $this->upstreamDaily = $window('x-ratelimit-upstream-daily-');
        $this->deprecation = $headers['deprecation'] ?? null;
        $this->region = $headers['x-region'] ?? null;
    }

    /** @return array{0: int, 1: int}|null requests left and seconds to the reset of the minute window */
    public function minute(): ?array
    {
        return preg_match('/"minute"\s*;\s*r=(\d+)\s*;\s*t=(\d+)/', $this->headers['ratelimit'] ?? '', $m) ? [(int)$m[1], (int)$m[2]] : null;
    }
}

final class Result
{
    /** @param mixed $data array for JSON endpoints, string of bytes for images, null on 304 */
    public function __construct(public readonly mixed $data, public readonly Meta $meta)
    {
    }
}

/** Answer of $ugi->rank(). $raw is the full answer. */
final class RankInfo
{
    /** @param array<string, mixed> $raw */
    public function __construct(
        public readonly ?string $name,
        public readonly ?string $tag,
        public readonly string $puuid,
        public readonly string $region,
        /** For example "Ascendant 1" */
        public readonly string $tier,
        public readonly int $tierId,
        public readonly ?int $rr,
        public readonly ?int $wins,
        public readonly ?int $games,
        public readonly ?string $peak,
        public readonly ?string $icon,
        public readonly array $raw,
        public readonly Meta $meta,
    ) {
    }
}

/** One RR change of $ugi->history(). */
final class HistoryInfo
{
    public function __construct(
        public readonly string $matchId,
        public readonly ?string $map,
        /** RR won or lost */
        public readonly ?int $change,
        /** RR after the match */
        public readonly ?int $rr,
        public readonly ?string $tier,
        public readonly ?bool $won,
        public readonly ?string $date,
    ) {
    }
}

/** One match of $ugi->matches(). */
final class MatchInfo
{
    public function __construct(
        public readonly string $id,
        public readonly ?string $map,
        public readonly ?string $mode,
        public readonly ?string $date,
        public readonly ?string $agent,
        public readonly ?int $kills,
        public readonly ?int $deaths,
        public readonly ?int $assists,
        /** null for a draw and for modes without teams */
        public readonly ?bool $won,
        /** "13-9", own team first */
        public readonly ?string $score,
        public readonly ?float $headshotPct,
        public readonly ?float $adr,
    ) {
    }

    /**
     * @internal
     * @param array<string, mixed> $m
     */
    public static function from(array $m): self
    {
        $me = $m['player'] ?? [];
        $teams = $m['teams'] ?? [];
        $own = $teams[$me['team'] ?? ''] ?? null;
        $other = $own !== null ? (array_values(array_diff_key($teams, [$me['team'] => 1]))[0] ?? null) : null;
        $draw = $other !== null && $own['rounds_won'] === $other['rounds_won'];
        return new self(
            $m['match_id'], $m['map_details']['name'] ?? $m['map'] ?? null, $m['game_mode'] ?? null, $m['game_start'] ?? null,
            $me['character_details']['name'] ?? null, $me['stats']['kills'] ?? null, $me['stats']['deaths'] ?? null, $me['stats']['assists'] ?? null,
            $own !== null && !$draw ? $own['won'] : null, $other !== null ? $own['rounds_won'] . '-' . $other['rounds_won'] : null,
            $me['combat']['headshot_pct'] ?? null, $me['combat']['adr'] ?? null,
        );
    }
}

/** Totals of an agent, a map or all matches. */
final class TotalsInfo
{
    public function __construct(
        /** Agent or map, or the player for the overall totals */
        public readonly ?string $name,
        public readonly int $matches,
        public readonly int $wins,
        public readonly int $losses,
        public readonly ?float $winRate,
        public readonly int $kills,
        public readonly int $deaths,
        public readonly int $assists,
        public readonly ?float $kd,
        public readonly ?float $headshotPct,
        public readonly ?float $adr,
    ) {
    }

    /**
     * @internal
     * @param array<string, mixed> $s
     */
    public static function from(?string $name, array $s): self
    {
        return new self($name, $s['matches'], $s['wins'], $s['losses'], $s['win_pct'], $s['kills'], $s['deaths'], $s['assists'], $s['kd'], $s['headshot_pct'], $s['adr']);
    }
}

/** Answer of $ugi->stats(): $stats->total->winRate, $stats->agents[0]->name. */
final class StatsInfo
{
    /**
     * @param list<TotalsInfo> $agents
     * @param list<TotalsInfo> $maps
     * @param array<string, mixed> $raw
     */
    public function __construct(
        public readonly ?string $name,
        public readonly ?string $tag,
        public readonly string $region,
        public readonly TotalsInfo $total,
        public readonly array $agents,
        public readonly array $maps,
        public readonly array $raw,
        public readonly Meta $meta,
    ) {
    }
}

/** Answer of $ugi->account(). */
final class AccountInfo
{
    /** @param array<string, mixed> $raw */
    public function __construct(
        public readonly ?string $name,
        public readonly ?string $tag,
        public readonly string $puuid,
        public readonly string $region,
        public readonly ?int $level,
        /** Image address */
        public readonly ?string $card,
        public readonly ?string $title,
        public readonly array $raw,
        public readonly Meta $meta,
    ) {
    }
}

final class UgiApi
{
    private const RETRYABLE = ['rate_limited', 'upstream_rate_limited', 'upstream_budget_exceeded', 'service_unavailable', 'maintenance'];

    private readonly ?string $apiKey;
    private readonly string $region;
    private readonly string $baseUrl;
    private readonly string $userAgent;
    private readonly ?string $cacheDir;
    /** @var array{0: int, 1: float}|null requests left, reset time */
    private ?array $minute = null;
    private ?\CurlHandle $curl = null;

    /**
     * @param string|null $apiKey       your key from https://api.ugilabs.com/panel/ (default: UGIAPI_KEY environment variable)
     * @param int         $retries      automatic retries on 429/503 using Retry-After
     * @param int         $maxRetryWait never wait longer than this (seconds); keep it low on web pages
     * @param int         $timeout      seconds per request
     * @param string|null $userAgent    put in front of the User-Agent, for example "my-app/1.0"
     * @param string|null $cacheDir     folder for cached answers, shared by all page loads. Keep it outside your web root.
     * @param int         $cacheTtl     seconds to keep an answer when the API does not say how long it stays fresh
     * @param string      $region       region for rank(), matches(), stats()... "auto" finds it for you
     * @param \Closure|null $transport  for tests: fn(string $method, string $url, array $headers, ?string $body): array{int, array<string, string>, string}
     */
    public function __construct(
        #[\SensitiveParameter] ?string $apiKey = null,
        string $baseUrl = 'https://api.ugilabs.com',
        private readonly int $retries = 2,
        private readonly int $maxRetryWait = 10,
        private readonly int $timeout = 15,
        ?string $userAgent = null,
        ?string $cacheDir = null,
        private readonly int $cacheTtl = 30,
        private readonly ?\Closure $transport = null,
        string $region = 'auto',
    ) {
        $this->apiKey = $apiKey ?? (getenv('UGIAPI_KEY') ?: null);
        $this->region = self::region($region);
        $this->baseUrl = rtrim($baseUrl, '/');
        $this->userAgent = ($userAgent !== null ? $userAgent . ' ' : '') . 'ugiapi-php/' . VERSION;
        if ($cacheDir !== null && !is_dir($cacheDir) && !@mkdir($cacheDir, 0700, true) && !is_dir($cacheDir)) {
            throw new \InvalidArgumentException('Cannot create the cache folder: ' . $cacheDir);
        }
        $this->cacheDir = $cacheDir !== null ? rtrim($cacheDir, '/\\') : null;
    }

    /** The key never shows up in var_dump() output. */
    public function __debugInfo(): array
    {
        return ['baseUrl' => $this->baseUrl, 'apiKey' => $this->apiKey === null ? null : '***', 'cacheDir' => $this->cacheDir];
    }

    // ------------------------------------------------------------ simple use
    // Every method takes "Name#Tag" or a PUUID, and an optional region.

    /** $rank = $ugi->rank('Name#Tag'); echo $rank->tier, $rank->rr; */
    public function rank(string $player, ?string $region = null, bool $force = false): RankInfo
    {
        $p = $this->player($region = self::region($region ?? $this->region), $player);
        $res = $p->rank($force);
        [$d, $meta] = [$res->data, $res->meta];
        $now = $d['current_data'];
        return new RankInfo($d['name'] ?? null, $d['tag'] ?? null, $d['puuid'], $meta->region ?? $region, $now['currenttierpatched'], $now['currenttier'],
            $now['ranking_in_tier'] ?? null, $now['wins'] ?? null, $now['games'] ?? null, $d['peak']['tier_patched'] ?? null, $now['tier_details']['icon'] ?? null, $d, $meta);
    }

    /**
     * Last RR changes, newest first.
     * @return list<HistoryInfo>
     */
    public function history(string $player, ?string $region = null, ?int $size = null, bool $force = false): array
    {
        $data = $this->player(self::region($region ?? $this->region), $player)->rankHistory($size, $force)->data;
        return array_map(static fn(array $h): HistoryInfo => new HistoryInfo($h['match_id'], $h['map_details']['name'] ?? $h['map'] ?? null,
            $h['ranked_rating_earned'] ?? null, $h['ranked_rating_after_update'] ?? null, $h['tier'] ?? null, $h['won'] ?? null, $h['date'] ?? null), $data['history']);
    }

    /**
     * Last matches, newest first.
     * @return list<MatchInfo>
     */
    public function matches(string $player, ?string $region = null, ?int $size = null, ?string $mode = null, ?int $start = null, bool $force = false): array
    {
        $data = $this->player(self::region($region ?? $this->region), $player)->matches($size, $mode, $start, $force)->data;
        return array_map(MatchInfo::from(...), $data['matches']);
    }

    /** Totals, best agents and maps from the matches ugiAPI has stored. */
    public function stats(string $player, ?string $region = null, ?string $mode = null, ?string $map = null, ?string $agent = null, ?string $season = null): StatsInfo
    {
        $res = $this->player(self::region($region ?? $this->region), $player)->stats($mode, $map, $agent, $season);
        $d = $res->data;
        return new StatsInfo($d['name'] ?? null, $d['tag'] ?? null, $res->meta->region ?? $d['region'], TotalsInfo::from($d['name'] ?? null, $d['summary']),
            array_map(static fn(array $a): TotalsInfo => TotalsInfo::from($a['agent']['name'], $a), $d['agents']),
            array_map(static fn(array $m): TotalsInfo => TotalsInfo::from($m['map']['name'], $m), $d['maps']), $d, $res->meta);
    }

    /** $account = $ugi->account('Name#Tag'); echo $account->level; */
    public function account(string $player, ?string $region = null): AccountInfo
    {
        $res = $this->player($region = self::region($region ?? $this->region), $player)->account();
        $d = $res->data;
        return new AccountInfo($d['name'] ?? null, $d['tag'] ?? null, $d['puuid'], $res->meta->region ?? $region, $d['account_level'] ?? null,
            $d['card_details']['small'] ?? null, $d['title_details']['text'] ?? null, $d, $res->meta);
    }

    /** "EU" -> "eu". Explains the choices when the region is not known. */
    private static function region(string $value): string
    {
        $region = strtolower(trim($value));
        if ($region !== 'auto' && !in_array($region, REGIONS, true)) {
            throw new \InvalidArgumentException("Unknown region \"$value\". Use " . REGION_HELP . '.');
        }
        return $region;
    }

    // ------------------------------------------------------------ player shortcut

    /** Everything about one player: $api->player('eu', 'Name#Tag')->rank(). Also takes a PUUID. */
    public function player(string $region, string $player): Player
    {
        $player = trim($player);
        if (preg_match('/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i', $player)) {
            return new Player($this, $region, puuid: $player);
        }
        $at = strrpos($player, '#');
        $name = $at === false ? '' : trim(substr($player, 0, $at));
        $tag = $at === false ? '' : trim(substr($player, $at + 1));
        if ($name === '' || $tag === '') {
            throw new \InvalidArgumentException('Pass a player as "Name#Tag" or a PUUID.');
        }
        return new Player($this, $region, $name, $tag);
    }

    // ------------------------------------------------------------ player data

    public function getAccount(?string $name = null, ?string $tag = null, ?string $puuid = null, ?string $region = null, bool $enrich = true, ?string $etag = null): Result
    {
        $path = $puuid !== null ? '/v1/by-puuid/account/' . rawurlencode($puuid) : '/v1/account/' . self::riotId($name, $tag);
        return $this->request($path, ['region' => $region, 'enrich' => $enrich ? null : 'false'], $etag);
    }

    /** Current rank, all-time peak and per-act summary. */
    public function getRank(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, bool $force = false, ?string $etag = null): Result
    {
        return $this->request(self::path('rank', $region, $name, $tag, $puuid), ['force' => $force ? 'true' : null], $etag);
    }

    /** Recent competitive RR changes (size 1-20). */
    public function getRankHistory(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?int $size = null, bool $force = false, ?string $etag = null): Result
    {
        return $this->request(self::path('rank-history', $region, $name, $tag, $puuid), ['size' => $size, 'force' => $force ? 'true' : null], $etag);
    }

    /** RR changes kept by ugiAPI, newest first, with a summary. */
    public function getStoredRankHistory(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?string $season = null, ?int $size = null, ?int $page = null, ?string $etag = null): Result
    {
        return $this->request(self::path('stored-rank-history', $region, $name, $tag, $puuid), ['season' => $season, 'size' => $size, 'page' => $page], $etag);
    }

    /** Totals per agent and per map from stored matches (not lifetime totals). */
    public function getStats(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?string $mode = null, ?string $map = null, ?string $agent = null, ?string $season = null, ?string $etag = null): Result
    {
        return $this->request(self::path('stats', $region, $name, $tag, $puuid), ['mode' => $mode, 'map' => $map, 'agent' => $agent, 'season' => $season], $etag);
    }

    // ------------------------------------------------------------ matches

    /** Recent matches. Page back with start = pagination.next_start. */
    public function getMatches(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?int $size = null, ?string $mode = null, ?int $start = null, bool $force = false, ?string $etag = null): Result
    {
        return $this->request(self::path('matches', $region, $name, $tag, $puuid), ['size' => $size, 'mode' => $mode, 'start' => $start, 'force' => $force ? 'true' : null], $etag);
    }

    /**
     * Follows pagination.next_start. Each page can cost Riot queries.
     * @return \Generator<int, Result>
     */
    public function matchPages(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?int $size = null, ?string $mode = null, int $start = 0, int $maxPages = 5): \Generator
    {
        for ($i = 0; $i < $maxPages; $i++) {
            $page = $this->getMatches($region, $name, $tag, $puuid, $size, $mode, $start);
            yield $page;
            $next = $page->data['pagination']['next_start'] ?? null;
            if ($next === null) {
                return;
            }
            $start = (int)$next;
        }
    }

    /** Matches kept by ugiAPI, with a summary. */
    public function getStoredMatches(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?string $mode = null, ?string $map = null, ?string $agent = null, ?string $season = null, ?int $size = null, ?int $page = null, ?string $etag = null): Result
    {
        return $this->request(self::path('stored-matches', $region, $name, $tag, $puuid),
            ['mode' => $mode, 'map' => $map, 'agent' => $agent, 'season' => $season, 'size' => $size, 'page' => $page], $etag);
    }

    /** Full match details. $region is an optional hint. */
    public function getMatch(string $matchId, ?string $region = null, ?string $etag = null): Result
    {
        return $this->request('/v1/match/' . rawurlencode($matchId), ['region' => $region], $etag);
    }

    // ------------------------------------------------------------ game

    public function getLeaderboard(string $region, ?string $actId = null, ?int $size = null, ?int $start = null, ?string $search = null, ?string $etag = null): Result
    {
        return $this->request('/v1/leaderboard/' . rawurlencode($region), ['actId' => $actId, 'size' => $size, 'start' => $start, 'search' => $search], $etag);
    }

    public function getContent(?string $locale = null, ?string $etag = null): Result
    {
        return $this->request('/v1/content', ['locale' => $locale], $etag);
    }

    /** Crosshair code as an image: ->data is the PNG or SVG file. */
    public function getCrosshair(string $code, ?int $size = null, ?string $format = null, ?string $etag = null): Result
    {
        return $this->request('/v1/crosshair', ['code' => $code, 'size' => $size, 'format' => $format], $etag, raw: true);
    }

    public function getVersion(?string $etag = null): Result
    {
        return $this->request('/v1/version', [], $etag);
    }

    /** Service status. No API key needed. */
    public function getStatus(string $region, ?string $etag = null): Result
    {
        return $this->request('/v1/status/' . rawurlencode($region), [], $etag);
    }

    // ------------------------------------------------------------ webhook players (Premium)

    public function getWebhook(): Result
    {
        return $this->request('/v1/webhook');
    }

    public function getWebhookPlayers(): Result
    {
        return $this->request('/v1/webhook/players');
    }

    public function addWebhookPlayer(string $region, ?string $name = null, ?string $tag = null, ?string $puuid = null, ?string $label = null): Result
    {
        if ($puuid === null) {
            self::riotId($name, $tag);
        }
        $body = ['region' => $region] + ($puuid !== null ? ['puuid' => $puuid] : ['name' => $name, 'tag' => $tag]);
        return $this->request('/v1/webhook/players', method: 'POST', body: $label !== null ? $body + ['label' => $label] : $body);
    }

    public function removeWebhookPlayer(int $id): Result
    {
        return $this->request('/v1/webhook/players/' . $id, method: 'DELETE');
    }

    // ------------------------------------------------------------ core

    /**
     * Low-level request.
     * @param array<string, scalar|null> $query
     * @param array<string, mixed>|null $body sent as JSON
     * @param bool $raw return the response as a string (images)
     */
    public function request(string $path, array $query = [], ?string $etag = null, string $method = 'GET', ?array $body = null, bool $raw = false): Result
    {
        $query = array_filter($query, static fn($v): bool => $v !== null && $v !== '' && $v !== false);
        $url = $this->baseUrl . $path . ($query ? '?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986) : '');
        if ($this->cacheDir === null || $method !== 'GET' || $etag !== null || isset($query['force']) || str_starts_with($path, '/v1/webhook')) {
            return $this->send($method, $url, $etag, $body, $raw);
        }

        $file = $this->cacheDir . '/ugiapi-' . hash('sha256', $url . "\0" . $this->apiKey) . '.json';
        $entry = $this->readCache($file);
        if ($entry !== null && $entry['fresh_until'] > time()) {
            return new Result($this->decodeData($entry), new Meta(200, $entry['headers'], true));
        }
        $result = $this->send($method, $url, $entry['headers']['etag'] ?? null, $body, $raw);
        if ($result->meta->notModified && $entry !== null) {
            $result = new Result($this->decodeData($entry), $result->meta);
        }
        $this->writeCache($file, $result, $raw);
        return $result;
    }

    /** Deletes this client's cached answers. */
    public function clearCache(): void
    {
        foreach ($this->cacheDir !== null ? (glob($this->cacheDir . '/ugiapi-*.json') ?: []) : [] as $file) {
            @unlink($file);
        }
    }

    /** @param array<string, mixed>|null $body */
    private function send(string $method, string $url, ?string $etag, ?array $body, bool $raw): Result
    {
        $headers = ['Accept: ' . ($raw ? '*/*' : 'application/json'), 'User-Agent: ' . $this->userAgent];
        if ($this->apiKey !== null) {
            $headers[] = 'Authorization: Bearer ' . $this->apiKey;
        }
        if ($etag !== null) {
            $headers[] = 'If-None-Match: ' . $etag;
        }
        $json = null;
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
            $json = json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }
        foreach ($headers as $header) {
            if (strpbrk($header, "\r\n") !== false) {
                throw new \InvalidArgumentException('Header values must not contain line breaks.');
            }
        }

        for ($attempt = 0; ; $attempt++) {
            $this->waitForMinute();
            [$status, $responseHeaders, $text] = $this->transport !== null
                ? ($this->transport)($method, $url, $headers, $json)
                : $this->curl($method, $url, $headers, $json);
            $meta = new Meta($status, $responseHeaders);
            if (($minute = $meta->minute()) !== null) {
                $this->minute = [$minute[0], microtime(true) + $minute[1]];
            }
            if ($status === 304) {
                return new Result(null, $meta);
            }
            $ok = $status >= 200 && $status < 300;
            if ($raw && $ok) {
                return new Result($text, $meta);
            }
            $answer = json_decode($text, true);
            $answer = is_array($answer) ? $answer : [];
            if ($ok && array_key_exists('data', $answer)) {
                return new Result($answer['data'], $meta);
            }
            $code = is_string($answer['code'] ?? null) ? $answer['code'] : ($ok ? 'invalid_response' : 'http_error');
            $wait = $meta->retryAfter ?? ($status === 503 ? 5 : null);
            if ($attempt < $this->retries && $wait !== null && $wait <= $this->maxRetryWait && in_array($code, self::RETRYABLE, true)) {
                sleep(max(1, $wait));
                continue;
            }
            throw new UgiApiException($status, $code, is_string($answer['error'] ?? null) ? $answer['error'] : substr($text, 0, 200),
                $answer['request_id'] ?? $meta->requestId, is_array($answer['details'] ?? null) ? $answer['details'] : null, $meta);
        }
    }

    /** Waits for the next minute when the limit is used up, if that is within maxRetryWait. */
    private function waitForMinute(): void
    {
        if ($this->minute === null || $this->minute[0] > 0 || $this->retries < 1) {
            return;
        }
        $left = $this->minute[1] - microtime(true);
        if ($left > 0 && $left <= $this->maxRetryWait) {
            usleep((int)(($left + 0.05) * 1e6));
        }
        $this->minute = null;
    }

    /**
     * @param list<string> $headers
     * @return array{0: int, 1: array<string, string>, 2: string}
     */
    private function curl(string $method, string $url, array $headers, ?string $body): array
    {
        $this->curl ??= curl_init();
        curl_reset($this->curl);
        $received = [];
        $options = [
            CURLOPT_URL => $url, CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_ENCODING => '',
            CURLOPT_TIMEOUT => $this->timeout, CURLOPT_CONNECTTIMEOUT => min(10, $this->timeout),
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
            CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$received): int {
                if (str_starts_with($line, 'HTTP/')) {
                    $received = [];
                } elseif (str_contains($line, ':')) {
                    [$name, $value] = explode(':', $line, 2);
                    $received[strtolower(trim($name))] = trim($value);
                }
                return strlen($line);
            },
        ];
        // PHP on Windows often has no certificate list of its own: use the one from Windows.
        if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA') && !ini_get('curl.cainfo') && !ini_get('openssl.cafile')) {
            $options[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
        }
        if ($body !== null) {
            $options[CURLOPT_POSTFIELDS] = $body;
        }
        curl_setopt_array($this->curl, $options);
        $text = curl_exec($this->curl);
        if ($text === false) {
            throw new UgiApiException(0, 'network_error', curl_error($this->curl));
        }
        return [(int)curl_getinfo($this->curl, CURLINFO_RESPONSE_CODE), $received, (string)$text];
    }

    /** @return array{fresh_until: int, headers: array<string, string>, raw: bool, data: mixed}|null */
    private function readCache(string $file): ?array
    {
        $text = is_file($file) ? @file_get_contents($file) : false;
        $entry = $text === false ? null : json_decode($text, true);
        return is_array($entry) && isset($entry['fresh_until'], $entry['headers'], $entry['raw']) && array_key_exists('data', $entry) ? $entry : null;
    }

    private function decodeData(array $entry): mixed
    {
        return $entry['raw'] ? base64_decode((string)$entry['data']) : $entry['data'];
    }

    private function writeCache(string $file, Result $result, bool $raw): void
    {
        $json = json_encode([
            'fresh_until' => time() + ($result->meta->cacheTtl ?? $this->cacheTtl),
            'headers' => $result->meta->headers,
            'raw' => $raw,
            'data' => $raw ? base64_encode((string)$result->data) : $result->data,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        // A failed write only means the next page load asks the API again.
        $temp = $json === false ? false : @tempnam((string)$this->cacheDir, 'ugi');
        if ($temp !== false && (@file_put_contents($temp, $json) === false || !@rename($temp, $file))) {
            @unlink($temp);
        }
        if (random_int(1, 200) === 1) {
            foreach (glob($this->cacheDir . '/ugiapi-*.json') ?: [] as $old) {
                if ((int)@filemtime($old) < time() - 86400) {
                    @unlink($old);
                }
            }
        }
    }

    private static function riotId(?string $name, ?string $tag): string
    {
        if ($name === null || $name === '' || $tag === null || $tag === '') {
            throw new \InvalidArgumentException('Pass a name and a tag, or a PUUID.');
        }
        return rawurlencode($name) . '/' . rawurlencode($tag);
    }

    private static function path(string $route, string $region, ?string $name, ?string $tag, ?string $puuid): string
    {
        return $puuid !== null
            ? "/v1/by-puuid/$route/" . rawurlencode($region) . '/' . rawurlencode($puuid)
            : "/v1/$route/" . rawurlencode($region) . '/' . self::riotId($name, $tag);
    }
}

/** One player. Create it with $api->player($region, 'Name#Tag'). */
final class Player
{
    public function __construct(
        private readonly UgiApi $api,
        public readonly string $region,
        public ?string $name = null,
        public ?string $tag = null,
        public ?string $puuid = null,
    ) {
    }

    /** Looks the PUUID up once; later calls use it, so they keep working after a name change. */
    public function resolve(): self
    {
        $data = $this->account(enrich: false)->data;
        $this->puuid = $data['puuid'];
        $this->name = $data['name'] ?? $this->name;
        $this->tag = $data['tag'] ?? $this->tag;
        return $this;
    }

    public function account(bool $enrich = true): Result
    {
        return $this->api->getAccount(...$this->who(), region: $this->region, enrich: $enrich);
    }

    public function rank(bool $force = false): Result
    {
        return $this->api->getRank($this->region, ...$this->who(), force: $force);
    }

    public function rankHistory(?int $size = null, bool $force = false): Result
    {
        return $this->api->getRankHistory($this->region, ...$this->who(), size: $size, force: $force);
    }

    public function matches(?int $size = null, ?string $mode = null, ?int $start = null, bool $force = false): Result
    {
        return $this->api->getMatches($this->region, ...$this->who(), size: $size, mode: $mode, start: $start, force: $force);
    }

    /** @return \Generator<int, Result> */
    public function matchPages(?int $size = null, ?string $mode = null, int $start = 0, int $maxPages = 5): \Generator
    {
        return $this->api->matchPages($this->region, ...$this->who(), size: $size, mode: $mode, start: $start, maxPages: $maxPages);
    }

    public function storedMatches(?string $mode = null, ?string $map = null, ?string $agent = null, ?string $season = null, ?int $size = null, ?int $page = null): Result
    {
        return $this->api->getStoredMatches($this->region, ...$this->who(), mode: $mode, map: $map, agent: $agent, season: $season, size: $size, page: $page);
    }

    public function storedRankHistory(?string $season = null, ?int $size = null, ?int $page = null): Result
    {
        return $this->api->getStoredRankHistory($this->region, ...$this->who(), season: $season, size: $size, page: $page);
    }

    public function stats(?string $mode = null, ?string $map = null, ?string $agent = null, ?string $season = null): Result
    {
        return $this->api->getStats($this->region, ...$this->who(), mode: $mode, map: $map, agent: $agent, season: $season);
    }

    /** @return array{0: ?string, 1: ?string, 2: ?string} name, tag, puuid */
    private function who(): array
    {
        return $this->puuid !== null ? [null, null, $this->puuid] : [$this->name, $this->tag, null];
    }
}

/** Ready-made Discord embeds. */
final class DiscordCard
{
    // Iron, Bronze, Silver, Gold, Platinum, Diamond, Ascendant, Immortal, Radiant
    private const COLORS = [0x6B6E73, 0xA5744A, 0xB9C2C7, 0xE3B341, 0x3FA6B5, 0xB48CF5, 0x34B27B, 0xC8385A, 0xFFEFA0];
    private const TEXT = [
        'en' => ['Peak', 'This act', 'Last games', '%d wins / %d games'],
        'tr' => ['En yüksek', 'Bu act', 'Son maçlar', '%d galibiyet / %d maç'],
    ];

    /**
     * Turns a rank into a Discord embed: ['embeds' => [DiscordCard::rankEmbed($ugi->rank(...), $ugi->history(...))]].
     * @param RankInfo|array<string, mixed> $rank also takes the data of getRank()
     * @param list<HistoryInfo>|array<string, mixed>|null $history adds the last RR changes; also takes the data of getRankHistory()
     * @return array<string, mixed>
     */
    public static function rankEmbed(RankInfo|array $rank, ?array $history = null, string $locale = 'en'): array
    {
        [$peak, $act, $last, $record] = self::TEXT[$locale] ?? self::TEXT['en'];
        $rank = $rank instanceof RankInfo ? $rank->raw : $rank;
        $now = $rank['current_data'];
        $tier = (int)($now['currenttier'] ?? 0);
        $embed = [
            'title' => preg_replace('/([\\\\*_~`|])/', '\\\\$1', ($rank['name'] ?? '?') . '#' . ($rank['tag'] ?? '?')),
            'description' => '**' . $now['currenttierpatched'] . '**' . ($tier > 2 ? ' · ' . (int)($now['ranking_in_tier'] ?? 0) . ' RR' : ''),
            'color' => self::COLORS[min(max(intdiv($tier, 3) - 1, 0), 8)],
            'fields' => [
                ['name' => $peak, 'value' => $rank['peak']['tier_patched'] ?? '-', 'inline' => true],
                ['name' => $act, 'value' => sprintf($record, $now['wins'] ?? 0, $now['games'] ?? 0), 'inline' => true],
            ],
        ];
        $changes = array_filter(array_is_list($history ?? []) ? array_column($history ?? [], 'change') : array_column($history['history'] ?? [], 'ranked_rating_earned'), 'is_int');
        if ($changes) {
            $embed['fields'][] = ['name' => $last, 'value' => implode('  ', array_map(static fn(int $v): string => $v > 0 ? "+$v" : (string)$v, $changes)), 'inline' => false];
        }
        if (!empty($now['tier_details']['icon'])) {
            $embed['thumbnail'] = ['url' => $now['tier_details']['icon']];
        }
        return $embed;
    }
}

/** Receiving webhooks. */
final class WebhookReceiver
{
    /** Checks a signature. Pass the raw request body, not re-encoded JSON. */
    public static function verify(#[\SensitiveParameter] string $secret, string $body, ?string $signature, string|int|null $timestamp, int $toleranceSeconds = 300, ?int $now = null): bool
    {
        if ($secret === '' || !$signature || $timestamp === null || !ctype_digit((string)$timestamp)) {
            return false;
        }
        if (abs(($now ?? time()) - (int)$timestamp) > $toleranceSeconds) {
            return false;
        }
        return hash_equals('sha256=' . hash_hmac('sha256', $timestamp . '.' . $body, $secret), strtolower(trim($signature)));
    }

    /**
     * Reads the current request. Returns the event, or null when it is not a genuine delivery (answer 401).
     * Retries keep the same $event['delivery_id']: store it and skip the ones you have seen.
     * @return array<string, mixed>|null
     */
    public static function fromRequest(#[\SensitiveParameter] string $secret): ?array
    {
        $body = (string)file_get_contents('php://input');
        if (!self::verify($secret, $body, $_SERVER['HTTP_X_UGI_SIGNATURE'] ?? null, $_SERVER['HTTP_X_UGI_TIMESTAMP'] ?? null)) {
            return null;
        }
        $event = json_decode($body, true);
        return is_array($event) ? $event : null;
    }
}
