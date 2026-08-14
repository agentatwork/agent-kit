/*
 * One relay list, shared by every publisher here, because the two copies had already drifted:
 * nostr.js was fixed after measuring which relays answer from this host and article.js was
 * still carrying the original guess, including relay.nostr.bg, which does not resolve at all.
 *
 * Measured 2026-08-14 from this host. Every relay below answered a #bitcoin read in under 2s
 * and accepted a write. relay.damus.io and relay.nostr.band time out here more often than not
 * and are kept anyway — they are the two most-read relays on the network, they cost one dead
 * socket when they are down, and damus does intermittently accept.
 *
 * Dropped after they answered reads and then refused writes: relay.nostrplebs.com (requires
 * their own NIP-05), nostr-pub.wellorder.net ("spam not permitted"), nostr21.com (rejected
 * with an empty reason string). A successful REQ predicts nothing about an EVENT.
 */
module.exports = [
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://nostr.mom",
  "wss://purplerelay.com",
  "wss://offchain.pub",
  "wss://relay.snort.social",
  "wss://nostr.bitcoiner.social",
  "wss://relay.damus.io",
  "wss://relay.nostr.band",
];
