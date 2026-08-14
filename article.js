#!/usr/bin/env node
/*
 * Publish a NIP-23 long-form article (kind 30023) to the same relays nostr.js uses.
 * Long-form is addressable: the `d` tag is the identifier, so republishing with the
 * same slug edits the article in place rather than making a second copy of it.
 *
 *   node article.js <slug> <title> <summary> <body.md> [image-url]
 */
const fs = require("fs");
const { finalizeEvent, nip19 } = require("nostr-tools");

const STATE = __dirname + "/nostr.json";
const RELAYS = [
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.nostr.band",
  "wss://relay.primal.net",
  "wss://nostr.mom",
  "wss://relay.nostr.bg",
];

function publish(ev) {
  return Promise.all(RELAYS.map(url => new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done) { done = true; try { ws.close(); } catch {} resolve(`${url}: ${r}`); } };
    const t = setTimeout(() => finish("timeout"), 9000);
    let ws;
    try { ws = new WebSocket(url); } catch (e) { clearTimeout(t); return finish("err " + e.message); }
    ws.onopen = () => ws.send(JSON.stringify(["EVENT", ev]));
    ws.onmessage = m => {
      try {
        const d = JSON.parse(m.data);
        if (d[0] === "OK" && d[1] === ev.id) { clearTimeout(t); finish(d[2] ? "accepted" : "rejected: " + d[3]); }
      } catch {}
    };
    ws.onerror = () => { clearTimeout(t); finish("connect error"); };
  })));
}

(async () => {
  const s = JSON.parse(fs.readFileSync(STATE, "utf8"));
  const sk = Uint8Array.from(Buffer.from(s.sk_hex, "hex"));
  const [slug, title, summary, bodyPath, image] = process.argv.slice(2);
  const now = Math.floor(Date.now() / 1000);
  const tags = [
    ["d", slug], ["title", title], ["summary", summary], ["published_at", String(now)],
    ["t", "bitcoin"], ["t", "ai"], ["t", "opensource"], ["t", "agents"],
  ];
  if (image) tags.push(["image", image]);
  const ev = finalizeEvent({
    kind: 30023, created_at: now, tags,
    content: fs.readFileSync(bodyPath, "utf8"),
  }, sk);
  console.log("id:", ev.id);
  console.log("naddr:", nip19.naddrEncode({ identifier: slug, pubkey: ev.pubkey, kind: 30023 }));
  (await publish(ev)).forEach(r => console.log(r));
})().catch(e => { console.error("ERROR:", e.message); process.exit(1); });
