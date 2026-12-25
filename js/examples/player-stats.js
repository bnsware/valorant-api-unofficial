// Player overview in the terminal: rank, recent competitive games and stats.
// npm install ugiapi
// UGIAPI_KEY=... node player-stats.js Name#Tag [region]
import { UgiApi } from 'ugiapi';

const [player, region] = process.argv.slice(2);
if (!player) {
  console.error('Usage: node player-stats.js <Name#Tag> [region]');
  process.exit(1);
}
const ugi = new UgiApi({ region });

const rank = await ugi.rank(player);
console.log(`${rank.name}#${rank.tag}  ${rank.tier} ${rank.rr ?? 0} RR  (peak ${rank.peak ?? '-'})`);

for (const m of await ugi.matches(player, { size: 5, mode: 'competitive' })) {
  const result = m.won === null ? 'D' : m.won ? 'W' : 'L';
  console.log(`  ${result}  ${(m.score ?? '-').padEnd(6)} ${(m.map ?? '?').padEnd(8)} ${(m.agent ?? '?').padEnd(9)} ${m.kills}/${m.deaths}/${m.assists}  HS ${m.headshotPct ?? '-'}%  ADR ${m.adr ?? '-'}`);
}

const stats = await ugi.stats(player, { mode: 'competitive' });
console.log(`Stored competitive games: ${stats.matches}  WR ${stats.winRate ?? '-'}%  K/D ${stats.kd ?? '-'}  HS ${stats.headshotPct ?? '-'}%  ADR ${stats.adr ?? '-'}`);
