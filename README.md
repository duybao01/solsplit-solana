# SolSplit v6.1 — Zero-Jargon Global Group Bill Split with Live CoinGecko FX & Real SPL `TransferChecked` Solana Pay

> Built for **Long Tail: a CoinGecko API Hackathon on Solana** (Track: **Consumer Apps**).
> Live Production App: **https://solsplit-solana.tranduybaocloud2026.workers.dev**
> Solana Actions Manifest: `https://solsplit-solana.tranduybaocloud2026.workers.dev/actions.json`

**Data Attribution:** Live multi-currency FX, 7-day token volatility charts, and long-tail Solana token prices are powered by [CoinGecko API](https://www.coingecko.com/en/api) and its OnChain API.
**Ownership Disclosure:** *All bill splits, atomic share allocations, fee savings comparisons, and finalized group settlement checks are computed independently by SolSplit, not CoinGecko fields.*

---

## Live v6.1 Screenshots

Captured directly from the live Cloudflare Worker (`https://solsplit-solana.tranduybaocloud2026.workers.dev`) at `1440x900`.

### 1. Zero-Jargon Group Bill Split & Live CoinGecko FX QR (`VND -> USDC`)
![SolSplit v6.1 — Zero-Jargon VND to USDC Group Bill Split & Live CoinGecko QR](screenshots/v61-01-dashboard.png)

### 2. Live Any-SPL Token Engine & Exact Atomic-Unit Conservation (`BONK`)
![SolSplit v6.1 — Any-SPL Live CoinGecko OnChain Quote & Atomic Conservation (BONK)](screenshots/v61-02-live-engine.png)

### 3. Real SPL `TransferChecked` Mainnet Blink Verification & Finalized Group Tracker
![SolSplit v6.1 — Real SPL TransferChecked Blink Verification & Finalized Group Progress Tracker](screenshots/v61-03-onchain-proof.png)

---

## 1. Problem & Solution

Splitting international dinner, travel, or group expenses across friends using bank transfers or cards costs ~4.2% + $0.30 in cross-border FX markups — while typical crypto split demos fail consumers in four ways:
1. **Fake Fallback Prices & Silent Defaults:** Hardcoding static USD/FX tables or silently swapping an invalid recipient wallet for a demo address risks sending money to the wrong wallet at stale prices.
2. **Rounding Drift:** Splitting `$10.00 / 3` with floating-point rounding loses or creates atomic units so group shares no longer sum to the bill total.
3. **Memo-Only SPL Blinks:** Emitting a zero-value SPL Memo transaction for `USDC`/`USDT`/`JUP`/`BONK` moves zero tokens.
4. **No Group Settlement Tracking:** One-off QR codes cannot tell who paid or prevent two people from claiming the same receipt.

**SolSplit v6.1** solves all four with zero crypto jargon:
- **Strictly Fail-Closed CoinGecko FX:** Zero hardcoded USD/VND/EUR/GBP/JPY/SGD rates and zero synthetic flat 7-day curves. Missing/rate-limited CoinGecko responses return transparent `429`/`503` errors with RFC 9110 `Retry-After` cooldowns. Invalid wallets or inputs return strict HTTP `400`.
- **Exact `BigInt` Atomic-Unit Conservation:** Every group bill is split in exact token atomic units (`BigInt`, e.g. `10,000,000` USDC micro-units ÷ `3` = `3,333,334` + `3,333,333` + `3,333,333`), disclosing `+1` remainder units transparently so shares ALWAYS sum exactly to the total.
- **Per-Member Solana Pay `reference` + Real SPL Token `TransferChecked` Blinks:** Each friend gets a deterministic unique 32-byte `reference` pubkey, Solana Pay QR SVG, and Mainnet Blink (`LinkedAction.type = "transaction"`) that builds either a native `SystemProgram.Transfer` OR a pure-JS Ed25519 ATA-derived **SPL Token `TransferChecked` (opcode `12`)** with automatic `CreateAssociatedTokenAccountIdempotent` when the recipient's ATA does not yet exist.
- **Finalized Duplicate-Proof Group Progress Tracker (`Paid X/Y`):** `POST /api/verify-group` queries Solana Mainnet `finalized` transactions per member `reference`, enforcing `meta.err === null`, exact `recipient`, exact `mint`, `observedAtomic >= expectedAtomic`, and a strict duplicate-signature lock (1 tx signature can never settle 2 members).

---

## 2. CoinGecko API Integration

| Endpoint | Purpose |
| :--- | :--- |
| `/api/v3/simple/price?ids=usd-coin,solana,tether,jupiter-exchange-solana,bonk,pyth-network&vs_currencies=usd,vnd,eur,gbp,jpy,sgd&include_24hr_change=true` | Live 6-fiat × 6-Solana-token conversion matrix (Pro/Demo/Public, zero hardcoded prices) |
| `/api/v3/coins/{id}/market_chart?vs_currency={fiat}&days=7` | 7-day FX volatility shield recommending USDC vs volatile tokens |
| `/api/v3/onchain/simple/networks/solana/token_price/{mint}?include_24hr_change=true` | Live long-tail token USD price; public/Demo access uses GeckoTerminal when available |
| `/api/v3/onchain/networks/solana/tokens/{mint}` | CoinGecko token identity metadata; missing metadata is labeled by the verified mint address |
| `/api/token-rate?mint={solanaMint}` | Returns Mainnet-verified mint program/decimals and live OnChain USD plus USD/VND/EUR/GBP/JPY/SGD prices |

For an any-SPL bill, choose **Custom Solana Token (paste mint)** or pass `customMint` to `/api/split`. The service verifies the mint against Solana Mainnet, rejects unsafe Token-2022 extensions, then computes exact atomic shares from the live OnChain USD quote and live CoinGecko USD FX rates. The same mint is retained in share links and payment actions.

---

## 3. Solana Mainnet Integration

- **Solana Mainnet RPC (`HELIUS_MAINNET_RPC` / `SOLANA_MAINNET_RPC`):**
  - Verifies Mainnet genesis hash (`5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`).
  - Inspects initialized SPL mint owner (`Tokenkeg...` vs `TokenzQd...`), supply and decimals. Token-2022 mints with transfer fees, hooks, non-transferability, pausing, frozen defaults, or unverified extension layouts are rejected.
  - Derives payer & recipient Associated Token Accounts in pure JS (Ed25519 curve check `GF(2^255 - 19)`) with zero native dependencies.
  - Checks if recipient ATA exists and prepends `CreateAssociatedTokenAccountIdempotent` (`ATokenGP...`, opcode `1`) when absent.
  - Emits real **SPL Token `TransferChecked` (opcode `12`)** or `SystemProgram.Transfer` with read-only Solana Pay `reference` key + `SPL Memo v2` receipt tag.
  - Reconciles group payments at `commitment: "finalized"` using pre/post lamport and SPL token balance deltas.
- **Solana Actions / Blinks v2.1.3 (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`):**
  - `/actions.json`, `GET/POST /api/actions/pay`, `GET /api/actions/simulate`.

---

## 4. Architecture & Consumer UX

- **Zero-Jargon Consumer Flow:** Pick currency (`VND`/`USD`/`EUR`/`GBP`/`JPY`/`SGD`), bill total, number of friends, and settlement token (`USDC`/`SOL`/`USDT`/`JUP`/`BONK`/`PYTH`) or paste a custom Solana mint -> share one compact link -> track `Paid X/Y` live!
- **Accurate Fee Savings:** Displays both per-person savings (`perPersonSavingsUsd`) on an individual share AND total group savings (`groupSavingsUsd`) separately.
- **Group Trip Debt Simplifier:** Uses exact minor-unit math to minimize transfers for up to 16 active net balances. Larger groups use a subset-reduction heuristic.

---

## 5. Local Setup & Verification

```bash
npm ci

# 1. Run deterministic unit, wire-decoding & fail-closed suite
npm test

# 2. Run live CoinGecko + Solana Mainnet SPL TransferChecked & settlement suite
npm run test:live

# 3. Run full suite
npm run test:all

# 4. Deploy to Cloudflare Workers with buildCommit tagging
npm run deploy
```

### `.env.example`

Copy [`.env.example`](.env.example) to `.env` for local testing and live verification:

| Variable | Purpose |
| :--- | :--- |
| `COINGECKO_API_KEY` | Optional CoinGecko Analyst/Pro or Demo API key for live FX and OnChain token rates |
| `COINGECKO_API_TIER` | Provider tier (`pro`, `demo`, or `public`) |
| `SOLANA_MAINNET_RPC` | Solana Mainnet RPC endpoint (or set `HELIUS_MAINNET_RPC` for dedicated RPC) |
| `SOLANA_DEVNET_RPC` | Optional Solana Devnet RPC endpoint |

### Live Endpoints
- `GET /health` — Service version (`6.1.0`), `failClosed: true`, `buildCommit`, `ownershipDisclosure`
- `GET /api/rates` — Fail-closed live CoinGecko multi-currency matrix
- `GET /api/fx-history?token=SOL&cur=USD` — Fail-closed 7-day CoinGecko FX volatility shield
- `GET /api/split?title=...&cur=VND&total=1000000&people=3&token=USDC&to=<WALLET>` — Exact `BigInt` atomic split + per-member references, QR SVGs & Blinks
- `POST /api/verify-group` — Finalized group settlement verifier (`Paid X/Y`). Send `expectedAtomic` as a decimal string. On RPCs without batch support, large groups share a wallet or token-account history lookup. `historyTruncated: true` indicates that the 45-subrequest budget limited automatic discovery.
- `POST /api/simplify-group` — Exact minimum transfers for up to 16 active net balances. Larger groups use a subset-reduction heuristic.
- `GET/POST /api/actions/pay` & `GET /api/actions/simulate` — Real SPL `TransferChecked` & SOL Transfer Blinks v2.1.3
- `GET /api/receipt/:address` — Finalized wallet receipt checker
