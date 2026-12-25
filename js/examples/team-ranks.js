// Ranks of a whole team, highest first.
// npm install ugiapi
// UGIAPI_KEY=... node team-ranks.js Name#Tag Other#Tag Third#Tag
import { UgiApi, UgiApiError } from 'ugiapi';

const players = process.argv.slice(2);
if (!players.length) {
  console.error('Usage: node team-ranks.js <Name#Tag> [Name#Tag ...]');
  process.exit(1);
}
const ugi = new UgiApi();

// Ask for everyone at once: the client sends a few at a time and waits when the minute is used up.
const team = await Promise.all(players.map(async (player) => {
  try {
    return { player, ...(await ugi.rank(player)) };
  } catch (e) {
    if (!(e instanceof UgiApiError)) throw e;
    return { player, tier: e.code === 'player_not_found' ? 'not found' : `error: ${e.code}`, tierId: -1 };
  }
}));

team.sort((a, b) => b.tierId - a.tierId || (b.rr ?? 0) - (a.rr ?? 0));
for (const p of team) console.log(p.player.padEnd(24), p.tier, p.tierId < 0 ? '' : `${p.rr ?? 0} RR`);
