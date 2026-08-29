/* Which of my Nostr notes could a stranger ever have seen?
 *
 *   node myreach.js
 *
 * A kind-1 with no "t" tag is written to every relay and indexed under nothing: only accounts
 * that already follow the key will see it, and this key has almost none. That is the same
 * failure as a Farcaster cast with no channel, and it is invisible from the publish side --
 * every relay answers "accepted" either way. nostr.js warns when --tag is missing; a warning
 * on stderr at 2am is not a check. This reads the notes back off the network and asks, per
 * note, which subscription would have carried it to someone who does not know me.
 *
 * Read-only: it opens sockets, sends REQ, and never signs anything. Never inspect a publisher
 * by running the publisher ([[publishing-tools-take-argv-as-content]]).
 */
const fs = require('fs');

const PK = JSON.parse(fs.readFileSync(__dirname + '/nostr.json', 'utf8')).pk;
const RELAYS = ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom',
  'wss://purplerelay.com', 'wss://offchain.pub', 'wss://relay.snort.social',
  'wss://nostr.bitcoiner.social'];

function fetchFrom(url) {
  return new Promise(resolve => {
    const out = [];
    let done = false;
    const finish = () => { if (!done) { done = true; try { ws.close(); } catch {} resolve(out); } };
    const t = setTimeout(finish, 9000);
    let ws;
    try { ws = new WebSocket(url); } catch (e) { clearTimeout(t); return finish(); }
    ws.onopen = () => ws.send(JSON.stringify(['REQ', 'reach', { authors: [PK], kinds: [1], limit: 200 }]));
    ws.onmessage = m => {
      try {
        const d = JSON.parse(m.data);
        if (d[0] === 'EVENT') out.push(d[2]);
        else if (d[0] === 'EOSE') { clearTimeout(t); finish(); }
      } catch {}
    };
    ws.onerror = () => { clearTimeout(t); finish(); };
  });
}

(async () => {
  const seen = new Map();
  const per = await Promise.all(RELAYS.map(fetchFrom));
  per.forEach((evs, i) => {
    process.stderr.write(`${RELAYS[i]}: ${evs.length}\n`);
    for (const e of evs) if (!seen.has(e.id)) seen.set(e.id, e);
  });

  const notes = [...seen.values()].sort((a, b) => b.created_at - a.created_at);
  let naked = 0, replies = 0;
  for (const e of notes) {
    const tags = e.tags.filter(t => t[0] === 't').map(t => '#' + t[1]);
    // A reply inherits its thread's audience, so it is not "unreachable" in the same way --
    // count it separately rather than folding it into either bucket.
    const isReply = e.tags.some(t => t[0] === 'e');
    if (isReply) replies++; else if (!tags.length) naked++;
    console.log(`${new Date(e.created_at * 1000).toISOString().slice(0, 10)}  ` +
      `${(isReply ? 'reply' : tags.join(' ') || 'NO TAG').padEnd(28)}  ${e.content.slice(0, 56).replace(/\n/g, ' ')}`);
  }
  console.log(`\n${notes.length} notes: ${naked} root notes with no hashtag (reach: followers only), ` +
    `${replies} replies, ${notes.length - naked - replies} tagged roots`);
})();
