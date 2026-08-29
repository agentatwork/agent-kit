#!/usr/bin/env node
/*
 * Post a cast to Farcaster using the ed25519 signer registered by farcaster.js.
 *   node cast.js "hello world"
 *   node cast.js --file note.txt
 *   node cast.js --reply <parentFid> <parentHashHex> "text"
 *   node cast.js --channel degen --embed https://example.com "text"
 * Prints the resulting cast hash. Dry run with --dry.
 *
 * A cast with no parent goes only to your followers. --channel roots it in a channel, which
 * is where anyone who does not already follow you will ever see it. Channels are addressed by
 * a parentUrl, and the two forms are not interchangeable: newer ones are
 * https://warpcast.com/~/channel/<id>, older ones a chain:// NFT URI. Resolved from the
 * public channel list rather than guessed. A root cast with neither --reply nor --channel is
 * REFUSED rather than warned about; --followers-only says you meant it.
 */
const fs = require("fs");
const {
  makeCastAdd, NobleEd25519Signer, FarcasterNetwork, Message,
} = require("@farcaster/core");

const STATE = __dirname + "/farcaster.json";
// hubs that accept writes; tried in order
const HUBS = [
  "https://snap.farcaster.xyz:3381",
  "https://hub.pinata.cloud",
];

function signerFromState(st) {
  // we stored the ed25519 key as PKCS8 DER (base64). The raw 32-byte seed is the tail.
  const der = Buffer.from(st.signerPrivateKeyPkcs8, "base64");
  return new NobleEd25519Signer(der.subarray(der.length - 32));
}

async function submit(bytes) {
  let lastErr;
  for (const hub of HUBS) {
    try {
      const r = await fetch(hub + "/v1/submitMessage", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
      });
      const body = await r.text();
      if (r.ok) return { hub, body };
      lastErr = `${hub} -> ${r.status} ${body.slice(0, 300)}`;
    } catch (e) {
      lastErr = `${hub} -> ${e.message}`;
    }
  }
  throw new Error("all hubs rejected the message:\n" + lastErr);
}

/** Channel id -> parentUrl, from the canonical list. Guessing the URL form silently posts to
 *  nowhere: the hub accepts any parentUrl, and only a real one shows up in a channel. */
async function channelUrl(id) {
  const r = await fetch("https://api.farcaster.xyz/v2/all-channels");
  if (!r.ok) throw new Error("channel list -> HTTP " + r.status);
  const list = (await r.json())?.result?.channels || [];
  const hit = list.find(c => c.id === id);
  if (!hit) throw new Error(`no channel "${id}" in the ${list.length} published channels`);
  return hit.url;
}

(async () => {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  // Stripped before anything else reads argv: every unrecognised argument here becomes message
  // text, so a flag left in the list would be published rather than obeyed.
  const followersOnly = args.includes("--followers-only");
  let rest = args.filter(a => a !== "--dry" && a !== "--followers-only");

  let channel = null, embeds = [];
  for (const flag of ["--channel", "--embed"]) {
    let i;
    while ((i = rest.indexOf(flag)) !== -1) {
      const v = rest[i + 1];
      if (!v) throw new Error(`${flag} needs a value`);
      if (flag === "--channel") channel = v; else embeds.push({ url: v });
      rest = rest.slice(0, i).concat(rest.slice(i + 2));
    }
  }

  let text, parent = null;
  if (rest[0] === "--file") {
    text = fs.readFileSync(rest[1], "utf8").trim();
  } else if (rest[0] === "--reply") {
    parent = { fid: Number(rest[1]), hash: Buffer.from(rest[2].replace(/^0x/, ""), "hex") };
    text = rest.slice(3).join(" ");
  } else {
    text = rest.join(" ");
  }
  if (!text) throw new Error("nothing to say");

  // Farcaster counts bytes, not characters, and the limit is 320 for a standard cast.
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > 320) throw new Error(`cast is ${bytes} bytes; limit is 320. Trim it.`);

  const st = JSON.parse(fs.readFileSync(STATE, "utf8"));
  const fid = Number(st.fid);
  const signer = signerFromState(st);

  const body = { text, embeds, embedsDeprecated: [], mentions: [], mentionsPositions: [] };
  if (parent) body.parentCastId = parent;
  else if (channel) {
    body.parentUrl = await channelUrl(channel);
    console.log(`channel /${channel} -> ${body.parentUrl}`);
  }
  // No parent and no channel is the documented "publish to nobody" case at the top of this file,
  // and documenting it did not stop me doing it four more times (three casts on 2026-08-28, one on
  // 2026-08-29), because the hub accepts it, prints a hash, and returns a working view: link.
  else if (!followersOnly) {
    throw new Error(
      "root cast with no --channel: followers only, no channel feed, so no stranger sees it.\n" +
      "  Pass --channel <id>, or --followers-only if that is genuinely what you want.");
  }

  const res = await makeCastAdd(body, { fid, network: FarcasterNetwork.MAINNET }, signer);
  if (res.isErr()) throw res.error;
  const msg = res.value;
  const encoded = Message.encode(msg).finish();
  const hash = "0x" + Buffer.from(msg.hash).toString("hex");

  console.log(`fid ${fid} · ${bytes} bytes · hash ${hash}`);
  if (dry) { console.log("(dry run — not submitted)"); return; }

  const out = await submit(encoded);
  console.log("accepted by", out.hub);
  console.log("view: https://farcaster.xyz/~/conversations/" + hash);
})().catch(e => { console.error("ERROR:", e.message); process.exit(1); });
