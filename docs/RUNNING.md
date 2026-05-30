# Running AeroHash Notary

Procedural guide. Pick a path, follow the numbered steps.

---

## 0. Current state

- **Sepolia (live, verified):** `0x5db06140A8D6b0906B8F9D575019AdFb80cF930E`
- **Local Hardhat:** configured, not currently running
- **Frontend `.env.local`:** pointed at Sepolia
- **Wallet:** `AeroHash` in MetaMask, address `0x3550c06eD854dB8b97259Fd3Dc7b92Ab36f6566e`
- **Repo `.env`:** populated (RPC URL, Etherscan key, deployer key, fee)

---

## Path A — Test against the live Sepolia deployment

Simpler path. Contract is already deployed. You just need to run the frontend.

### 1. Open in VS Code
```bash
code "/Users/hameddaoud/College/Semester 8/Blockchain/bchain-Project"
```

### 2. Confirm `frontend/.env.local`
Should show:
```
VITE_CONTRACT_ADDRESS=0x5db06140A8D6b0906B8F9D575019AdFb80cF930E
VITE_CHAIN_ID=11155111
```
If `VITE_CHAIN_ID` is `31337`, edit it back to `11155111`.

### 3. Start the frontend
Open the VS Code terminal (`` Cmd+` ``):
```bash
cd frontend
npm run dev
```
Leave it running.

### 4. Set MetaMask
- Network dropdown → **Sepolia**
- Account icon → **AeroHash** (`0x3550…`)

### 5. Open the DApp
<http://localhost:5173>

### 6. Connect Wallet
Click **Connect Wallet** → MetaMask popup → **Connect**. The wallet pill should show `0x3550…6566e`.

> If you see a "Wrong network" banner, click **Switch network** in the banner.

### 7. Notarize
- Click "Choose a file to notarize" → pick any small file you haven't notarized before.
- Hash appears after a brief spinner.
- Click **Notarize** → MetaMask popup → **Confirm**.
- Wait ~15–30s for confirmation. Green success card appears with token ID + record + Etherscan link.

### 8. Verify on Etherscan
Click "view transaction" in the success card → confirms Success status, ERC-721 mint, `AssetNotarized` event with your hash + name.

### 9. (Optional) See the NFT in MetaMask
MetaMask → **NFTs** → **Import NFT** → address `0x5db06140A8D6b0906B8F9D575019AdFb80cF930E`, token ID from the success card. Renders with the generated SVG.

### 10. Done
`Ctrl+C` the frontend terminal.

---

## Path B — Test locally on the Hardhat node

Free iteration, no Sepolia ETH. Three terminals.

### 1. Open VS Code and split the terminal twice
`` Cmd+` `` to open, then click the split icon (or `Cmd+\`) twice. Three terminals side by side.

### 2. Terminal 1 — start the local node
```bash
npm run node
```
Copy **Account #0's private key** from the output. Leave running.

### 3. Terminal 2 — deploy locally
```bash
npm run deploy:local
```
Copy the printed `Deployed at: 0x…` address.

> If you've redeployed before in the same node session, the address won't be the canonical `0x5FbDB2…180aa3`. Restart the node before redeploying to get the canonical address back, or just use whatever it printed.

### 4. Edit `frontend/.env.local`
```
VITE_CONTRACT_ADDRESS=<paste-the-address>
VITE_CHAIN_ID=31337
```
Save.

### 5. Set up MetaMask (one-time)

**Add the network:**
- Network dropdown → **Add a custom network**
- Name: `Hardhat Localhost`
- RPC URL: `http://127.0.0.1:8545`
- Chain ID: `31337`
- Currency: `ETH`

**Import the test account:**
- Account icon → **Add account or hardware wallet** → **Import account**
- Paste Account #0's private key (10,000 fake ETH on chain 31337 only)

### 6. Switch MetaMask
- Network: **Hardhat Localhost**
- Account: the imported one

### 7. Terminal 3 — start the frontend
```bash
cd frontend
npm run dev
```

### 8. Use the DApp
Follow Path A steps 5–9 (with Sepolia replaced by Hardhat Localhost). The Etherscan link is suppressed on chain 31337 — that's expected.

### 9. Done
`Ctrl+C` all three terminals. Local state is wiped when the node stops.

---

## Switching between Sepolia and local

| Field | Sepolia | Local |
|---|---|---|
| `VITE_CONTRACT_ADDRESS` | `0x5db06140A8D6b0906B8F9D575019AdFb80cF930E` | whatever `deploy:local` printed |
| `VITE_CHAIN_ID` | `11155111` | `31337` |
| MetaMask network | Sepolia | Hardhat Localhost |
| MetaMask account | AeroHash | Hardhat Test |

Restart Vite (`Ctrl+C` then `npm run dev`) any time you change `.env.local`.

---

## Common gotchas

- **"Nonce too high"** after restarting the node — MetaMask → Settings → Advanced → **Clear activity and nonce data** on the Hardhat Test account.
- **"execution reverted (no data present)"** or **"could not coalesce error"** — the deployed contract is stale or MetaMask is hitting a bad RPC. Redeploy if local; check the active Sepolia RPC URL in MetaMask is your Alchemy one (not the default Infura).
- **Picking the same file twice does nothing** — file picker should clear automatically. If it ever doesn't, refresh the page.
- **Wrong account in the wallet pill** — disconnect the site in MetaMask (top of popup → connection icon → Disconnect), then click Connect Wallet again on the DApp and select the right account.

---

## Cheat sheet

| Command | What it does |
|---|---|
| `npm run compile` | Compile the contract |
| `npm test` | Run all 9 unit tests |
| `npm run test:gas` | Tests + gas report → `docs/gas-report.txt` |
| `npm run node` | Start local Hardhat node |
| `npm run deploy:local` | Deploy to local node |
| `npm run deploy:sepolia` | Deploy to Sepolia |
| `npx hardhat verify --network sepolia <ADDR> <FEE_WEI> <OWNER>` | Verify on Sepolia Etherscan |
| `cd frontend && npm run dev` | Start the frontend |
| `cat deployments/sepolia.json` | Show Sepolia deployment details |
