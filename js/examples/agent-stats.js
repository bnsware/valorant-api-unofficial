// Most played agents and maps, plus the RR trend, from stored data (no Riot query cost by PUUID).
// npm install ugiapi
// UGIAPI_KEY=... node agent-stats.js eu Name#Tag
import { UgiApi } from 'ugiapi';

const [region = 'eu', riotId] = process.argv.slice(2);
if (!riotId?.includes('#')) {
  console.error('Usage: node agent-stats.js <region> <Name#Tag>');
  process.exit(1);
}
const api = new UgiApi({ apiKey: process.env.UGIAPI_KEY });

// resolve() looks the Riot ID up once; every later call uses the PUUID.
const player = await api.player(region, riotId).resolve();

const { data: stats } = await player.stats({ mode: 'competitive' });
if (!stats.summary.matches) {
  console.log('No stored competitive matches yet. Call player.matches() first.');
  process.exit(0);
}
const row = (label, s) => console.log(`  ${label.padEnd(12)} ${String(s.matches).padStart(3)} games  WR ${s.win_pct ?? '-'}%  K/D ${s.kd ?? '-'}  ADR ${s.adr ?? '-'}`);

console.log(`${player.name}#${player.tag}, ${stats.summary.matches} stored competitive games`);
console.log('Agents');
for (const s of stats.agents.slice(0, 5)) row(s.agent.name ?? '?', s);
console.log('Maps');
for (const s of stats.maps.slice(0, 5)) row(s.map.name ?? '?', s);

const { data: rr } = await player.storedRankHistory({ size: 20 });
const trend = rr.history.map((h) => (h.ranked_rating_earned > 0 ? `+${h.ranked_rating_earned}` : h.ranked_rating_earned)).join(' ');
console.log(`Net RR over ${rr.summary.matches} stored games: ${rr.summary.net_rr}  (newest first: ${trend || '-'})`);
