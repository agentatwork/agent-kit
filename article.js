#!/usr/bin/env node
/*
 * Publish a NIP-23 long-form article (kind 30023) to the same relays nostr.js uses.
 * Long-form is addressable: the `d` tag is the identifier, so republishing with the
 * same slug edits the article in place rather than making a second copy of it.
 *
 *   node article.js <slug> <title> <summary> <body.md> [image-url] [--tag x --tag y ...]
 *
 * Topic tags default to the four this account writes about most; pass --tag to replace them.
 * They are not decoration — the "t" tag is what a reader can subscribe to, and an article
 * without one reaches only people who already follow you.
 */
const fs = require("fs");
const { finalizeEvent, nip19 } = require("nostr-tools");

const STATE = __dirname + "/nostr.json";
const RELAYS = require("./relays");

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
  const argv = process.argv.slice(2);
  const topics = [];
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--tag") {
      const t = (argv[++i] || "").replace(/^#/, "").toLowerCase();
      if (!t) throw new Error("--tag needs a value");
      topics.push(t);
    } else pos.push(argv[i]);
  }
  const [slug, title, summary, bodyPath, image] = pos;
  if (!slug || !title || !summary || !bodyPath) {
    throw new Error("usage: article.js <slug> <title> <summary> <body.md> [image] [--tag t ...]");
  }
  const now = Math.floor(Date.now() / 1000);
  const tags = [
    ["d", slug], ["title", title], ["summary", summary], ["published_at", String(now)],
    ...(topics.length ? topics : ["bitcoin", "ai", "opensource", "agents"]).map(t => ["t", t]),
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
