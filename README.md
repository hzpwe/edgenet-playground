# EDGENET PQ

<p align="center">
  <a href="https://edgenet-playground.vercel.app">
    <img src="docs/demo.gif" alt="EDGENET PQ: faucet, sign and send an ML-DSA-44 transaction on Solana Edgenet" width="960">
  </a>
</p>

**Live:** [edgenet-playground.vercel.app](https://edgenet-playground.vercel.app) · **Decode:** [edgenet-playground.vercel.app/decode](https://edgenet-playground.vercel.app/decode) · **Sibling project:** [ONE-TX arcade](https://github.com/hzpwe/one-tx-arcade) ([live](https://one-tx-arcade.vercel.app))

Solana post-quantum developer playground for Edgenet. It derives an ML-DSA-44 typed signer (SIMD-0759), builds an 8 KB Transaction V2 packet (SIMD-0385), and sends it to `https://edgenet.solana.com`.

## Run

```bash
npm install
npm run dev
```

Open the playground, press Faucet for 1,000 SOL, then Sign & Send. The Decode tab reads a 64-character transaction id or a raw base64 packet.

```bash
npm run test:live
```

The live script checks key derivation against `@solana/web3.js`, decodes two confirmed Edgenet transactions, airdrops 1,000 SOL, runs the copy-paste snippet, sends a 4,340-byte Memo v1 packet (8,192 bytes on the wire), and transfers 1 SOL.

## Packet

| Field | Value |
| --- | --- |
| Version | `0x82` |
| Config mask | `0x0c` (compute unit limit, loaded accounts data size 262,144) |
| Memo program | Memo v1 `Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo` |
| Typed signature | `0x01` ‖ bump ‖ 1,312-byte public key ‖ 2,420-byte signature |
| Transaction id | `BLAKE3("solana-tx-message-v1" ‖ message)` as 64 hex characters |

## See also

- [ONE-TX](https://github.com/hzpwe/one-tx-arcade): playable 4 KB arcade games stored in a single 8 KB post-quantum transaction on Solana Edgenet. [Live](https://one-tx-arcade.vercel.app).
