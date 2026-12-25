// Type definitions for ugiapi 1.5 (ugiAPI v1.3)

export type Region = 'eu' | 'na' | 'ap' | 'kr' | 'br' | 'latam';
/** "auto" finds the player's region. Each region it tries counts as one Riot query. */
export type RegionOrAuto = Region | 'auto';
export type Mode =
  | 'competitive' | 'unrated' | 'swiftplay' | 'spikerush' | 'deathmatch' | 'teamdeathmatch'
  | 'premier' | 'escalation' | 'replication' | 'snowball' | 'newmap' | 'custom';
export type Locale = 'en-US' | 'tr-TR';

export declare const REGIONS: readonly Region[];
export declare const MODES: readonly Mode[];

export interface RateWindow { limit: number | null; remaining: number | null; reset: number | null }
export interface RateLimitItem { q?: number | null; w?: number | null; r?: number | null; t?: number | null }

export interface Meta {
  status: number;
  requestId: string | null;
  /** Region the player was found in, on player endpoints */
  region: string | null;
  /** "HIT" or "MISS" */
  cache: string | null;
  age: number | null;
  /** Seconds the cached data still counts as fresh for your plan */
  cacheTtl: number | null;
  etag: string | null;
  /** true when you sent `etag` and the data did not change (304) */
  notModified: boolean;
  retryAfter: number | null;
  /** Riot queries this request spent from your Riot query budget (0 = cache) */
  upstreamCost: number | null;
  rateLimit: RateWindow;
  daily: RateWindow;
  upstream: RateWindow;
  upstreamDaily: RateWindow;
  /** IETF RateLimit-Policy: "minute", "day", "riot-minute", "riot-day" */
  policy: Record<string, RateLimitItem>;
  /** IETF RateLimit: remaining (r) and seconds to reset (t) per window */
  windows: Record<string, RateLimitItem>;
  deprecation: string | null;
  /** true when the answer came from this client's own memory and no request was sent */
  local: boolean;
}

export interface Result<T> { data: T; meta: Meta }

export type ErrorCode =
  | 'bad_request' | 'missing_parameters' | 'invalid_region' | 'invalid_name' | 'invalid_tag' | 'invalid_puuid'
  | 'invalid_match_id' | 'invalid_act' | 'invalid_locale' | 'invalid_mode' | 'invalid_map' | 'invalid_agent'
  | 'invalid_parameter' | 'invalid_body' | 'invalid_crosshair' | 'act_unknown' | 'force_not_allowed' | 'api_key_missing' | 'api_key_invalid' | 'ip_not_allowed'
  | 'origin_not_allowed' | 'forbidden' | 'tier_locked' | 'limit_reached' | 'already_tracked' | 'player_not_found' | 'region_not_found' | 'not_found' | 'endpoint_not_found' | 'method_not_allowed'
  | 'rate_limited' | 'daily_quota_exceeded' | 'user_daily_quota_exceeded' | 'upstream_budget_exceeded'
  | 'upstream_rate_limited' | 'service_unavailable' | 'maintenance' | (string & {});

export declare class UgiApiError extends Error {
  status: number;
  code: ErrorCode;
  requestId: string | null;
  details: Record<string, unknown> | null;
  meta: Meta | null;
  readonly retryAfter: number | null;
}

export interface RequestOptions { etag?: string; signal?: AbortSignal }
type PlayerRef = { name: string; tag: string; puuid?: never } | { puuid: string; name?: never; tag?: never };

export interface ClientOptions {
  /** Default: the UGIAPI_KEY environment variable */
  apiKey?: string;
  /** Region for rank(), matches(), stats()... (default "auto") */
  region?: RegionOrAuto;
  baseUrl?: string;
  retries?: number;
  maxRetryWait?: number;
  timeout?: number;
  /** Requests sent at the same time (default 5) */
  concurrency?: number;
  /** Pause when the per-minute limit is used up (default: on unless retries is 0) */
  pace?: boolean;
  /** Keep answers in memory (default off) */
  cache?: boolean | { ttl?: number; maxEntries?: number };
  userAgent?: string;
  fetch?: typeof fetch;
}

// ------------------------------------------------------------------ data shapes
export interface TierDetails { name: string | null; icon: string | null }
export interface MapDetails { name: string | null; splash: string | null; icon: string | null }
export interface AgentDetails { name: string | null; portrait: string | null; icon: string | null }
export interface ActInfo { name: string | null; episode: string | null; start: string | null; end: string | null }

export interface Account {
  puuid: string;
  name: string | null;
  tag: string | null;
  account_level: number | null;
  card: string | null;
  title: string | null;
  card_details: { id: string; name: string | null; small: string | null; large: string | null; wide: string | null; icon: string | null } | null;
  title_details: { id: string; name: string | null; text: string | null } | null;
}

export interface Rank {
  name: string | null;
  tag: string | null;
  puuid: string;
  account_level: number | null;
  current_data: {
    currenttier: number;
    currenttierpatched: string;
    tier_details: TierDetails | null;
    ranking_in_tier: number | null;
    wins: number | null;
    games: number | null;
    source_match_id: string | null;
    as_of: string | null;
  };
  /** Highest tier across all acts (no RR). */
  peak: { tier: number; tier_patched: string; season_id: string | null; act: ActInfo | null; source: 'win' | 'final' } | null;
  by_season: Array<{
    season_id: string;
    act: ActInfo | null;
    final_tier: number;
    final_tier_patched: string;
    final_rr: number | null;
    wins: number;
    games: number;
    leaderboard_rank: number | null;
    peak_win_tier: number | null;
    wins_by_tier: Record<string, number>;
  }>;
}

export interface RankHistoryEntry {
  match_id: string;
  tier: string;
  tier_id: number;
  tier_details: TierDetails | null;
  won: boolean | null;
  map: string | null;
  map_details: MapDetails | null;
  game_mode: 'competitive';
  date: string | null;
  season_id: string | null;
  tier_before_id: number | null;
  tier_before: string | null;
  tier_change: 'promoted' | 'demoted' | 'none' | null;
  ranked_rating_before_update: number | null;
  ranked_rating_after_update: number | null;
  ranked_rating_earned: number | null;
  performance_bonus: number | null;
  refunded_rr: number | null;
  was_derank_protected: boolean | null;
  afk_penalty: number;
}
export interface RankHistory { name: string | null; tag: string | null; puuid: string; history: RankHistoryEntry[] }

/** Derived from round data; null for matches cached before v1.2.0. */
export interface Combat {
  shots: { head: number; body: number; leg: number };
  headshot_pct: number | null;
  damage: { made: number; received: number };
  adr: number | null;
  first_kills: number | null;
  first_deaths: number | null;
  economy: { spent_total: number; spent_avg: number; loadout_value_avg: number } | null;
}

export interface MatchSummary {
  match_id: string;
  map: string | null;
  map_details: MapDetails | null;
  game_mode: string | null;
  game_start: string | null;
  game_length_ms: number;
  player: {
    puuid: string;
    team: string | null;
    character: string | null;
    character_details: AgentDetails | null;
    competitive_tier: number;
    tier_details: TierDetails | null;
    stats: { score: number; kills: number; deaths: number; assists: number; rounds_played: number };
    combat: Combat | null;
  } | null;
  /** Keyed by team id ("Blue", "Red") */
  teams: Record<string, { won: boolean; rounds_won: number; rounds_played: number }>;
}

export interface MatchList {
  name: string | null;
  tag: string | null;
  puuid: string;
  mode: string | null;
  total_matches: number;
  pagination: { start: number; size: number; returned: number; total: number | null; next_start: number | null };
  matches: MatchSummary[];
}

export interface MatchDetail {
  match_info: {
    match_id: string;
    map: string | null;
    map_details: MapDetails | null;
    game_mode: string | null;
    is_ranked: boolean;
    season_id: string | null;
    game_start: string | null;
    region: string | null;
    game_length_ms: number;
  };
  players: Array<{
    puuid: string;
    game_name: string | null;
    tag_line: string | null;
    team: string | null;
    character: string | null;
    character_details: AgentDetails | null;
    competitive_tier: number;
    tier_details: TierDetails | null;
    stats: { score: number; kills: number; deaths: number; assists: number; rounds_played: number; playtime_ms: number };
    ability_casts: { grenadeCasts?: number; ability1Casts?: number; ability2Casts?: number; ultimateCasts?: number } | null;
    combat: Combat | null;
  }>;
  teams: Array<{ team_id: string; won: boolean; rounds_won: number; rounds_played: number; num_points: number }>;
  rounds: Array<{
    round_num: number;
    round_result: string | null;
    round_ceremony: string | null;
    winning_team: string | null;
    bomb_planter: string | null;
    bomb_defuser: string | null;
    plant_site: string | null;
    first_kill: { killer: string; victim: string | null } | null;
  }>;
}

export interface StoredMatch {
  match_id: string;
  map: { id: string; name: string | null };
  mode: string;
  season_id: string | null;
  started_at: string;
  game_length_ms: number;
  player: {
    team: string | null;
    agent: { id: string | null; name: string | null };
    competitive_tier: number;
    competitive_tier_patched: string;
    score: number;
    kills: number;
    deaths: number;
    assists: number;
    rounds_played: number;
    shots: { head: number; body: number; leg: number } | null;
    headshot_pct: number | null;
    damage: { made: number; received: number } | null;
    adr: number | null;
  };
  result: { won: boolean | null; rounds_won: number; rounds_lost: number };
}

export interface StoredMatches {
  name: string | null;
  tag: string | null;
  puuid: string;
  region: string;
  filters: { mode: string | null; map: string | null; season: string | null; agent: string | null };
  pagination: { page: number; size: number; returned: number; total: number; pages: number };
  summary: {
    matches: number; wins: number; losses: number; win_pct: number | null;
    kills: number; deaths: number; assists: number; kd: number | null;
    headshot_pct: number | null; adr: number | null; acs: number | null;
    first_match_at: string | null; last_match_at: string | null;
  };
  matches: StoredMatch[];
}

export interface StatTotals {
  matches: number; wins: number; losses: number; win_pct: number | null;
  kills: number; deaths: number; assists: number; kd: number | null;
  headshot_pct: number | null; adr: number | null; acs: number | null;
  first_match_at?: string | null; last_match_at?: string | null;
}

export interface PlayerStats {
  name: string | null;
  tag: string | null;
  puuid: string;
  region: string;
  filters: { mode: string | null; map: string | null; season: string | null; agent: string | null };
  summary: StatTotals;
  agents: Array<StatTotals & { agent: { id: string; name: string | null; icon: string | null } }>;
  maps: Array<StatTotals & { map: { id: string; name: string | null } }>;
}

export interface StoredRankHistory {
  name: string | null;
  tag: string | null;
  puuid: string;
  region: string;
  filters: { season: string | null };
  pagination: { page: number; size: number; returned: number; total: number; pages: number };
  summary: {
    matches: number; net_rr: number;
    /** Matches that gained / lost RR */
    rr_gains: number; rr_losses: number;
    peak_tier_id: number | null; peak_tier: string | null;
    first_at: string | null; last_at: string | null;
  };
  history: Array<{
    match_id: string;
    date: string | null;
    season_id: string | null;
    map: { id: string | null; name: string | null };
    tier_id: number;
    tier: string;
    tier_before_id: number | null;
    tier_before: string | null;
    ranked_rating_before_update: number | null;
    ranked_rating_after_update: number;
    ranked_rating_earned: number;
  }>;
}

export interface GameVersion {
  version: string; branch: string | null; client_version: string | null; engine_version: string | null; build_date: string | null;
}

export interface WebhookStatus {
  configured: boolean;
  host: string | null;
  enabled: boolean;
  disabled_reason: string | null;
  fail_count: number;
  last_success_at: string | null;
  last_failure_at: string | null;
  players: { count: number; limit: number };
  /** Seconds between checks */
  interval: number;
}

export interface TrackedPlayer {
  id: number;
  puuid: string;
  region: string;
  label: string | null;
  name: string | null;
  tag: string | null;
  tier: number | null;
  tier_name: string | null;
  rr: number | null;
  account_level: number | null;
  last_checked_at: string | null;
  last_change_at: string | null;
  last_error: string | null;
  created_at: string | null;
}

export interface Leaderboard {
  act_id: string;
  total_players: number;
  shard: string;
  players: Array<{
    puuid: string | null;
    game_name: string;
    tag_line: string;
    leaderboard_rank: number;
    ranked_rating: number;
    number_of_wins: number;
    competitive_tier: number;
    tier_details: TierDetails | null;
  }>;
}

// ------------------------------------------------------------------ simple use
export interface SimpleOptions { region?: RegionOrAuto; signal?: AbortSignal }

export interface RankInfo {
  name: string | null; tag: string | null; puuid: string; region: string;
  /** For example "Ascendant 1" */
  tier: string;
  tierId: number;
  rr: number | null;
  wins: number | null; games: number | null;
  peak: string | null;
  icon: string | null;
  /** The full answer */
  readonly raw: Rank;
  readonly meta: Meta;
}
export interface HistoryInfo {
  matchId: string; map: string | null;
  /** RR won or lost */
  change: number | null;
  /** RR after the match */
  rr: number | null;
  tier: string; won: boolean | null; date: string | null;
}
export interface MatchInfo {
  id: string; map: string | null; mode: string | null; date: string | null; agent: string | null;
  kills: number | null; deaths: number | null; assists: number | null;
  /** null for a draw and for modes without teams */
  won: boolean | null;
  /** "13-9", own team first */
  score: string | null;
  headshotPct: number | null; adr: number | null;
}
export interface TotalsInfo {
  matches: number; wins: number; losses: number; winRate: number | null;
  kills: number; deaths: number; assists: number; kd: number | null; headshotPct: number | null; adr: number | null;
}
export interface StatsInfo extends TotalsInfo {
  name: string | null; tag: string | null; region: string;
  agents: Array<TotalsInfo & { name: string | null }>;
  maps: Array<TotalsInfo & { name: string | null }>;
  readonly raw: PlayerStats;
  readonly meta: Meta;
}
export interface AccountInfo {
  name: string | null; tag: string | null; puuid: string; region: string; level: number | null;
  /** Image address */
  card: string | null;
  title: string | null;
  readonly raw: Account;
  readonly meta: Meta;
}

// ------------------------------------------------------------------ client
export declare class UgiApi {
  constructor(options?: string | ClientOptions);

  /** `(await ugi.rank('Name#Tag')).tier` */
  rank(player: string | { name: string; tag: string } | { puuid: string }, o?: SimpleOptions & { force?: boolean }): Promise<RankInfo>;
  history(player: string | { name: string; tag: string } | { puuid: string }, o?: SimpleOptions & { size?: number; force?: boolean }): Promise<HistoryInfo[]>;
  matches(player: string | { name: string; tag: string } | { puuid: string }, o?: SimpleOptions & { size?: number; mode?: Mode; start?: number; force?: boolean }): Promise<MatchInfo[]>;
  stats(player: string | { name: string; tag: string } | { puuid: string }, o?: SimpleOptions & { mode?: Mode; map?: string; agent?: string; season?: string }): Promise<StatsInfo>;
  account(player: string | { name: string; tag: string } | { puuid: string }, o?: SimpleOptions): Promise<AccountInfo>;

  request<T = unknown>(path: string, query?: Record<string, unknown>, options?: RequestOptions & { method?: string; body?: unknown; raw?: boolean }): Promise<Result<T>>;

  /** `api.player('eu', 'Name#Tag').rank()`; also takes a PUUID */
  player(region: RegionOrAuto, player: string | { name: string; tag: string } | { puuid: string }): Player;
  clearCache(): void;

  getAccount(p: PlayerRef & { region?: RegionOrAuto; enrich?: boolean } & RequestOptions): Promise<Result<Account>>;
  getRank(p: PlayerRef & { region: RegionOrAuto; force?: boolean } & RequestOptions): Promise<Result<Rank>>;
  getRankHistory(p: PlayerRef & { region: RegionOrAuto; size?: number; force?: boolean } & RequestOptions): Promise<Result<RankHistory>>;
  getMatches(p: PlayerRef & { region: RegionOrAuto; size?: number; mode?: Mode; start?: number; force?: boolean } & RequestOptions): Promise<Result<MatchList>>;
  matchPages(p: PlayerRef & { region: RegionOrAuto; size?: number; mode?: Mode; start?: number; maxPages?: number }): AsyncGenerator<Result<MatchList>, void, unknown>;
  getStoredMatches(p: PlayerRef & { region: RegionOrAuto; mode?: Mode; map?: string; agent?: string; season?: string; size?: number; page?: number } & RequestOptions): Promise<Result<StoredMatches>>;
  getStoredRankHistory(p: PlayerRef & { region: RegionOrAuto; season?: string; size?: number; page?: number } & RequestOptions): Promise<Result<StoredRankHistory>>;
  getStats(p: PlayerRef & { region: RegionOrAuto; mode?: Mode; map?: string; agent?: string; season?: string } & RequestOptions): Promise<Result<PlayerStats>>;
  getMatch(p: { matchId: string; region?: Region } & RequestOptions): Promise<Result<MatchDetail>>;
  getLeaderboard(p: { region: Region; actId?: string; size?: number; start?: number; search?: string } & RequestOptions): Promise<Result<Leaderboard>>;
  getContent(p?: { locale?: Locale } & RequestOptions): Promise<Result<Record<string, unknown>>>;
  getStatus(p: { region: Region } & RequestOptions): Promise<Result<Record<string, unknown>>>;
  getVersion(p?: RequestOptions): Promise<Result<GameVersion>>;
  getCrosshair(p: { code: string; size?: number; format?: 'png' | 'svg' } & RequestOptions): Promise<Result<Uint8Array>>;
  getWebhook(p?: { signal?: AbortSignal }): Promise<Result<WebhookStatus>>;
  getWebhookPlayers(p?: { signal?: AbortSignal }): Promise<Result<{ count: number; limit: number; players: TrackedPlayer[] }>>;
  addWebhookPlayer(p: PlayerRef & { region: RegionOrAuto; label?: string; signal?: AbortSignal }): Promise<Result<TrackedPlayer>>;
  removeWebhookPlayer(p: { id: number; signal?: AbortSignal }): Promise<Result<{ id: number; removed: boolean }>>;
}

export declare class Player {
  readonly region: RegionOrAuto;
  name: string | null;
  tag: string | null;
  puuid: string | null;
  /** Looks the PUUID up once; later calls use it */
  resolve(): Promise<this>;
  account(o?: { enrich?: boolean } & RequestOptions): Promise<Result<Account>>;
  rank(o?: { force?: boolean } & RequestOptions): Promise<Result<Rank>>;
  rankHistory(o?: { size?: number; force?: boolean } & RequestOptions): Promise<Result<RankHistory>>;
  matches(o?: { size?: number; mode?: Mode; start?: number; force?: boolean } & RequestOptions): Promise<Result<MatchList>>;
  matchPages(o?: { size?: number; mode?: Mode; start?: number; maxPages?: number }): AsyncGenerator<Result<MatchList>, void, unknown>;
  storedMatches(o?: { mode?: Mode; map?: string; agent?: string; season?: string; size?: number; page?: number } & RequestOptions): Promise<Result<StoredMatches>>;
  storedRankHistory(o?: { season?: string; size?: number; page?: number } & RequestOptions): Promise<Result<StoredRankHistory>>;
  stats(o?: { mode?: Mode; map?: string; agent?: string; season?: string } & RequestOptions): Promise<Result<PlayerStats>>;
}

export declare function parsePlayer(value: string | { name: string; tag: string } | { puuid: string }): { name: string; tag: string } | { puuid: string };

export interface DiscordEmbed {
  title: string;
  description: string;
  color: number;
  fields: Array<{ name: string; value: string; inline: boolean }>;
  thumbnail?: { url: string };
}
export declare function rankEmbed(rank: Rank | RankInfo, options?: { history?: RankHistory | HistoryInfo[]; locale?: 'en' | 'tr' }): DiscordEmbed;

export type WebhookEventType = 'match.new' | 'rank.changed' | 'account.level_changed' | 'webhook.test';
export interface WebhookEvent {
  event: WebhookEventType;
  delivery_id: string;
  puuid: string | null;
  region: string | null;
  label: string | null;
  changes: Partial<Record<'last_match' | 'account_level' | 'card' | 'title' | 'tier' | 'rr', { from: unknown; to: unknown }>>;
  data: {
    message?: string;
    account?: { puuid: string; name: string | null; tag: string | null; account_level: number | null; card: string | null; title: string | null };
    rank?: { tier: number | null; tier_name: string | null; rr: number | null };
    last_match?: {
      match_id: string; queue: string; started_at: string | null; map_id: string | null; agent_id: string | null;
      won: boolean | null; kills: number | null; deaths: number | null; assists: number | null; score: number | null;
    } | null;
  };
  sent_at: string;
}

export declare class WebhookReceiver {
  constructor(secret: string, options?: { toleranceSeconds?: number; remember?: number; maxBytes?: number });
  on(type: WebhookEventType | '*', handler: (event: WebhookEvent) => unknown): this;
  on(type: 'error', handler: (error: unknown, event: WebhookEvent) => unknown): this;
  read(p: { body: string | Uint8Array | ArrayBuffer; headers: Headers | Record<string, string | string[] | undefined> }): Promise<{ status: number; event: WebhookEvent | null; duplicate: boolean }>;
  emit(event: WebhookEvent): Promise<void>;
  /** Listener for node:http and Express (mount before body parsers) */
  node(): (req: any, res: any) => Promise<void>;
  /** Handler for the Fetch API */
  fetch(): (request: Request) => Promise<Response>;
}

export declare function parseRateLimitHeader(value: string | null): Record<string, RateLimitItem>;

export declare function verifyWebhook(p: {
  secret: string;
  body: string | Uint8Array | ArrayBuffer;
  signature: string;
  timestamp: string | number;
  toleranceSeconds?: number;
  now?: number;
}): Promise<boolean>;

export default UgiApi;
