import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserProvider, Contract, Interface, formatEther, type Eip1193Provider } from "ethers";
import abi from "./abi/AeroHashNotary.json";

declare global {
  interface Window {
    ethereum?: Eip1193Provider & {
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS as string | undefined;
const TARGET_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID ?? "11155111");
const CHAIN_HEX = "0x" + TARGET_CHAIN_ID.toString(16);
const SEPOLIA_CHAIN_ID = 11155111;
const ETHERSCAN_BASE = TARGET_CHAIN_ID === SEPOLIA_CHAIN_ID ? "https://sepolia.etherscan.io" : null;

type Phase =
  | { kind: "idle" }
  | { kind: "computing" }
  | { kind: "ready"; hash: string }
  | { kind: "wallet-prompt"; hash: string }
  | { kind: "pending"; hash: string; txHash: string }
  | { kind: "confirmed"; hash: string; txHash: string; tokenId: bigint; record: AssetRecord }
  | { kind: "error"; message: string; hash?: string };

type AssetRecord = {
  assetHash: string;
  creator: string;
  timestamp: bigint;
  name: string;
};

function short(addr: string, head = 6, tail = 4) {
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function currentHashOf(phase: Phase): string | null {
  switch (phase.kind) {
    case "ready":
    case "wallet-prompt":
    case "pending":
    case "confirmed":
      return phase.hash;
    case "error":
      return phase.hash ?? null;
    default:
      return null;
  }
}

async function sha256(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(hashBuffer);
  return "0x" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const errorIface = new Interface(abi);

function humanizeError(e: unknown): string {
  const err = e as {
    shortMessage?: string;
    reason?: string;
    message?: string;
    code?: string;
    revert?: { name?: string; args?: readonly unknown[] };
    data?: string;
    info?: { error?: { data?: string } };
    error?: { data?: string };
  };

  if (err.code === "ACTION_REJECTED") return "Transaction rejected in MetaMask.";

  let decoded: { name: string; args: readonly unknown[] } | null = null;
  if (err.revert?.name) {
    decoded = { name: err.revert.name, args: err.revert.args ?? [] };
  } else {
    const data = err.data ?? err.info?.error?.data ?? err.error?.data;
    if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) {
      try {
        const parsed = errorIface.parseError(data);
        if (parsed) decoded = { name: parsed.name, args: parsed.args };
      } catch { /* not one of ours */ }
    }
  }

  if (decoded) {
    switch (decoded.name) {
      case "HashAlreadyRegistered":
        return "This file has already been notarized — every hash can only be registered once.";
      case "IncorrectFee": {
        const sent = decoded.args[0] as bigint;
        const required = decoded.args[1] as bigint;
        return `Wrong fee: sent ${formatEther(sent)} ETH, expected ${formatEther(required)} ETH.`;
      }
      case "NotAssetOwner":
        return "Only the token's owner can perform this action.";
      case "NoFundsToWithdraw":
        return "Contract holds no balance to withdraw.";
      case "WithdrawFailed":
        return "Withdraw failed: ETH transfer was rejected by the recipient.";
      case "OwnableUnauthorizedAccount":
        return "Only the contract owner can call this function.";
      case "NameEmpty":
        return "File name is required.";
      case "NameTooLong":
        return `File name too long (max ${decoded.args[1]} characters).`;
      default:
        return decoded.name;
    }
  }

  return err.shortMessage ?? err.reason ?? err.message ?? "Unknown error";
}

export default function App() {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [fee, setFee] = useState<bigint | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const providerRef = useRef<BrowserProvider | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasMetaMask = typeof window !== "undefined" && !!window.ethereum;
  const correctNetwork = chainId === TARGET_CHAIN_ID;
  const contractConfigured = !!CONTRACT_ADDRESS;

  const refreshAccount = useCallback(async () => {
    if (!window.ethereum) return;
    const provider = new BrowserProvider(window.ethereum);
    providerRef.current = provider;
    try {
      const accounts = await provider.send("eth_accounts", []);
      const network = await provider.getNetwork();
      setChainId(Number(network.chainId));
      setAddress(accounts[0] ?? null);
    } catch (e) {
      console.warn("refresh failed", e);
    }
  }, []);

  useEffect(() => {
    refreshAccount();
    if (!window.ethereum?.on) return;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0] as string[];
      setAddress(accounts[0] ?? null);
      setPhase({ kind: "idle" });
    };
    const onChainChanged = (...args: unknown[]) => {
      const cid = args[0] as string;
      setChainId(parseInt(cid, 16));
      setPhase({ kind: "idle" });
    };
    window.ethereum.on("accountsChanged", onAccountsChanged);
    window.ethereum.on("chainChanged", onChainChanged);
    return () => {
      window.ethereum?.removeListener?.("accountsChanged", onAccountsChanged);
      window.ethereum?.removeListener?.("chainChanged", onChainChanged);
    };
  }, [refreshAccount]);

  useEffect(() => {
    if (!address || !correctNetwork || !contractConfigured || !providerRef.current) {
      setFee(null);
      return;
    }
    (async () => {
      try {
        const contract = new Contract(CONTRACT_ADDRESS!, abi, providerRef.current!);
        const f = (await contract.notarizationFee()) as bigint;
        setFee(f);
      } catch (e) {
        console.warn("fee fetch failed", e);
      }
    })();
  }, [address, correctNetwork, contractConfigured]);

  const connect = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      const provider = new BrowserProvider(window.ethereum);
      providerRef.current = provider;
      await provider.send("eth_requestAccounts", []);
      await refreshAccount();
    } catch (e) {
      console.warn("connect failed", e);
    }
  }, [refreshAccount]);

  const switchNetwork = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: CHAIN_HEX }],
      });
    } catch (e) {
      console.warn("switch failed", e);
    }
  }, []);

  const openPicker = useCallback(() => {
    if (!fileInputRef.current) return;
    fileInputRef.current.value = "";
    fileInputRef.current.click();
  }, []);

  const onFile = useCallback(async (f: File | null) => {
    setFile(f);
    if (!f) {
      setPhase({ kind: "idle" });
      return;
    }
    setPhase({ kind: "computing" });
    try {
      const buf = await f.arrayBuffer();
      const hash = await sha256(buf);
      setPhase({ kind: "ready", hash });
    } catch (e) {
      setPhase({ kind: "error", message: (e as Error).message });
    }
  }, []);

  const notarize = useCallback(async () => {
    if (phase.kind !== "ready") return;
    if (!providerRef.current || !CONTRACT_ADDRESS || !file) return;
    const hash = phase.hash;
    const name = file.name.length > 64 ? file.name.slice(0, 64) : file.name;

    setPhase({ kind: "wallet-prompt", hash });

    try {
      const signer = await providerRef.current.getSigner();
      const contract = new Contract(CONTRACT_ADDRESS, abi, signer);
      const feeWei = (fee ?? (await contract.notarizationFee())) as bigint;

      const tx = await contract.notarize(hash, name, { value: feeWei });
      setPhase({ kind: "pending", hash, txHash: tx.hash });

      const receipt = await tx.wait();
      if (!receipt) throw new Error("no receipt");

      // Parse logs to find the AssetNotarized event.
      let tokenId: bigint | null = null;
      for (const log of receipt.logs) {
        try {
          const parsed = contract.interface.parseLog({ topics: log.topics as string[], data: log.data });
          if (parsed?.name === "AssetNotarized") {
            tokenId = parsed.args.tokenId as bigint;
            break;
          }
        } catch {
          /* not our event */
        }
      }
      if (tokenId === null) throw new Error("AssetNotarized event not found in receipt");

      const record = await contract.getRecord(tokenId);
      setPhase({
        kind: "confirmed",
        hash,
        txHash: tx.hash,
        tokenId,
        record: {
          assetHash: record.assetHash,
          creator: record.creator,
          timestamp: record.timestamp,
          name: record.name,
        },
      });
    } catch (e: unknown) {
      setPhase({ kind: "error", message: humanizeError(e), hash });
    }
  }, [phase, fee, file]);

  const reset = () => {
    setFile(null);
    setPhase({ kind: "idle" });
  };

  const feeDisplay = useMemo(() => (fee !== null ? `${formatEther(fee)} ETH` : "—"), [fee]);

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <h1>AeroHash Notary</h1>
          <span className="tag">Proof-of-authorship for digital assets, on Ethereum</span>
        </div>
        {address ? (
          <span className="wallet-pill"><span className="dot" />{short(address)}</span>
        ) : (
          <button className="btn" onClick={connect} disabled={!hasMetaMask}>
            {hasMetaMask ? "Connect Wallet" : "MetaMask not detected"}
          </button>
        )}
      </header>

      {!contractConfigured && (
        <div className="card">
          <div className="status status-error">
            Frontend not configured: set <code>VITE_CONTRACT_ADDRESS</code> in <code>frontend/.env.local</code> and restart the dev server.
          </div>
        </div>
      )}

      {address && !correctNetwork && (
        <div className="card">
          <div className="status status-error">
            Wrong network (chain {chainId ?? "?"}). This DApp expects chain {TARGET_CHAIN_ID}.
            <button className="btn btn-secondary" style={{ marginLeft: 12 }} onClick={switchNetwork}>
              Switch network
            </button>
          </div>
        </div>
      )}

      <section className="card">
        <h2>1. Select asset</h2>

        <input
          ref={fileInputRef}
          type="file"
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          style={{ display: "none" }}
        />

        {!file ? (
          <div className="picker" onClick={openPicker}>
            <div className="picker-primary">Choose a file to notarize</div>
            <div className="picker-secondary">
              The SHA-256 hash is computed in your browser. The file itself never leaves your device.
            </div>
          </div>
        ) : (
          <div className="file-stack">
            <div className="file-row">
              <span className="name">{file.name}</span>
              <div className="meta">
                <span className="size">{formatBytes(file.size)}</span>
                <button className="link-btn" onClick={openPicker}>
                  Replace
                </button>
              </div>
            </div>

            {phase.kind === "computing" && (
              <div className="status status-info">
                <div className="spinner" /> Hashing…
              </div>
            )}

            {currentHashOf(phase) && (
              <>
                <hr className="hairline" />
                <div className="hash-block">
                  <span className="hash-label">SHA-256</span>
                  <span className="hash-value">{currentHashOf(phase)}</span>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="card">
        <h2>2. Notarize on-chain</h2>

        <div className="fee-line">
          <span className="muted">Notarization fee</span>
          <span className="v">{feeDisplay}</span>
        </div>

        {phase.kind === "ready" && (
          <button className="btn" onClick={notarize} disabled={!address || !correctNetwork || !contractConfigured}>
            Notarize
          </button>
        )}

        {phase.kind === "wallet-prompt" && (
          <div className="status status-pending">
            <div className="spinner" /> Confirm in MetaMask…
          </div>
        )}

        {phase.kind === "pending" && (
          <div className="status status-pending">
            <div className="spinner" />
            <div>
              Transaction pending…<br />
              <span className="muted">
                {ETHERSCAN_BASE ? (
                  <a href={`${ETHERSCAN_BASE}/tx/${phase.txHash}`} target="_blank" rel="noreferrer">
                    {short(phase.txHash, 10, 8)} ↗
                  </a>
                ) : (
                  short(phase.txHash, 10, 8)
                )}
              </span>
            </div>
          </div>
        )}

        {phase.kind === "confirmed" && (
          <>
            <div className="status status-success">
              <span>✓</span>
              <div>
                Notarized as token <strong>#{phase.tokenId.toString()}</strong>
                {ETHERSCAN_BASE && (
                  <> — <a href={`${ETHERSCAN_BASE}/tx/${phase.txHash}`} target="_blank" rel="noreferrer">view transaction ↗</a></>
                )}
              </div>
            </div>

            <div className="record">
              <span className="k">Token ID</span>
              <span className="v">{phase.tokenId.toString()}</span>
              <span className="k">Name</span>
              <span className="v">{phase.record.name}</span>
              <span className="k">Asset hash</span>
              <span className="v">{phase.record.assetHash}</span>
              <span className="k">Creator</span>
              <span className="v">{phase.record.creator}</span>
              <span className="k">Timestamp</span>
              <span className="v">
                {new Date(Number(phase.record.timestamp) * 1000).toISOString()}{" "}
                <span className="muted">(unix {phase.record.timestamp.toString()})</span>
              </span>
            </div>

            <div style={{ marginTop: 16 }}>
              <button className="btn btn-secondary" onClick={reset}>Notarize another</button>
            </div>
          </>
        )}

        {phase.kind === "error" && (
          <>
            <div className="status status-error">{phase.message}</div>
            <div style={{ marginTop: 12 }}>
              <button className="btn btn-secondary" onClick={reset}>Start over</button>
            </div>
          </>
        )}

        {phase.kind === "idle" && (
          <div className="muted">Pick a file above to compute its hash, then notarize.</div>
        )}
      </section>

      <footer className="muted" style={{ marginTop: 24, textAlign: "center", fontSize: 12 }}>
        AeroHash Notary · contract {CONTRACT_ADDRESS ? short(CONTRACT_ADDRESS, 8, 6) : "(unconfigured)"} · chain {TARGET_CHAIN_ID}
      </footer>
    </div>
  );
}
