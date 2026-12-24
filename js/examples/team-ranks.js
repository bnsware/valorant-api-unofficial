// Ranks of a whole team, highest first. Shows how the client handles many players at once.
// npm install ugiapi
// UGIAPI_KEY=... node team-ranks.js eu Name#Tag Other#Tag Third#Tag
import { UgiApi, UgiApiError } from 'ugiapi';

const [region = 'eu', ...players] = process.argv.slice(2);
if (!players.length || !players.every((p) => p.includes('#'))) {
  console.error('Usage: node team-ranks.js <region> <Name#Tag> [Name#Tag ...]');
  process.exit(1);
}
const api = new UgiApi({ apiKey: process.env.UGIAPI_KEY });

// Ask for everyone at once: the client sends a few at a time and waits when the minute is used up.
const team = await Promise.all(players.map(async (id) => {
  try {
    const { data } = await api.player(region, id).rank();
    const now = data.current_data;
    return { id, tier: now.currenttier ?? 0, rr: now.ranking_in_tier ?? 0, text: `${now.currenttierpatched} ${now.ranking_in_tier ?? 0} RR` };
  } catch (e) {
    if (!(e instanceof UgiApiError)) throw e;
    return { id, tier: -1, rr: 0, text: e.code === 'player_not_found' ? 'not found' : `error: ${e.code}` };
  }
}));

team.sort((a, b) => b.tier - a.tier || b.rr - a.rr);
for (const p of team) console.log(p.id.padEnd(24), p.text);
