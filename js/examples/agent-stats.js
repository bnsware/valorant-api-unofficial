// Most played agents and maps, plus the last RR changes.
// npm install ugiapi
// UGIAPI_KEY=... node agent-stats.js Name#Tag [region]
import { UgiApi } from 'ugiapi';

const [player, region] = process.argv.slice(2);
if (!player) {
  console.error('Usage: node agent-stats.js <Name#Tag> [region]');
  process.exit(1);
}
const ugi = new UgiApi({ region });

// These totals come from matches ugiAPI has stored, not from the player's whole history.
const stats = await ugi.stats(player, { mode: 'competitive' });
console.log(`${stats.name}#${stats.tag}, ${stats.matches} stored competitive games`);
if (!stats.matches) console.log('Nothing stored yet. Ask for ugi.matches() first.');

const row = (s) => console.log(`  ${(s.name ?? '?').padEnd(12)} ${String(s.matches).padStart(3)} games  WR ${s.winRate ?? '-'}%  K/D ${s.kd ?? '-'}  ADR ${s.adr ?? '-'}`);
console.log('Agents');
stats.agents.slice(0, 5).forEach(row);
console.log('Maps');
stats.maps.slice(0, 5).forEach(row);

const history = await ugi.history(player, { size: 10 });
console.log('Last RR changes:', history.map((h) => (h.change > 0 ? `+${h.change}` : h.change)).join(' ') || '-');
