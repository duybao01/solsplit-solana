/**
 * SolSplit v6.1 — Zero-Jargon Consumer Web UI.
 * Features live CoinGecko multi-currency FX, exact BigInt atomic-unit shares,
 * per-member Solana Pay QR & SPL TransferChecked Blinks, live Group Progress Tracker ("Paid X/Y"),
 * minimum-transfer trip debt simplifier, CoinGecko Attribution, and Ownership Disclosure.
 */

import { OWNERSHIP_DISCLOSURE } from "./rates.mjs";

export function renderSolSplitHtml(origin = "") {
  const safeOrigin = String(origin || "").replace(/\/$/, "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SolSplit v6.1 — Split Any Group Bill with Live CoinGecko FX &amp; Solana Pay</title>
  <style>
    :root {
      --bg: #fdfaf5;
      --card: #ffffff;
      --soft: #f5f0e8;
      --border: #e6dfd5;
      --text: #18181b;
      --muted: #64748b;
      --mint: #0d9488;
      --coral: #f97316;
      --cg: #4d7c0f;
      --purple: #7c3aed;
      --sky: #0284c7;
      --red: #dc2626;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background:
        radial-gradient(circle at 88% 0%, rgba(249,115,22,0.09) 0%, transparent 40%),
        radial-gradient(circle at 12% 10%, rgba(13,148,136,0.09) 0%, transparent 42%),
        var(--bg);
      color: var(--text);
      line-height: 1.5;
      font-variant-numeric: tabular-nums;
    }
    a { color: var(--mint); text-decoration: none; font-weight: 700; }
    a:hover { text-decoration: underline; }
    .wrap { max-width: 1100px; margin: 0 auto; padding: 22px 16px 56px; }
    .nav {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px;
      margin-bottom: 12px; background: #ffffff; border: 1px solid var(--border);
      border-radius: 20px; padding: 14px 18px; box-shadow: 0 4px 16px rgba(24,24,27,0.04);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .mark {
      width: 44px; height: 44px; border-radius: 14px;
      background: linear-gradient(135deg, #0d9488 0%, #f97316 100%);
      display: grid; place-items: center; font-weight: 900; color: #ffffff; font-size: 18px;
      box-shadow: 0 6px 16px rgba(13,148,136,0.22);
    }
    h1 { margin: 0; font-size: 21px; letter-spacing: -0.025em; color: #18181b; display: flex; align-items: center; gap: 8px; }
    .sub { color: var(--muted); font-size: 13px; }
    .cg-badge {
      display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px;
      background: #f7fee7; border: 1px solid #bef264;
      color: #365314; font-size: 12px; font-weight: 700;
    }
    .disclosure-bar {
      background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 14px;
      padding: 9px 14px; margin-bottom: 14px; font-size: 12px; color: #115e59;
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px;
    }
    .invite-banner {
      display: none; background: linear-gradient(135deg, #0f766e, #0d9488); color: #ffffff;
      border-radius: 16px; padding: 14px 18px; margin-bottom: 16px;
      justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
      box-shadow: 0 8px 20px rgba(13,148,136,0.22);
    }
    .presets { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    .preset {
      background: #ffffff; border: 1px solid var(--border); color: #27272a;
      border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
      box-shadow: 0 2px 6px rgba(24,24,27,0.03);
    }
    .preset:hover { border-color: var(--mint); background: #f0fdfa; color: #0f766e; }
    .layout { display: grid; grid-template-columns: 1.08fr 0.92fr; gap: 18px; align-items: start; }
    @media (max-width: 820px) { .layout { grid-template-columns: 1fr; } }
    .card {
      background: var(--card); border: 1px solid var(--border); border-radius: 22px; padding: 22px;
      box-shadow: 0 10px 28px rgba(24,24,27,0.05);
    }
    .card h2 { margin: 0 0 14px; font-size: 16px; color: #18181b; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .field { margin-bottom: 12px; }
    label { display: block; font-size: 12px; font-weight: 700; color: #52525b; margin-bottom: 5px; }
    input, select {
      width: 100%; background: #faf8f5; color: var(--text); border: 1px solid #d6cfc4;
      border-radius: 12px; padding: 10px 12px; font-size: 14px; outline: none;
    }
    input:focus, select:focus { border-color: var(--mint); background: #ffffff; box-shadow: 0 0 0 3px rgba(13,148,136,0.12); }
    .token-pills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
    .tok {
      background: #faf8f5; border: 1px solid var(--border); color: #27272a;
      border-radius: 12px; padding: 9px 8px; text-align: center; cursor: pointer; font-weight: 700; font-size: 13px;
    }
    .tok small { display: block; font-size: 11px; font-weight: 500; color: var(--muted); }
    .tok.active { border-color: var(--mint); background: #f0fdfa; color: #0f766e; box-shadow: 0 0 0 2px rgba(13,148,136,0.15); }
    .btn {
      width: 100%; border: 0; border-radius: 13px; padding: 12px 16px; font-weight: 800; font-size: 14px;
      cursor: pointer; background: linear-gradient(135deg, #0d9488, #0f766e); color: #ffffff;
      box-shadow: 0 4px 14px rgba(13,148,136,0.22);
    }
    .btn:hover { filter: brightness(1.06); }
    .btn.coral {
      background: linear-gradient(135deg, #f97316, #ea580c); color: #ffffff;
      box-shadow: 0 4px 14px rgba(249,115,22,0.24);
    }
    .btn.sec {
      background: #f5f0e8; color: #27272a; border: 1px solid #d6cfc4; margin-top: 8px; box-shadow: none;
    }
    .qr-box {
      background: #ffffff; border: 2px solid #e6dfd5; border-radius: 18px; padding: 14px; width: 224px; height: 224px;
      margin: 14px auto; display: grid; place-items: center;
      box-shadow: 0 6px 18px rgba(24,24,27,0.06);
    }
    .qr-box svg, .qr-box img { width: 100%; height: 100%; display: block; }
    .big-amt { text-align: center; font-size: 27px; font-weight: 900; color: #0f766e; letter-spacing: -0.025em; }
    .fiat-amt { text-align: center; font-size: 14px; color: #52525b; margin-top: 2px; font-weight: 600; }
    .savings {
      margin-top: 12px; padding: 12px 14px; border-radius: 14px;
      background: #f0fdfa; border: 1px solid #99f6e4; color: #115e59;
      font-size: 13px;
    }
    .tip {
      margin-top: 10px; padding: 10px 12px; border-radius: 12px;
      background: #fff7ed; border: 1px solid #fed7aa;
      font-size: 12.5px; color: #9a3412;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; word-break: break-all; }
    .check-card { margin-top: 18px; }
    .tx-row {
      display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
      padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13px;
    }
    .ok-pill { background: #ccfbf1; color: #0f766e; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; }
    .wait-pill { background: #fef3c7; color: #92400e; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; }
    .err-pill { background: #fee2e2; color: #991b1b; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; }
    .progress-bar-wrap {
      background: #f5f0e8; border-radius: 999px; height: 12px; overflow: hidden; margin: 10px 0 14px;
      border: 1px solid var(--border);
    }
    .progress-bar-fill {
      background: linear-gradient(90deg, #0d9488, #14b8a6); height: 100%; width: 0%; transition: width 0.3s ease;
    }
    .member-tabs { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-top: 8px; }
    .member-tab {
      background: #faf8f5; border: 1px solid var(--border); border-radius: 999px;
      padding: 4px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; color: #3f3f46;
    }
    .member-tab.active { background: #0f766e; color: #ffffff; border-color: #0f766e; }
    pre { background: #18181b; color: #e4e4e7; border: 1px solid #27272a; border-radius: 12px; padding: 12px; font-size: 12px; overflow-x: auto; max-height: 220px; }
    .footer {
      margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--border);
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="nav">
      <div class="brand">
        <div class="mark">S÷</div>
        <div>
          <h1>SolSplit <span class="ok-pill">v6.1</span></h1>
          <div class="sub">Split any group bill without crypto math — exact atomic shares, unique QR per friend &amp; live finalized progress</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <a class="cg-badge" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">
          Data provided by CoinGecko ↗
        </a>
        <button id="btn-connect-wallet" class="btn coral" style="width:auto;padding:8px 14px;font-size:12.5px">Connect Phantom / Solflare</button>
      </div>
    </div>

    <div class="disclosure-bar">
      <div><strong>Transparency Note:</strong> ${OWNERSHIP_DISCLOSURE}</div>
      <div><strong>Exact Settlement:</strong> Real SPL <code>TransferChecked</code> + unique reference per friend</div>
    </div>

    <div id="invite-banner" class="invite-banner">
      <div id="invite-text"></div>
      <span style="background:rgba(255,255,255,0.2);padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700">Live CoinGecko FX · Zero Bank Markup</span>
    </div>

    <div class="presets">
      <button class="preset" data-p='{"title":"Saigon Pho & Coffee","cur":"VND","total":1200000,"tip":0,"people":4,"token":"USDC"}'>Saigon Dinner · 1,200,000₫ ÷ 4</button>
      <button class="preset" data-p='{"title":"Bali Villa Weekend","cur":"USD","total":640,"tip":5,"people":4,"token":"SOL"}'>Bali Villa · $640 ÷ 4</button>
      <button class="preset" data-p='{"title":"Tokyo Ramen Run","cur":"JPY","total":4800,"tip":0,"people":3,"token":"USDC"}'>Tokyo Ramen · ¥4,800 ÷ 3</button>
      <button class="preset" data-p='{"title":"Remote Design Invoice","cur":"EUR","total":250,"tip":0,"people":1,"token":"USDC"}'>Client Invoice · €250</button>
    </div>

    <div class="layout">
      <!-- LEFT: SIMPLE BILL INPUTS -->
      <div class="card">
        <h2>1. Enter Your Bill (No Crypto Math Needed)</h2>
        <div class="field">
          <label>What is this bill for?</label>
          <input id="f-title" value="Saigon Pho & Coffee" maxlength="60" />
        </div>
        <div class="grid2">
          <div class="field">
            <label>Bill Currency</label>
            <select id="f-cur">
              <option value="VND">VND (₫ Vietnamese Dong)</option>
              <option value="USD">USD ($ US Dollar)</option>
              <option value="EUR">EUR (€ Euro)</option>
              <option value="GBP">GBP (£ British Pound)</option>
              <option value="JPY">JPY (¥ Japanese Yen)</option>
              <option value="SGD">SGD (S$ Singapore Dollar)</option>
            </select>
          </div>
          <div class="field">
            <label>Total Amount</label>
            <input id="f-total" type="number" value="1200000" min="0.01" step="any" />
          </div>
        </div>
        <div class="grid2">
          <div class="field">
            <label>Split Between (People)</label>
            <input id="f-people" type="number" value="4" min="1" max="50" />
          </div>
          <div class="field">
            <label>Optional Tip (%)</label>
            <input id="f-tip" type="number" value="0" min="0" max="50" />
          </div>
        </div>

        <label>Choose Solana Token to Receive</label>
        <div class="token-pills" id="token-pills">
          <button class="tok active" data-tok="USDC">USDC<small>Stable $1</small></button>
          <button class="tok" data-tok="SOL">SOL<small>Native</small></button>
          <button class="tok" data-tok="USDT">USDT<small>Stable $1</small></button>
          <button class="tok" data-tok="JUP">JUP<small>Jupiter</small></button>
          <button class="tok" data-tok="BONK">BONK<small>Community</small></button>
          <button class="tok" data-tok="PYTH">PYTH<small>Oracle</small></button>
          <button class="tok" data-tok="CUSTOM">Custom Solana Token<small>Paste mint</small></button>
        </div>
        <div class="field" id="custom-mint-wrap" style="display:none">
          <label for="f-custom-mint">Solana token mint address</label>
          <input id="f-custom-mint" class="mono" placeholder="Paste token address" autocomplete="off" />
        </div>

        <div class="field">
          <label>Your Solana Wallet Address (Who Gets Paid)</label>
          <input id="f-to" class="mono" placeholder="Paste your Phantom / Solflare Solana address" />
        </div>

        <button id="btn-demo-wallet" type="button" class="preset">Try Demo Wallet</button>
        <button id="btn-calc" class="btn">Update Live CoinGecko QR &amp; Group Shares</button>
      </div>

      <!-- RIGHT: INSTANT SOLANA PAY QR & BLINK RECEIPT -->
      <div class="card">
        <h2>2. Pick a Friend's Share to Scan or Send</h2>
        <div id="member-tabs" class="member-tabs"></div>
        <div id="out-big" class="big-amt"></div>
        <div id="out-fiat" class="fiat-amt">Enter or connect your Solana wallet above to generate payment QRs</div>
        <div id="out-qr" class="qr-box"></div>
        <div id="out-remainder" class="sub" style="text-align:center;margin-bottom:8px"></div>
        <div id="out-tip" class="tip"></div>
        <div id="out-fx7d" class="tip" style="border-color:#d8b4fe;background:#faf5ff;color:#6b21a8"></div>
        <div id="out-savings" class="savings"></div>

        <button id="btn-copy" disabled class="btn coral" style="margin-top:12px">Copy Shareable Group Bill Link</button>
        <button id="btn-blink" disabled class="btn sec">Verify Real Solana Mainnet Payment TX</button>
        <div id="out-links" style="margin-top:10px;text-align:center;font-size:12px"></div>
        <div id="out-sim" style="margin-top:10px"></div>
      </div>
    </div>

    <!-- LIVE GROUP PAYMENT PROGRESS TRACKER -->
    <div class="card check-card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <h2 style="margin:0">3. Group Payment Progress Tracker (Finalized On-Chain Check)</h2>
        <span id="grp-progress-badge" class="wait-pill">Paid 0/0</span>
      </div>
      <div class="sub" style="margin-top:4px">
        Each friend gets a unique Solana Pay payment tag so SolSplit automatically verifies who has paid on Solana Mainnet (duplicate receipts are rejected).
      </div>
      <div class="progress-bar-wrap"><div id="grp-progress-fill" class="progress-bar-fill"></div></div>
      <button id="btn-verify-group" disabled class="btn" style="width:auto;margin-bottom:10px">Refresh Finalized Payment Progress</button>
      <div id="grp-members-list" class="sub">Create a split above to inspect per-friend payment status.</div>
    </div>

    <!-- GROUP TRIP DEBT SIMPLIFIER -->
    <div class="card check-card">
      <h2>4. Multi-Payer Group Trip Debt Simplifier (Minimum Transfers)</h2>
      <div class="sub" style="margin-bottom:10px">When multiple friends pay different expenses on a trip, SolSplit computes the fewest transfers needed to settle everyone evenly.</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:10px">
        <div><label>Alice Paid</label><input id="g-p1" type="number" value="120" /><input id="g-w1" class="mono" aria-label="Alice Solana wallet (optional)" placeholder="Optional Solana wallet" /></div>
        <div><label>Bob Paid</label><input id="g-p2" type="number" value="45" /><input id="g-w2" class="mono" aria-label="Bob Solana wallet (optional)" placeholder="Optional Solana wallet" /></div>
        <div><label>Carol Paid</label><input id="g-p3" type="number" value="0" /><input id="g-w3" class="mono" aria-label="Carol Solana wallet (optional)" placeholder="Optional Solana wallet" /></div>
        <div><label>Dave Paid</label><input id="g-p4" type="number" value="15" /><input id="g-w4" class="mono" aria-label="Dave Solana wallet (optional)" placeholder="Optional Solana wallet" /></div>
      </div>
      <button id="btn-simplify" class="btn" style="width:auto">Compute Minimum Transfers</button>
      <div id="grp-out" class="sub" style="margin-top:10px">Click to compute the optimal minimum-transfer settlement plan.</div>
    </div>

    <!-- BOTTOM: PLAIN-ENGLISH WALLET RECEIPT CHECKER -->
    <div class="card check-card">
      <h2>5. Recent Wallet Receipts (Finalized Solana Mainnet)</h2>
      <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:10px">
        <input id="chk-addr" class="mono" style="flex:1;min-width:240px" placeholder="Solana wallet address" />
        <button id="btn-chk" class="btn" style="width:auto">Check Recent Payments</button>
      </div>
      <div id="chk-out" class="sub">Click to check the latest finalized Solana transactions for this wallet.</div>
    </div>

    <div class="footer">
      <div><b>SolSplit v6.1</b> · ${OWNERSHIP_DISCLOSURE} · Solana Actions: <a href="/actions.json" target="_blank">/actions.json</a></div>
      <div>Live crypto &amp; FX <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data provided by CoinGecko</a> · Finalized settlement verification via Solana Mainnet RPC</div>
    </div>
  </div>

<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let selectedToken = "USDC";
let selectedMemberIndex = 1;
let currentSplit = null;
let latestShareUrl = "";
let splitReqId = 0;
let simReqId = 0;
let verifyReqId = 0;
let simplifyReqId = 0;
let lastSplitFormKey = null;
let lastSplitLock = null;
let invite = null;
let inviteForm = "";
const walletPrompt = "Enter or connect your Solana wallet above to generate payment QRs";
const lockFields = ["baseMemberAtomic", "rem", "totalAtomic", "priceInFiat"];

const qs = new URLSearchParams(location.search);
if (qs.has("bill")) {
  try {
    const raw = qs.get("bill").replaceAll("-", "+").replaceAll("_", "/");
    const b = JSON.parse(new TextDecoder("utf-8").decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))));
    if (!b || typeof b !== "object" || !b.to) throw new Error("Invite is missing a wallet");
    $("f-title").value = b.t ?? "";
    $("f-cur").value = String(b.c ?? "").toUpperCase();
    $("f-total").value = b.a ?? "";
    $("f-tip").value = b.tip ?? "";
    $("f-people").value = b.n ?? "";
    selectedToken = String(b.tok ?? "").toUpperCase();
    if (b.cm) $("f-custom-mint").value = b.cm;
    $("f-to").value = b.to;
    invite = b;
    inviteForm = readSplitForm().toString();
    $("invite-banner").style.display = "flex";
    $("invite-text").innerHTML = "<strong>Shared Bill Invite:</strong> &ldquo;" + esc(b.t || "Group Bill") + "&rdquo; · Pick your share.";
  } catch {
    $("out-fiat").textContent = "This bill invite is invalid. Check the link or enter a wallet to start a new bill.";
  }
} else {
  for (const field of ["title", "cur", "total", "tip", "people", "to"]) {
    if (qs.has(field)) $("f-" + field).value = qs.get(field);
  }
  if (qs.has("cur")) $("f-cur").value = qs.get("cur").toUpperCase();
  if (qs.has("token")) selectedToken = qs.get("token").toUpperCase();
  if (qs.has("customMint")) { selectedToken = "CUSTOM"; $("f-custom-mint").value = qs.get("customMint"); }
  if (qs.has("billId")) {
    invite = Object.fromEntries(qs);
    inviteForm = readSplitForm().toString();
  }
}

function readSplitForm() {
  const params = new URLSearchParams({
    title: $("f-title").value.trim() || "Bill Split",
    cur: $("f-cur").value,
    total: String($("f-total").value).trim(),
    tip: String($("f-tip").value).trim() || "0",
    people: String($("f-people").value).trim(),
    token: selectedToken,
    to: $("f-to").value.trim(),
    qr: "lazy",
  });
  if (selectedToken === "CUSTOM") params.set("customMint", $("f-custom-mint").value.trim());
  return params;
}

function syncTokenPills() {
  document.querySelectorAll(".tok").forEach((b) => b.classList.toggle("active", b.dataset.tok === selectedToken));
  $("custom-mint-wrap").style.display = selectedToken === "CUSTOM" ? "block" : "none";
}
syncTokenPills();

document.querySelectorAll(".tok").forEach((b) => {
  b.addEventListener("click", () => { selectedToken = b.dataset.tok; syncTokenPills(); updateSplit(); });
});
$("f-custom-mint").addEventListener("change", updateSplit);

document.querySelectorAll(".preset[data-p]").forEach((p) => {
  p.addEventListener("click", () => {
    const cfg = JSON.parse(p.dataset.p);
    $("f-title").value = cfg.title;
    if ($("f-cur").value !== cfg.cur) invalidateSimplification();
    $("f-cur").value = cfg.cur;
    $("f-total").value = cfg.total;
    $("f-tip").value = cfg.tip;
    $("f-people").value = cfg.people;
    selectedToken = cfg.token;
    selectedMemberIndex = 1;
    syncTokenPills();
    updateSplit();
  });
});

function selectMember(index) {
  if (index === selectedMemberIndex) return;
  selectedMemberIndex = index;
  simReqId++;
  $("out-sim").innerHTML = "";
  renderSelectedMember();
}

function renderSelectedMember() {
  if (!currentSplit || !currentSplit.members?.length) return;
  const d = currentSplit;
  const m = d.members.find((x) => x.memberIndex === selectedMemberIndex) || d.members[0];
  selectedMemberIndex = m.memberIndex;

  const tabs = $("member-tabs");
  if (d.members.length > 12) {
    tabs.innerHTML = '<label for="member-select">Pick a share</label><select id="member-select">' +
      d.members.map((x) => '<option value="' + x.memberIndex + '"' +
        (x.memberIndex === selectedMemberIndex ? " selected" : "") + '>' + esc(x.label) + '</option>').join("") + '</select>';
    $("member-select").addEventListener("change", (event) => {
      selectMember(Number(event.target.value));
      $("member-select").focus();
    });
  } else {
    tabs.innerHTML = d.members.map((x) =>
      '<button class="member-tab ' + (x.memberIndex === selectedMemberIndex ? "active" : "") + '" data-midx="' + x.memberIndex + '">' + esc(x.label) + '</button>'
    ).join("");
    tabs.querySelectorAll(".member-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectMember(Number(btn.getAttribute("data-midx")));
      });
    });
  }

  $("out-big").textContent = m.amountToken + " " + d.token.symbol + " (" + m.label + ")";
  $("out-fiat").textContent =
    d.currency.symbol + m.fiatAmount.toLocaleString("en-US") + " " + d.currency.code +
    " · Total " + d.split.totalToken + " " + d.token.symbol + " ÷ " + d.split.peopleCount;
  $("out-qr").innerHTML = m.qrSvg || '<img src="' + esc(m.qrSvgUrl) + '" alt="Solana Pay QR for ' + esc(m.label) + '" />';
  $("out-remainder").textContent = m.amountAtomic + " atomic units · Ref " + m.reference + " · " + d.split.remainderDisclosure;
  $("out-links").innerHTML =
    '<a href="' + esc(m.dialToPreview) + '" target="_blank" rel="noopener">Open ' + esc(m.label) + ' Blink →</a> · ' +
    '<a href="' + esc(m.solanaPayUri) + '">Open in Wallet</a>';
}

function renderGroupProgress(statusMap = new Map(), historyTruncated = false) {
  if (!currentSplit) return;
  const d = currentSplit;
  const total = d.members.length;
  let paid = 0;
  const rows = d.members.map((m) => {
    const st = statusMap.get(m.memberIndex);
    const isPaid = st?.status === "PAID";
    if (isPaid) paid += 1;
    return '<div class="tx-row">' +
      '<span><b>' + esc(m.label) + '</b> · ' + esc(m.amountToken) + ' ' + esc(d.token.symbol) + ' (' + esc(d.currency.symbol) + m.fiatAmount.toLocaleString("en-US") + ')</span>' +
      '<span class="mono sub">Ref: ' + esc(m.reference.slice(0, 10)) + '…</span>' +
      (isPaid
        ? '<span class="ok-pill">PAID ✓</span><a href="' + esc(st.settlement.explorerUrl) + '" target="_blank" rel="noopener">Receipt →</a>'
        : '<span class="wait-pill">WAITING</span>') +
      '</div>';
  });
  const pct = total > 0 ? Math.round((paid / total) * 100) : 0;
  if (historyTruncated) rows.push('<p class="sub">The RPC request limit prevented checking all recent transactions.</p>');
  $("grp-progress-badge").textContent = "Paid " + paid + "/" + total;
  $("grp-progress-badge").className = paid === total && total > 0 ? "ok-pill" : "wait-pill";
  $("grp-progress-fill").style.width = pct + "%";
  $("grp-members-list").innerHTML = rows.join("");
}

async function verifyGroupProgress() {
  if (!currentSplit) return;
  const d = currentSplit;
  const requestedBillId = d.billId;
  const requestId = ++verifyReqId;
  const isCurrent = () => requestId === verifyReqId && currentSplit?.billId === requestedBillId;
  $("btn-verify-group").disabled = true;
  $("grp-members-list").textContent = "Checking Solana Mainnet finalized receipts...";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch("/api/verify-group", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        billId: d.billId,
        recipient: d.payment.recipient,
        mint: d.token.mint,
        decimals: d.token.decimals,
        members: d.members.map((m) => ({
          memberIndex: m.memberIndex,
          label: m.label,
          reference: m.reference,
          expectedAtomic: m.amountAtomic,
        })),
      }),
    });
    const out = await res.json();
    if (!isCurrent()) return;
    if (!res.ok || out.error) throw new Error(out.error || "Could not verify bill");
    const map = new Map((out.members || []).map((m) => [m.memberIndex, m]));
    renderGroupProgress(map, out.historyTruncated);
  } catch (e) {
    if (isCurrent()) {
      const message = controller.signal.aborted ? "Request timed out after 15 seconds. Try again." : e.message;
      $("grp-members-list").innerHTML = '<div class="err-pill">Verification unavailable: ' + esc(message) + '</div>';
    }
  } finally {
    clearTimeout(timeout);
    if (isCurrent()) $("btn-verify-group").disabled = false;
  }
}

function resetSplit() {
  splitReqId++;
  simReqId++;
  verifyReqId++;
  currentSplit = null;
  latestShareUrl = "";
  for (const id of ["out-big", "out-fiat", "out-qr", "out-remainder", "out-tip", "out-fx7d", "out-savings", "out-links", "out-sim", "member-tabs"]) {
    $(id).innerHTML = "";
  }
  $("grp-progress-badge").textContent = "Paid 0/0";
  $("grp-progress-badge").className = "wait-pill";
  $("grp-progress-fill").style.width = "0%";
  $("grp-members-list").textContent = "Create a split above to inspect per-friend payment status.";
  for (const id of ["btn-copy", "btn-blink", "btn-verify-group"]) $(id).disabled = true;
}

function clearSplitIdentity() {
  lastSplitFormKey = null;
  lastSplitLock = null;
}

async function updateSplit() {
  const params = readSplitForm();
  const formKey = params.toString();
  if (formKey !== inviteForm) invite = null;
  if (formKey !== lastSplitFormKey) clearSplitIdentity();
  resetSplit();
  const requestId = splitReqId;
  $("chk-addr").value = params.get("to");
  if (!params.get("to")) {
    $("out-fiat").textContent = walletPrompt;
    return;
  }
  const total = Number(params.get("total"));
  const people = Number(params.get("people"));
  if (!Number.isFinite(total) || total <= 0) {
    $("out-fiat").textContent = "Enter a positive bill total.";
    return;
  }
  if (!Number.isInteger(people) || people < 1 || people > 50) {
    $("out-fiat").textContent = "Enter a group size from 1 to 50.";
    return;
  }
  const lock = lastSplitLock ?? invite;
  if (lock) {
    if (lock.billId != null) params.set("billId", lock.billId);
    for (const key of lockFields) {
      if (Object.hasOwn(lock, key)) params.set(key, lock[key]);
    }
  }
  $("out-fiat").textContent = "Preparing payment shares…";
  try {
    const r = await fetch("/api/split?" + params.toString());
    const d = await r.json();
    if (requestId !== splitReqId) return;
    if (!r.ok || d.error) throw new Error(d.error || "Could not calculate split");
    lastSplitFormKey = formKey;
    lastSplitLock = d.billLock;
    currentSplit = d;
    latestShareUrl = d.payment.shareUrl;
    for (const id of ["btn-copy", "btn-blink", "btn-verify-group"]) $(id).disabled = false;

    renderSelectedMember();
    renderGroupProgress();

    const chgTxt = d.token.change24hPct != null ? ((d.token.change24hPct >= 0 ? "+" : "") + d.token.change24hPct + "%") : "n/a";
    $("out-tip").innerHTML = "<b>" + esc(d.token.name) + "</b>: " + esc(d.token.beginnerTip) +
      " (CoinGecko quote: " + esc(d.currency.symbol) + Number(d.token.priceInFiat).toLocaleString("en-US") + " · 24h: " + chgTxt + ")";
    const savings = d.savings;
    const rent = savings.ataCreationRentSol > 0
      ? "<br/>If the recipient needs a token account, the first payment adds one-time refundable rent of <b>" +
        savings.ataCreationRentSol + " SOL (~$" + savings.ataCreationRentUsd.toFixed(5) + ")</b>. " +
        "Estimated first-payment cost including rent: <b>~$" +
        (savings.solanaFeeUsdPerPerson + savings.ataCreationRentUsd).toFixed(5) + "</b>."
      : d.token.mint && savings.ataCreationRentSol == null
        ? "<br/>Refundable token account rent is queried live on-chain at signing time."
        : "";
    $("out-savings").innerHTML =
      "<b>Why settle on Solana?</b><br/>" +
      "Estimated bank/card FX markup: <b>~$" + savings.traditionalFeeUsdPerPerson.toFixed(2) + "/person</b> vs Solana base fee <b>~$" + savings.solanaFeeUsdPerPerson.toFixed(5) + "</b><br/>" +
      "Estimated savings before any token account rent: <b>~$" + savings.perPersonSavingsUsd.toFixed(2) + " on your share</b> (<b>~$" + savings.groupSavingsUsd.toFixed(2) + "</b> across all " + d.split.peopleCount + " people)." +
      rent;
    loadFxHistory(requestId);
  } catch (e) {
    if (requestId !== splitReqId) return;
    resetSplit();
    $("out-big").textContent = "Unable to Calculate Split";
    $("out-fiat").textContent = e.message;
  }
}

async function loadFxHistory(requestId) {
  try {
    const r = await fetch("/api/fx-history?token=" + encodeURIComponent(selectedToken) + "&cur=" + encodeURIComponent($("f-cur").value));
    const fx = await r.json();
    if (requestId !== splitReqId) return;
    if (!r.ok || fx.error) throw new Error(fx.error || "Chart unavailable");
    const pts = fx.points || [];
    let svg = "";
    if (pts.length >= 2) {
      const min = Math.min(...pts), max = Math.max(...pts), span = Math.max(1e-9, max - min);
      const poly = pts.map((v, i) => ((i / (pts.length - 1)) * 220).toFixed(1) + "," + (28 - ((v - min) / span) * 24).toFixed(1)).join(" ");
      svg = '<svg viewBox="0 0 220 32" style="width:100%;max-width:220px;height:32px;display:block;margin-top:6px"><polyline fill="none" stroke="#0d9488" stroke-width="2" points="' + poly + '"/></svg>';
    }
    $("out-fx7d").innerHTML = "<b>7D CoinGecko FX Volatility Shield (" + esc(fx.volatilityTier) + "):</b> " + esc(fx.recommendation) + svg;
  } catch (e) {
    if (requestId !== splitReqId) return;
    $("out-fx7d").textContent = "7D CoinGecko FX history temporarily unavailable (" + (e?.message || "retry later") + ").";
  }
}

$("btn-connect-wallet").addEventListener("click", async () => {
  const provider = window.phantom?.solana?.isPhantom ? window.phantom.solana : window.solflare?.isSolflare ? window.solflare : window.solana;
  if (!provider) { alert("No Phantom / Solflare wallet detected in browser — you can still scan the Solana Pay QR on mobile!"); return; }
  try {
    const resp = await provider.connect();
    const pk = resp.publicKey.toString();
    $("btn-connect-wallet").textContent = "Wallet: " + pk.slice(0, 4) + "..." + pk.slice(-4);
    $("f-to").value = pk;
    $("chk-addr").value = pk;
    updateSplit();
  } catch (e) { alert("Wallet connect cancelled: " + (e?.message || e)); }
});

function invalidateSimplification() {
  simplifyReqId++;
  $("grp-out").innerHTML = "";
}

for (const id of ["g-p1", "g-p2", "g-p3", "g-p4", "g-w1", "g-w2", "g-w3", "g-w4"]) {
  $(id).addEventListener("input", invalidateSimplification);
}

$("btn-simplify").addEventListener("click", async () => {
  invalidateSimplification();
  const reqId = simplifyReqId;
  const entries = ["Alice", "Bob", "Carol", "Dave"].map((name, index) => ({
    name,
    paidFiat: $("g-p" + (index + 1)).value || "0",
    wallet: $("g-w" + (index + 1)).value.trim(),
  }));
  let d;
  try {
    const r = await fetch("/api/simplify-group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries, currency: $("f-cur").value }),
    });
    d = await r.json();
    if (reqId !== simplifyReqId) return;
    if (!r.ok || d.error) throw new Error(d.error || "Could not simplify group debts");
  } catch (e) {
    if (reqId === simplifyReqId) $("grp-out").textContent = e.message;
    return;
  }
  $("grp-out").innerHTML =
    "<div style='margin-bottom:6px'><b>Fair Share:</b> " + d.fairShareFiat.toLocaleString("en-US") + " " + esc(d.currency) + " each · <b>Only " + d.transfers.length + " transfers needed</b> (saved " + d.transfersSavedVsNaive + " redundant transfers)</div>" +
    d.transfers.map((t, idx) =>
      '<div class="tx-row"><span><b>' + esc(t.from) + '</b> → <b>' + esc(t.to) + '</b></span><span class="ok-pill">' + t.amountFiat.toLocaleString("en-US") + ' ' + esc(t.currency) + '</span>' +
      '<button class="preset" style="padding:4px 9px;font-size:11px" data-leg-idx="' + idx + '">Load QR &amp; Blink</button></div>'
    ).join("");
  $("grp-out").querySelectorAll("button[data-leg-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (reqId !== simplifyReqId) return;
      const t = d.transfers[Number(btn.getAttribute("data-leg-idx"))];
      if (!t) return;
      $("f-title").value = t.from + " -> " + t.to + " (Group Settle)";
      if ($("f-cur").value !== t.currency) invalidateSimplification();
      $("f-cur").value = t.currency;
      $("f-total").value = t.amountFiat;
      $("f-tip").value = 0;
      $("f-people").value = 1;
      $("f-to").value = t.toWallet || "";
      invite = null;
      selectedMemberIndex = 1;
      updateSplit();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
});

$("btn-calc").addEventListener("click", updateSplit);
$("btn-demo-wallet").addEventListener("click", () => {
  invite = null;
  $("f-to").value = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
  updateSplit();
});
for (const id of ["f-title", "f-cur", "f-total", "f-tip", "f-people", "f-to"]) {
  $(id).addEventListener("input", () => {
    clearSplitIdentity();
    invite = null;
    if (id === "f-cur") invalidateSimplification();
    resetSplit();
    $("out-fiat").textContent = $("f-to").value.trim() ? "Update the split to generate payment shares." : walletPrompt;
  });
}
$("btn-verify-group").addEventListener("click", verifyGroupProgress);
$("btn-copy").addEventListener("click", async () => {
  if (!latestShareUrl) return;
  try {
    await navigator.clipboard.writeText(latestShareUrl);
    $("btn-copy").textContent = "Copied Link! Send to Friends ✓";
    setTimeout(() => ($("btn-copy").textContent = "Copy Shareable Group Bill Link"), 2000);
  } catch {
    prompt("Copy this payment link:", latestShareUrl);
  }
});

$("btn-blink").addEventListener("click", async () => {
  const requestId = ++simReqId;
  if (!currentSplit) return;
  const memberIndex = selectedMemberIndex;
  const m = currentSplit.members.find((x) => x.memberIndex === memberIndex) || currentSplit.members[0];
  const query = new URL(m.blinkActionUrl).search;
  $("out-sim").innerHTML = "<pre>Compiling real Solana Mainnet transaction and verifying via simulateTransaction...</pre>";
  let label = "MAINNET SIMULATION FAILED";
  let color = "var(--red)";
  let response;
  let details;
  try {
    response = await fetch("/api/actions/simulate" + query);
    const d = await response.json();
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      throw new Error("Expected a JSON object from the simulation endpoint");
    }
    if (!response.ok) {
      throw new Error(typeof d.error === "string" ? d.error : "Simulation endpoint returned an error");
    }
    if (d.ok === true) {
      label = "MAINNET SIMULATION PASS (err: null)";
      color = "var(--cg)";
    } else if (d.simulationStatus === "WIRE_VERIFIED_SAMPLE_PAYER_UNFUNDED") {
      label = "WIRE VERIFIED (Sample payer may lack funds or a token account)";
      color = "#92400e";
    }
    details = JSON.stringify(d, null, 2);
  } catch (error) {
    const status = response && !response.ok ? "HTTP " + response.status + " · " : "";
    details = status + (error?.message || String(error));
  }
  if (requestId !== simReqId || memberIndex !== selectedMemberIndex) return;
  $("out-sim").innerHTML = '<strong role="status" style="color:' + color + '">' + label + "</strong><pre>" +
    esc(details) + "</pre>";
});

$("btn-chk").addEventListener("click", async () => {
  const addr = $("chk-addr").value.trim();
  $("btn-chk").disabled = true;
  $("chk-out").textContent = "Checking Solana Mainnet finalized receipts...";
  try {
    const res = await fetch("/api/receipt/" + encodeURIComponent(addr));
    const d = await res.json();
    if (!res.ok || d.error) throw new Error(d.error || "HTTP " + res.status);
    $("chk-out").innerHTML =
      "<div style='margin-bottom:8px'><b>Wallet Balance:</b> " + d.solBalance + " SOL (Finalized Slot #" + esc(d.slot) + ")</div>" +
      (d.recentTransactions.length
        ? d.recentTransactions.map((tx) =>
            '<div class="tx-row"><span class="mono">' + esc(tx.signature.slice(0, 18)) + '...</span><span>' + esc(tx.blockTimeIso || "recent") + '</span><span class="ok-pill">' + esc(tx.status) + '</span><a href="' + esc(tx.explorerUrl) + '" target="_blank" rel="noopener">Solscan →</a></div>'
          ).join("")
        : "<div class='sub'>No recent finalized transactions found yet for this wallet.</div>");
  } catch (e) {
    $("chk-out").textContent = "Receipt check unavailable: " + e.message;
  } finally {
    $("btn-chk").disabled = false;
  }
});

if ($("f-to").value.trim()) updateSplit();
</script>
</body>
</html>`;
}
