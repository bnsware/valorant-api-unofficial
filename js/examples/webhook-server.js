// Minimal webhook receiver (Node.js, no framework).
// npm install ugiapi
// UGIAPI_WEBHOOK_SECRET=whsec_... node webhook-server.js   then set https://your-host/ugi as the URL in the panel.
import { createServer } from 'node:http';
import { WebhookReceiver } from 'ugiapi';

// Checks the signature, answers in time and skips repeated deliveries.
// Repeats are remembered in memory; with several servers, also check event.delivery_id in your database.
const hooks = new WebhookReceiver(process.env.UGIAPI_WEBHOOK_SECRET);

hooks.on('match.new', (event) => {
  const m = event.data.last_match;
  console.log(`${event.label ?? event.puuid}: ${m.won ? 'won' : 'lost'} ${m.kills}/${m.deaths}/${m.assists}`, event.changes.rr ?? '');
});
hooks.on('rank.changed', (event) => console.log(event.label ?? event.puuid, event.data.rank.tier_name, event.data.rank.rr, 'RR'));

const receive = hooks.node(); // with Express: app.post('/ugi', hooks.node())
createServer((req, res) => (req.url === '/ugi' ? receive(req, res) : res.writeHead(404).end()))
  .listen(3000, () => console.log('Listening on :3000/ugi'));
