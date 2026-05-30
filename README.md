# AeroHash Notary

**Proof-of-authorship for digital assets, on Ethereum.**
Mint the SHA-256 hash of any file as an ERC721 NFT on Ethereum. The hash, the creator's wallet address, and a block timestamp become a permanent, public, third-party-verifiable record — without ever uploading the file itself.

**🟢 Live on Sepolia (source verified):** [`0x5db06140A8D6b0906B8F9D575019AdFb80cF930E`](https://sepolia.etherscan.io/address/0x5db06140A8D6b0906B8F9D575019AdFb80cF930E#code)

![DApp confirmed state showing the minted notarization record](docs/screenshots/dapp-success-card.png)

---

## How it works

1. The user picks a file in the browser.
2. The SHA-256 hash is computed locally via the Web Crypto API — the file's bytes never leave the device.
3. The frontend calls `notarize(bytes32 hash, string name)` on the deployed contract via ethers.js + MetaMask, paying a small ETH fee.
4. The contract verifies the fee, checks the hash hasn't been registered before, mints an ERC721 NFT to the caller, and stores the `(hash, creator, timestamp, name)` record on-chain.
5. The success card is populated by reading the record back from the contract — so the UI reflects on-chain truth, not local state.

On-chain `tokenURI` returns base64-encoded JSON with an embedded SVG image generated entirely on-chain. The NFT renders correctly in MetaMask and any block explorer with no IPFS or off-chain server in the loop.

## Tech stack

| Layer | Stack |
|---|---|
| Smart contract | Solidity `^0.8.24`, OpenZeppelin v5 (`ERC721` + `Ownable` + `ReentrancyGuard`) |
| Dev / deploy | Hardhat (TypeScript), `hardhat-gas-reporter`, `hardhat-verify` |
| Frontend | React 18 + Vite + TypeScript + ethers.js v6 |
| Wallet | MetaMask |
| Network | Ethereum Sepolia testnet (chain `11155111`) + local Hardhat node |

## Notable engineering choices

- **Single contract**, ~230 lines, combining ERC721 + state-dependent mint + fully on-chain metadata generation.
- **Packed `AssetRecord` struct** (`creator` + `timestamp` share a 32-byte slot) saves ~20 k gas per mint.
- **`immutable` fee + `constant` version** — embedded in bytecode, zero SLOAD on read.
- **Seven custom errors with parameters** — cheaper than `require` strings and decoded by the frontend into readable messages.
- **Defence in depth** for reentrancy: OpenZeppelin's `nonReentrant` *plus* explicit Checks-Effects-Interactions ordering in every state-changing function.
- **On-chain name sanitisation** — disallowed characters are replaced with `_` before storage, preventing JSON/SVG injection via the `tokenURI` output.
- **Etherscan source verification** — the deployed bytecode is matched to the source published in this repo.
- **9 unit tests** covering happy paths and edge cases (duplicate hash, wrong fee, name validation, sanitisation, owner-only withdraw, `tokenURI` JSON+SVG decoding).

## Repository layout

```
contracts/         Solidity source (AeroHashNotary.sol)
scripts/           Deployment script (deploy.ts)
test/              Hardhat tests (AeroHashNotary.test.ts)
frontend/          React + Vite DApp
docs/              Spec, run guide, gas report, screenshots
deployments/       Per-network deployment records
hardhat.config.ts  Networks, gas reporter, Etherscan verification
```

## Quick start

```bash
# 1. Install dependencies (root + frontend)
npm install
cd frontend && npm install && cd ..

# 2. Configure env
cp .env.example .env
# Edit .env: set SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY, ETHERSCAN_API_KEY

# 3. Compile + test
npm run compile
npm test                   # 9 passing
npm run test:gas           # writes docs/gas-report.txt

# 4. Run locally (three terminals — see docs/RUNNING.md)
npm run node               # terminal 1
npm run deploy:local       # terminal 2
cd frontend && npm run dev # terminal 3
```

Open <http://localhost:5173>, connect MetaMask, pick a file, click Notarize.

## Deploy to Sepolia

Requires `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, and `ETHERSCAN_API_KEY` in `.env`, plus ~0.02 Sepolia ETH in the deployer wallet.

```bash
npm run deploy:sepolia
npx hardhat verify --network sepolia <ADDRESS> <FEE_WEI> <OWNER>
```

Then point the frontend at the new deployment in `frontend/.env.local`:

```
VITE_CONTRACT_ADDRESS=<your deployed address>
VITE_CHAIN_ID=11155111
```

Full step-by-step (including MetaMask network setup, mode switching, common gotchas) is in [`docs/RUNNING.md`](docs/RUNNING.md).

## Documentation

| Doc | What's in it |
|---|---|
| [`docs/OVERVIEW.md`](docs/OVERVIEW.md) | All-up project map, end-to-end flow, repo index |
| [`docs/technical-spec.md`](docs/technical-spec.md) | Contract storage, function signatures, build settings |
| [`docs/RUNNING.md`](docs/RUNNING.md) | Procedural guide — run locally or against Sepolia |
| [`docs/gas-report.txt`](docs/gas-report.txt) | Raw `hardhat-gas-reporter` output |

## Threat model (the interesting part)

The standard threats — reentrancy, access control, integer faults — are handled in code. The interesting attack vector specific to this contract is **mempool front-running**: a bot watching the public mempool sees a `notarize(hash, name)` transaction and submits the same hash with a higher gas price, claiming authorship of someone else's asset.

The defence is a two-phase **commit-reveal** scheme. The user first submits `keccak256(hash, salt)` — a one-way commit the attacker can't reverse — then later reveals `(hash, salt)`. The contract verifies the reveal matches the commit and then runs the mint. Specified as a V2 design; V1 deliberately demonstrates the core mechanism end-to-end without the extra UX cost.

## License

MIT. See [`contracts/AeroHashNotary.sol`](contracts/AeroHashNotary.sol) for the SPDX identifier.

## Author

Built by [@HamedDaoud](https://github.com/HamedDaoud).
