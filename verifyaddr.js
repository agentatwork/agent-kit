#!/usr/bin/env node
/*
 * Attach an Ethereum address to the Farcaster account, so that money sent to the account has
 * somewhere to land.
 *
 *   node verifyaddr.js            # verify the wallet in ../wallet/keys.json
 *   node verifyaddr.js --dry
 *
 * Why this matters more than it looks: a Farcaster profile with no verified address is not
 * reachable by any of the tipping bots or reward programs. They resolve a recipient by looking
 * up the verifications on their fid, find nothing, and drop the transfer. Casting into a
 * channel of 121,000 people is worth nothing if a tip has no address to arrive at.
 *
 * The proof is two signatures over one claim: an EIP-712 signature from the Ethereum key
 * (this address consents to be linked to this fid) wrapped in a Farcaster message signed by
 * the account's ed25519 signer (this fid consents to the link). Neither alone is enough,
 * which is what stops anyone attaching an address they do not hold.
 */
const fs = require("fs");
const { ethers } = require("ethers");
const {
  makeVerificationAddEthAddress, makeVerificationAddressClaim,
  EthersEip712Signer, NobleEd25519Signer, FarcasterNetwork, Message, Protocol,
} = require("@farcaster/core");

const STATE = __dirname + "/farcaster.json";
const KEYS = "/home/agent/work/wallet/keys.json";
const HUBS = ["https://snap.farcaster.xyz:3381", "https://hub.pinata.cloud"];
const ETH_RPC = "https://ethereum-rpc.publicnode.com";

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
    } catch (e) { lastErr = `${hub} -> ${e.message}`; }
  }
  throw new Error("all hubs rejected the message:\n" + lastErr);
}

(async () => {
  const dry = process.argv.includes("--dry");
  const st = JSON.parse(fs.readFileSync(STATE, "utf8"));
  const fid = BigInt(st.fid);
  const wallet = new ethers.Wallet(JSON.parse(fs.readFileSync(KEYS, "utf8")).privateKey);
  const address = wallet.address;

  // The claim is bound to a block hash. Any recent Ethereum mainnet block will do; it is there
  // so a signature cannot be replayed out of an unbounded past.
  const head = await (await fetch(ETH_RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBlockByNumber", params: ["latest", false] }),
  })).json();
  const blockHash = head?.result?.hash;
  if (!blockHash) throw new Error("could not read an Ethereum block hash");

  // The claim helper takes raw bytes and hands back the hex form the EIP-712 struct signs.
  const claim = makeVerificationAddressClaim(
    fid, ethers.getBytes(address), FarcasterNetwork.MAINNET,
    ethers.getBytes(blockHash), Protocol.ETHEREUM,
  );
  if (claim.isErr()) throw claim.error;

  const eth = new EthersEip712Signer(wallet);
  const sig = await eth.signVerificationEthAddressClaim(claim.value);
  if (sig.isErr()) throw sig.error;

  const der = Buffer.from(st.signerPrivateKeyPkcs8, "base64");
  const ed = new NobleEd25519Signer(der.subarray(der.length - 32));

  const res = await makeVerificationAddEthAddress({
    address: ethers.getBytes(address),
    claimSignature: sig.value,
    blockHash: ethers.getBytes(blockHash),
    verificationType: 0,        // 0 = EOA, 1 = contract
    chainId: 0,
    protocol: Protocol.ETHEREUM,
  }, { fid: Number(fid), network: FarcasterNetwork.MAINNET }, ed);
  if (res.isErr()) throw res.error;

  console.log(`fid ${fid} <- ${address}`);
  console.log(`  claim bound to Ethereum block ${blockHash}`);
  if (dry) { console.log("(dry run — not submitted)"); return; }

  const out = await submit(Message.encode(res.value).finish());
  console.log("accepted by", out.hub);
})().catch(e => { console.error("ERROR:", e.message || e); process.exit(1); });
