# SolSplit

Zero-jargon global group bill splitting with live CoinGecko FX, Any-SPL pricing, and real SPL `TransferChecked` payments through Solana Pay.

Built for **Long Tail: a CoinGecko API Hackathon on Solana** · **Consumer Apps**

[![Live App](https://img.shields.io/badge/Live_App-SolSplit-2563eb)](https://solsplit-solana.tranduybaocloud2026.workers.dev)
[![Watch Demo](https://img.shields.io/badge/Watch_Demo-1%3A27-red)](https://youtu.be/mN0JTBDUurQ)
[![Tests](https://img.shields.io/badge/Tests-58%2F58%20passing-brightgreen)](#local-setup--verification)
[![Data by CoinGecko](https://img.shields.io/badge/Data_by-CoinGecko-65a30d)](https://www.coingecko.com)
[![License](https://img.shields.io/badge/License-MIT-blue)](#license)

## Live Demo Video

[![Watch Live Demo (1:27)](screenshots/v61-01-dashboard.png)](https://youtu.be/mN0JTBDUurQ)

[Watch on YouTube (1:27)](https://youtu.be/mN0JTBDUurQ)

## Consumer Problems and Engineering Guarantees

| Consumer problem | SolSplit engineering guarantee |
| --- | --- |
| Rounded shares can leave the group short or overpaid. | **Exact atomic-unit conservation.** SolSplit uses `BigInt` and assigns remainder units explicitly. A total of `10,000,000` atomic units split three ways yields `3,333,334 + 3,333,333 + 3,333,333`. |
| A shared destination makes individual payments hard to reconcile. | **Unique deterministic reference per member.** Each share has a 32-byte Solana Pay reference. The group tracker checks successful finalized Mainnet transactions for the expected recipient, asset, and minimum atomic amount. Each signature can settle at most one share per verification. |
| A pasted mint may identify an unsupported token or lack market pricing. | **Any-SPL Mainnet verification.** SolSplit checks the mint program and decimals on Mainnet, rejects unsupported Token-2022 extensions, and requires a live on-chain quote. Select **Custom Solana Token (paste mint)** or pass `customMint` to `/api/split`. |
| The amount due can change with token prices. | **7-day FX volatility shield.** CoinGecko price history in the selected fiat currency shows recent movement and informs the settlement-token recommendation. |
| A payment link needs to move the billed asset. | **Real SPL `TransferChecked` (opcode `12`).** The Blink builds an unsigned Mainnet transaction for wallet signing. It adds idempotent recipient token-account creation when needed. SOL uses a native transfer. |

## CoinGecko Data Attribution

[CoinGecko API](https://www.coingecko.com/en/api) supplies fiat conversion rates, 7-day token price history, and long-tail token prices through its Onchain API. Custom token pricing can use live GeckoTerminal data when available. SolSplit independently computes bill splits, atomic shares, fee comparisons, and finalized group settlement status.

| CoinGecko endpoint | Use |
| --- | --- |
| `/api/v3/simple/price` | Live prices for USDC, SOL, USDT, JUP, BONK, and PYTH in USD, VND, EUR, GBP, JPY, and SGD. |
| `/api/v3/coins/{id}/market_chart?vs_currency={fiat}&days=7` | 7-day price history for the volatility shield. |
| `/api/v3/onchain/simple/networks/solana/token_price/{mint}` | Live USD quote for a custom Solana mint. |
| `/api/v3/onchain/networks/solana/tokens/{mint}` | Token identity metadata. SolSplit uses the verified mint address as the label if metadata is unavailable. |

## Live API Endpoints

Base URL · [solsplit-solana.tranduybaocloud2026.workers.dev](https://solsplit-solana.tranduybaocloud2026.workers.dev)

| Method | Endpoint | Response |
| --- | --- | --- |
| GET | [`/health`](https://solsplit-solana.tranduybaocloud2026.workers.dev/health) | Service version, build commit, Solana network, and fail-closed status. |
| GET | [`/api/rates`](https://solsplit-solana.tranduybaocloud2026.workers.dev/api/rates) | Live CoinGecko token prices across six fiat currencies. |
| GET | `/api/token-rate?mint={solanaMint}` | Mainnet-verified mint metadata and live prices across six fiat currencies. |
| GET | `/api/split?title=Dinner&cur=VND&total=1000000&people=3&token=USDC&to={wallet}` | Exact atomic shares with per-member references, Solana Pay QR codes, and Blink links. |
| POST | `/api/verify-group` | Finalized settlement progress. Send `recipient`, `members` with `expectedAtomic` as decimal strings, and the SPL `mint` where applicable. `historyTruncated: true` indicates the lookup budget limited automatic discovery. |
| GET | [`/actions.json`](https://solsplit-solana.tranduybaocloud2026.workers.dev/actions.json) | Solana Actions manifest mapping `/api/actions/pay`. |
| GET | `/api/fx-history?token=SOL&cur=USD` | 7-day CoinGecko price history and volatility recommendation. |
| POST | `/api/simplify-group` | Minimum transfers for up to 16 active net balances. Larger groups use a subset-reduction heuristic. |
| GET / POST | `/api/actions/pay` | Action metadata and unsigned SOL or SPL payment transaction. |
| GET | `/api/actions/simulate` | Payment transaction simulation. |
| GET | `/api/receipt/{address}` | Finalized wallet receipt lookup. |

## Live Screenshots · 1440 × 900

| Screenshot | What to look for |
| --- | --- |
| ![SolSplit dashboard with a VND bill and USDC payment QR](screenshots/v61-01-dashboard.png) | **Group bill split.** Convert a VND bill to USDC and share a Solana Pay QR. |
| ![Custom BONK quote and atomic shares](screenshots/v61-02-live-engine.png) | **Any-SPL pricing.** Quote BONK and inspect the exact atomic shares. |
| ![SPL payment verification and group progress](screenshots/v61-03-onchain-proof.png) | **Mainnet verification.** Inspect SPL `TransferChecked` proof and finalized group progress. |

## Local Setup & Verification

| Command | Purpose |
| --- | --- |
| `npm ci` | Install dependencies. |
| `npm test` | Run the local suite covering split math, transaction encoding, and fail-closed behavior. **58/58 passing.** |
| `npm run dev` | Start the Worker locally with Wrangler. |
| `npm run test:live` | Run the separate live CoinGecko and Solana Mainnet suite. |
| `npm run test:all` | Run the local and live suites. |
| `npm run deploy` | Deploy a clean working tree to Cloudflare Workers with the Git commit tagged in the build. |

Use [`.env.example`](.env.example) as the template for local test configuration.

| Environment variable | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | Optional CoinGecko API key for live FX and token rates. |
| `COINGECKO_API_TIER` | CoinGecko provider tier (`pro`, `demo`, or `public`). |
| `SOLANA_MAINNET_RPC` | Mainnet RPC endpoint. Set `HELIUS_MAINNET_RPC` to use a dedicated Helius endpoint. |
| `SOLANA_DEVNET_RPC` | Optional Devnet RPC endpoint. |

## License

MIT, as declared in [`package.json`](package.json).
