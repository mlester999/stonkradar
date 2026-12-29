# stonkradar

**StonkRadar helps you see what a Stonk.fun reward could be worth before you trade.** Track new launches, compare estimated net returns on a $25 SOL trade and see confirmed vault payouts in USDC equivalents. No wallet is needed to use the scanner.

![StonkRadar scanner with new launches, profit estimates and a selected vault](docs/dashboard.png)

*Example from a live session. Numbers change with the market. Even the highest-ranked coin can show an estimated loss.*

## Start the app

Keep the folder together. On an Apple Silicon Mac with macOS 13 or later, Python 3.9+ and Node.js 22+, open **StonkRadar.app** or **Start StonkRadar.command**. The local launcher is ad hoc signed. You can also start the server from this directory in a terminal.

```sh
python3 -B serve.py --open
```

Open [127.0.0.1:8788](http://127.0.0.1:8788/). Use a browser with a Solana wallet extension if you want to connect. Leave the server and tab running, and keep the computer awake. Control-C in the server terminal stops monitoring. No package installation is required to run the included bundles.

## First five clicks

1. Open **How to use**. Simulate a deposit, change the number of qualifying holders and open a sample alert. The entire tour is practice.
2. Start with **$4+**. Each row shows market cap, eligible holders, total pot and estimated net. The default sort puts confirmed two-way quotes first and orders them by estimated net. A red amount means the estimated reward falls short of costs.
3. Try **Low cap → Awaiting deposit**. The default cap is $5,000. This view includes pots of $4 or more that still have less than $5 funded. **Funded now** finds vaults already at or above $5. Use the sliders to change the cap or limit the eligible holder count. A small market can be expensive or impossible to exit.
4. Pick a coin. Check the mint, estimated share and break-even pot. **Vault history** shows gross payments across all recipients. USDC equivalents use reported payout prices when available, otherwise current prices. The actual reward can be a different asset.
5. Choose **Alert at $4**. Set a watch level, enable the $5 follow-up or restrict notifications to positive funded estimates. Optionally turn on new-launch alerts and browser notifications. Tap a coin image or alert to open that mint. The bell reopens recent alerts.

## What the scanner knows

The yellow part of a pot is funded. Purple is uncollected. **$5 just funded** means a new deposit crossed the watch line. A payout may follow shortly. **Payout confirmed** means at least one holder payment is visible on Solana. It does not establish that your wallet got paid.

The $5 watch line cannot predict the eligibility snapshot. A buy seconds before a transfer can miss the snapshot. No trade, payout, timing advantage or profit is guaranteed. Read [Stonk.fun’s reward conditions](https://stonkfun.xyz/rewards-disclaimer).

The board keeps its $25 comparison even if you edit the detail simulator. For each supported near-target market, the scanner groups token accounts by owner, excludes pool inventory and estimates the share held by wallets worth at least $20. With a connected wallet, the estimate accounts for your existing holdings.

- Extra reward is the estimated increase in your eligible share times 97.5% of the pot. The remaining 2.5% models operating costs.
- Net is extra reward minus the higher of the pool fee floor and the estimated round-trip loss from two Jupiter quotes, less 0.00003 SOL in network costs and your selected extras.
- The displayed pot can include pending fees. Positive alerts and automatic entry require the funded portion alone to cover costs. **Pool est.** uses current pool reserves and fees while quotes rotate. It excludes the cost of converting SOL to the paired asset and cannot verify an exit. An estimate marked **≤** is a fee-only ceiling without a verified exit. Quoting, holder scans and asset prices can be delayed.
- Quotes model current liquidity. They cannot predict price moves, fees on failed transactions, new holders, swap results, reward conversion costs or the actual allocation. Add extra costs under **Edit costs**. Order review includes wallet-specific account funding. If the sale alone needs a new USDC account, the profit check also deducts the SOL needed to open it. The app stops if the simulated funding exceeds the amount reviewed for either swap.

## Wallets and optional trades

**Trading starts off.** Manual trade opens the exact mint on Stonk.fun. Connecting exposes a public account for balance estimates. No connection grants spending permission. Never enter a seed phrase or private key. Phantom, OKX, Backpack and other Solana Wallet Standard providers can appear in the picker. Signing and silent reconnection depend on the provider.

For a one-time order, pick **Auto trade** on a specific coin. Review the mint, SOL amount, exact coin amount and proceeds floor before approving in a compatible wallet. The app uses mainnet. Review and signing take time.

| Mode | What a separate approval permits |
| --- | --- |
| Buy only | One buy of up to $25 worth of SOL at review, plus account funding and fees. A fresh confirmed deposit must cross $5 from below after approval. The funded net, quote, current balance, cap and holder limits are checked again. |
| Sell holdings | One sale for SOL of the whole approved balance of this mint, including prior holdings, after a verified separate reward reaches this wallet. |
| Buy + sell | Both exact transactions in a single short session. The reward must be verified in a later slot after the buy confirms. The separate reward stays in the wallet. |

The browser watches for at most 55 seconds from message preparation, and [Solana block expiry](https://solana.com/developers/cookbook/transactions/confirmation) can end the window sooner. It never renews or resubmits automatically. Timing checks run in the browser. An approved signature could be valid on-chain until its blockhash expires. Cancelling, reloading, disconnecting or closing the page discards unsent approvals. A transaction already sent can still settle.

If a wallet cannot simulate the future sale, decline and review the legs separately. A changed balance, unsupported route, missing or same-asset reward, network delay, expired approval or failed minimum-output check can leave the coin unsold. Check the wallet after any stop or timeout. The exact balance is fixed at approval. Consolidation supports up to five nonzero accounts of that mint with ordinary, undelegated ownership.

## Coverage and privacy

The loopback server merges confirmed [Solana launch logs](https://solana.com/developers/docs/rpc/websocket/logssubscribe) with [Stonk.fun feeds](https://stonkfun.xyz/developers). Up to 70 recent launches and 130 prioritized trading-fee markets are displayed. You can search by full mint and star up to 25 coins. The scanner supports 0.3% and 1% trading-fee rewards on verified curves and supported graduated pools. Graduated pots use funded balances only. Standard and transfer-tax launches have different rules.

Coverage is bounded. Public RPC and API limits, indexing delays, background browser throttling and sleep can delay or prevent updates. Stale readings leave the rankings. If Jupiter is unavailable, Stonk.fun prices can still support estimates. Unverified quotes cannot arm a buy. The scanner budgets 22 background calls per minute across [Jupiter’s keyless APIs](https://developers.jup.ag/docs/portal/rate-limits) to leave room for order review. Repeated reviews, other apps or multiple scanner processes can still reach the limit. The scanner uses anonymous [Jupiter Swap V2](https://developers.jup.ag/docs/swap/migration) orders to compare routes. These indicative quotes can include an aggregator fee. Wallet review uses V2 Build for exact swap instructions, checks account ownership and verifies the approved amounts independently. The final profit check uses the higher of the estimated and reviewed costs.

Only one local tab can control a connected wallet. The tab stores the provider name and last activity time in session storage to request silent reconnection after refresh. Inactivity signs you out after 24 hours. Market updates do not reset the timer. The app keeps your selected account and balance in memory. Orders never reconnect. The extension controls its own permissions separately. Display preferences, the first-run flag and wallet permissions can have different lifetimes. The watchlist, alert history and scanner settings are shared by local tabs and reset on server restart.

Public market requests go to Solana, Stonk.fun and Jupiter. Token images can contact the listed image hosts. Ordinary comparison quotes omit the wallet address. Order review shares the public account with quote and RPC providers. Confirmed transactions are public. This is an independent tool, unaffiliated with Stonk.fun or the wallets.

## Build and verify

```sh
npm ci --ignore-scripts
npm run build
npm test
STONK_LIVE_TEST=1 python3 -B -m unittest discover
```

The final command adds a live, read-only Solana check. The order tests use synthetic balances and events and have no network broadcast path. Browser sources live in `client/`. The built files are `solana.js`, `registry.js` and `fees.cjs`. The macOS launcher source is `Launcher.swift`. Dependency and artwork credits are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt), [icons/SOURCES.txt](icons/SOURCES.txt), [Logo.md](Logo.md) and the included license files.
