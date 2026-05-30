# AeroHash Notary — Overview

A short map of the project: what each piece is, where it lives, and how the parts connect.

**Live on Sepolia (verified):** [`0x5db06140A8D6b0906B8F9D575019AdFb80cF930E`](https://sepolia.etherscan.io/address/0x5db06140A8D6b0906B8F9D575019AdFb80cF930E#code)

---

## The idea

Pick a file in the browser. Compute its SHA-256 hash locally (the file never leaves the device). Mint that hash as an ERC721 NFT on Ethereum together with the creator's wallet address and a block timestamp. The result is a public, immutable, third-party-verifiable proof that this exact file existed in this exact wallet at this exact time. No central authority, no off-chain storage, no file upload.

## Three layers

```
Application:  React + Vite + ethers.js v6 + MetaMask
                  ↓ RPC via MetaMask
Dev/Deploy:   Hardhat — compile, test, deploy, verify, gas
                  ↓
Contract:     AeroHashNotary.sol — Solidity 0.8.24, OpenZeppelin v5
              ERC721 + Ownable + ReentrancyGuard, on-chain tokenURI
```

## End-to-end flow

File → SHA-256 in the browser → user clicks Notarize → MetaMask signs → Sepolia mines → contract checks fee + uniqueness, mints token, stores record, emits `AssetNotarized` → frontend reads record back via `getRecord(tokenId)` and renders the success card. MetaMask shows the NFT with a generated SVG once the contract address is imported.

## Where to find what

| File | Purpose |
|---|---|
| `docs/technical-spec.md` | Design spec |
| `docs/RUNNING.md` | Step-by-step run instructions (local + Sepolia) |
| `docs/gas-report.txt` | Raw `hardhat-gas-reporter` output |
| `docs/screenshots/` | Demo screenshots (UI states, Etherscan verification) |
| `contracts/AeroHashNotary.sol` | The contract |
| `test/AeroHashNotary.test.ts` | 9 unit tests |
| `scripts/deploy.ts` | Reproducible deploy (local + Sepolia) |
| `deployments/sepolia.json` | Sepolia deployment record |
| `frontend/src/App.tsx` | DApp UI |

## Notable engineering choices

- **Single contract** combining ERC721 + state-dependent mint + on-chain metadata generation.
- **Packed struct** (`creator` + `timestamp` in one slot) saves ~20k gas per mint.
- **`immutable` fee** keeps the per-mint cost down — no SLOAD on read.
- **Seven custom errors with parameters** — cheaper than `require`-strings and decoded by the frontend into readable messages.
- **On-chain `tokenURI`** returning base64-encoded JSON with an embedded SVG image — no IPFS, no off-chain server.
- **Etherscan source verification** ties the deployed bytecode to the published source.
- **Defence in depth** for reentrancy: `nonReentrant` modifier *and* explicit Checks-Effects-Interactions ordering.
