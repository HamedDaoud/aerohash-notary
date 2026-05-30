# AeroHash Notary — Technical Specification

**Live deployment (Sepolia, verified):** [`0x5db06140A8D6b0906B8F9D575019AdFb80cF930E`](https://sepolia.etherscan.io/address/0x5db06140A8D6b0906B8F9D575019AdFb80cF930E#code)

---

## Purpose

Register the SHA-256 hash of a digital asset as an ERC721 NFT on Ethereum, creating an immutable on-chain proof of authorship. The asset itself stays on the user's device; only its 32-byte fingerprint goes on-chain.

## Stack

- **Smart contract:** Solidity `^0.8.24` on the EVM, OpenZeppelin v5
- **Dev / deployment:** Hardhat (TypeScript) — compile, test, deploy, gas report, Etherscan verify
- **Frontend:** React 18 + Vite + TypeScript + ethers.js v6
- **Wallet:** MetaMask
- **Networks:** local Hardhat node (31337) + Sepolia testnet (11155111)

## Contract — `AeroHashNotary.sol`

Inherits `ERC721`, `Ownable`, `ReentrancyGuard`.

**Storage:**
- `uint256 public immutable notarizationFee` — set in constructor, no SLOAD on read
- `string public constant VERSION` — embedded in bytecode
- `uint256 private _nextTokenId` — monotonic, starts at 1
- `mapping(bytes32 => bool) _hashRegistered` — O(1) duplicate check
- `mapping(uint256 => AssetRecord) _records` — per-token data
- `struct AssetRecord { bytes32 assetHash; address creator; uint64 timestamp; string name; }` — `creator` + `timestamp` pack into one slot

**External functions:**
- `constructor(uint256 fee, address initialOwner)` — passes name `"AeroHash Asset"` / symbol `"AHA"` to ERC721
- `notarize(bytes32 hash, string calldata name) payable nonReentrant returns (uint256)` — primary state change; reverts on incorrect fee or duplicate hash
- `withdraw() onlyOwner nonReentrant` — pulls accumulated fees, uses CEI
- `getRecord(uint256 tokenId) view returns (AssetRecord)` — reverts on nonexistent token
- `isHashRegistered(bytes32 hash) view returns (bool)` — uniqueness lookup
- `tokenURI(uint256 tokenId) view returns (string)` — fully on-chain `data:application/json;base64,...` with embedded SVG

**Modifier:** `onlyAssetOwner(uint256 tokenId)` — per-token access control.

**Events:** `AssetNotarized(creator, tokenId, hash, name, timestamp)`, `FeeWithdrawn(to, amount)`.

**Errors:** `HashAlreadyRegistered`, `IncorrectFee`, `NotAssetOwner`, `WithdrawFailed`, `NoFundsToWithdraw`, `NameEmpty`, `NameTooLong`.

## Security

- `nonReentrant` on `notarize` and `withdraw`
- Explicit Checks-Effects-Interactions ordering (state writes before external calls)
- `Ownable.onlyOwner` on `withdraw`; custom `onlyAssetOwner` on per-token mutators
- Strict-equality fee check (rejects under- and overpayment)
- Solidity 0.8.x checked arithmetic
- On-chain name sanitisation: max 64 chars, JSON/SVG-unsafe characters replaced with `_`

## Testing

Nine unit tests in `test/AeroHashNotary.test.ts` (Mocha + Chai + ethers v6), all passing. Covers happy path, duplicate hash, fee mismatch, name length and sanitization, owner-only withdraw, record retrieval, and `tokenURI` JSON+SVG decode.

## Deployment

Same `scripts/deploy.ts` runs against both networks. Local first for iteration, then Sepolia for the public deployment.

```
# Local
npx hardhat node                                       # terminal 1
npx hardhat run scripts/deploy.ts --network localhost  # terminal 2

# Sepolia
npx hardhat run scripts/deploy.ts --network sepolia
npx hardhat verify --network sepolia <ADDR> <FEE_WEI> <OWNER>
```

Current Sepolia deployment:
- Address: `0x5db06140A8D6b0906B8F9D575019AdFb80cF930E`
- Verified: <https://sepolia.etherscan.io/address/0x5db06140A8D6b0906B8F9D575019AdFb80cF930E#code>

## Frontend

Single-page React app. Components handle wallet connection (`eth_requestAccounts`, `accountsChanged`, `chainChanged`), browser-side SHA-256 (`crypto.subtle.digest`), and a five-state transaction lifecycle (idle → computing → ready → wallet-prompt → pending → confirmed/error). Network-mismatch banner with one-click `wallet_switchEthereumChain`. Custom errors decoded into readable messages. After confirmation, the success card reads back state via `getRecord(tokenId)` so the UI reflects on-chain truth.

## Build settings

- `solc 0.8.24`, optimizer enabled at 200 runs
- EVM target: `cancun` (required by OpenZeppelin v5's use of `mcopy`)
- `viaIR: true` (required by the on-chain SVG generation in `tokenURI`)

## Project layout

```
contracts/        AeroHashNotary.sol
scripts/          deploy.ts
test/             AeroHashNotary.test.ts
frontend/         React + Vite app
docs/             spec, run guide, screenshots
deployments/      localhost.json, sepolia.json
hardhat.config.ts, package.json, .env, .gitignore, README.md
```
