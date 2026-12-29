# StonkRadar

Watch new Stonk.fun coins, see which reward pots are filling up, and compare a $25 SOL trade with the cost of getting back out. **Auto trading starts off.** It uses a separate budget you choose and can lose the entire amount.

![StonkRadar showing launches, reward estimates and the selected coin](docs/dashboard.png)

*Example from a live session. Figures change with the market. Even the first result can be an estimated loss.*

[Phone](docs/mobile.png) · [Tablet](docs/tablet.png) · [Guide](docs/guide-mobile.png) · [Simulation](docs/simulation-mobile.png) · [Auto trading](docs/auto-mobile.png)

## Open the scanner

Use an Apple Silicon Mac with macOS 13 or later, Python 3.9+ and Node.js 22. The included launcher is ad hoc signed. Keep the folder together and open **StonkRadar.app** or **Start StonkRadar.command**. You can also run the local server from the project directory on macOS or Linux.

```sh
python3 -B serve.py --open
```

Open [StonkRadar on this computer](http://127.0.0.1:8788/). Wallet extensions work in a browser where you installed them. The layout adapts to phone and tablet sizes. The server listens on this computer only. It does not publish a website to the network.

## Watch a trade without risking money

Open [Simulation](http://127.0.0.1:8788/#simulation) in the navigation. No wallet is needed. Its virtual account starts with 1 test SOL. The animated pointer only highlights the current step. It never clicks a control or sends an order.

![The simulator following a fictional $25 KITE purchase](docs/simulation.png)

1. **Walkthrough** automatically plays a fictional trade. The pot crosses $5, the bot buys $25 of KITE and a reward arrives four seconds later. Watch the full position sell and the reward move to the test wallet. Use the slider, pause, speed, next event or the activity log to inspect any step. The other five examples show missed rewards, delayed payment, a price drop, an unavailable exit and an expensive trade that gets skipped. The clock jumps over long waits.
2. [**Live market**](http://127.0.0.1:8788/?sim=live#simulation) uses public data. It watches all tracked, registered fee vaults and applies Auto’s initial entry rules. Choose **Rules** to try a different market cap, holder limit, reward buffer, wait or payout assumption. **Closest to $5** lets you inspect a coin while the other vaults stay in view. No virtual trade is guaranteed to qualify.
3. **History** compares wait times against public payouts. Under **How much did the sale move the price?**, select any of 11 recorded trades. Compare changes while the trader held the coin with the effect of the sale itself. Open the buy, reward and sale links to check the public records. Read the [method and limitations](research/README.md).

### Why hasn't it bought anything?

In **Simulation → Live market**, look at the line below **Pause**.

1. **Checked** shows the time of the most recent current vault reading. The local simulator samples the scanner cache twice a second. Individual vaults and external quotes refresh at different times. A delayed price or a stale feed can block entries.
2. **Near $5** counts current funded balances from $4 up to $5. **With quotes** counts those with fresh two-way SOL quotes and holder checks. Tap these counts to inspect the closest coins. Fees waiting for collection do not count toward the $5 entry signal.
3. **Crossed $5** counts observed increases in the vault balance that pass $5 at the same asset price. Tap the counts to jump to **Bot activity**. It shows up to 100 recent events, plus session totals by skip reason. When activity is quiet, smaller scanner deposits appear separately with the pot value at the time. A crossing can be skipped before transaction verification. Old balances and deposits observed between checks cannot create a late buy.
4. **Test buys** counts simulated entries. With the default rules a $25 test trade needs a cap at or below $5,000, a projected reward of at least twice the estimated costs and a timely verified deposit, among other checks. A positive estimate alone can fall short. There is no scheduled buy or guaranteed payout. Use **Walkthrough** to see a complete example immediately.

### See where the money went

The test account shows **Gains**, **Losses** and **Net P&L** for closed trades. Open P&L estimates a full sale at the current pool price, accounting for size, estimated fees and any credited reward. It can disappear when a quote fails. Unsold positions and skipped buys stay out of closed results. The win rate counts positive results divided by completed sales. A small sample can be misleading.

In **Walkthrough**, scroll down to **Market cap** and move **Price move from other traders**. This changes the price before the exit while keeping the example reward fixed. Select **Default** to restore the original scenario.

| Example on a $25 buy | Net sale proceeds | Reward | Net P&L |
| --- | ---: | ---: | ---: |
| Flat before the sale | $24.10 | $1.87 | +$0.97 |
| Price falls 20% before the sale | $19.26 | $1.87 | −$3.87 |
| No reward, default timed sale | $23.80 | $0 | −$1.20 |

![The effect of a 20% price drop on the test trade](docs/simulation-results.png)

The example follows a constant-product curve. A buy moves the price up and selling the full position pushes it down. The market cap is the marginal price times total supply. The amount you can withdraw depends on reserves and fees. **Est. sale impact vs spot** compares the full sale with valuing all tokens at the pre-sale price at the same fee rate. The proceeds already reflect this difference. [Raydium LaunchLab curves](https://docs.raydium.io/products/launchlab/bonding-curve) and [CPMM math](https://docs.raydium.io/products/cpmm/math)

In **Live market**, open a row in **Closed trades** or choose **Save CSV** before resetting or stopping the server. The app marks SOL spent at entry and SOL returned at exit in dollars and subtracts the configured extra costs and network allowance. Reward value is separate from reusable SOL. Return on buys divides aggregate net by dollars spent across closed trades. It excludes changes in the value of idle SOL.

The live test checks for an actual deposit and models an entry at the scanner’s two-way quote. A virtual account cannot receive a real reward. **Assume a share** applies the estimated share at entry to one later verified holder transfer, capped by the funded amount. **Assume missed** assigns zero and waits for the timer. Either way the exit needs a fresh SOL quote for the exact virtual quantity. The model omits final issuer and account checks, account rent, reward forwarding costs, failed transaction fees and actual fills.

Live cap projections use the publicly observed reserves for each side independently. The simulation never changes real liquidity or credits itself with a price increase from a fictional buy. The exit uses the full-size route quote once. A pool-only estimate cannot trigger a buy or close a position. CPMM estimates approximate the effective fee and omit LP fee retention. Missing or stale reserves can prevent an estimate.

Opening **Live market** starts one virtual session in local server memory. It continues across reloads, background tabs, closed browser windows and changes of view while the computer stays awake and StonkRadar is running. All local tabs share its rules, test balance and history. **Pause** stops virtual checks. The exit timer keeps running, so the simulator may check for a sale immediately on resume. **Reset**, **Reset & apply** and stopping the server clear the virtual account. The simulator has no signer. Nothing in Simulation starts or stops real trading. **If Auto is already running, use its separate Stop button.**

### Can I deploy this to Vercel?

This version runs on your own computer. The Python scanner and Node.js trading process need to stay running, and the encrypted budget and transaction records need persistent storage. A direct Vercel deployment would lack those requirements. Standard Vercel Functions have [execution time limits](https://vercel.com/docs/functions/limitations) and [temporary local storage](https://vercel.com/docs/functions/runtimes).

For a hosted version, the dashboard could run on Vercel with a separate always-on service for market data. Remote trading would need authenticated access, private key storage and a durable transaction record. Keep this version’s local controls private. Never upload your budget, backup or password to a deployment.

## Your first look

1. Open **How to use** or the **Guide** button. It explains the currently selected market. You can browse without connecting a wallet.
2. Choose **Low cap**. **Awaiting deposit** shows pots with at least $4 in total and less than $5 funded. **Funded now** shows at least $5 in the vault. The default market cap limit is $5,000. The sliders change the limit and optionally restrict eligible holder count.
3. Look at **$25 net**. It ranks dollar estimates from highest to lowest. The filter can limit the list to two-way SOL quotes. Upper bounds and missing values come last. Red means the estimated reward fails to cover costs. Check the mint address before picking a coin. Symbols repeat.
4. Select a coin or tap an alert to see the calculation and vault history. The yellow bar is funded. Purple represents uncollected fees. A fresh $5 crossing is a signal to watch. The snapshot may already have happened.
5. Use the bell for alert history and the alert settings for notification level, sound and browser notifications. Keep this tab open for browser alerts. **Manual trade** opens the coin on Stonk.fun.

A low market cap does not guarantee a large share. The estimate weighs balances, so a single large holder can receive most of a payout. Thin liquidity can make a small coin especially expensive to exit.

## Use a separate trading budget

**Live trading is experimental and has not been independently audited.** The server can make real trades without another wallet prompt while Auto is running. Only set aside funds you are prepared to lose.

1. Choose **Auto trading** or **Auto** and connect your main Solana wallet. Connection shares your public address. It cannot move funds. The app supports detected Phantom, Backpack, OKX and other compatible Wallet Standard providers. Funding requires Solana v0 transaction signing.
2. Enter your total budget. The app converts it to an exact amount of SOL. It requires at least $25 in SOL plus 0.02 SOL for account deposits and network fees. Your main wallet also pays the network fee on the single funding transfer. Review the market cap, optional holder limit, reward buffer and unpaid exit timer. The choices are fixed for this budget. Auto scans supported markets across the list, independently of the selected coin.
3. Create a **new budget password**. Never enter a seed phrase, private key or wallet password. Download the encrypted backup, then select that file and verify it with your new password. Keep the file and password separately. The password cannot be reset.
4. Check the SOL amount, the trading address, the original return address and all limits. Confirm that you understand the risk of losing the full budget and that you authorize recurring trades. **Fund & start Auto** asks your main wallet for one SOL transfer. Reject any unexpected amount, address or permission. Restarting later requires both confirmations again.
5. Look for **Watching** after Solana confirms funding. No more main-wallet approvals are needed for trades from that budget. The bot never tops itself up from the main wallet. Proceeds are reusable, so total turnover over time may exceed the initial deposit.

A transaction’s blockhash expires. The budget has no 55-second trading timer. Each swap is built with a recent blockhash at the time of the decision. [Solana confirmation and expiry](https://solana.com/developers/docs/core/transactions/confirmation)

### What triggers a trade

- **Buy** requires a confirmed fee deposit that takes the registered reward vault from below $5 to at least $5. Old balances, a price-only increase, uncollected fees and an unrelated transfer cannot trigger it. The bot checks the actual Stonk.fun program instruction, holder balances, cap, prices, two-way route, costs, minimum receive amounts and a buy simulation. It skips an entry when any check fails. It accepts only a fresh deposit within seven seconds of its block time. This is an age limit, never a countdown.
- **Size** is approximately $25 in SOL at the verified price, rounded down to whole lamports. Only one position may be open. Auto ignores your main wallet’s holdings when calculating its share. The manual estimate can differ.
- **Reward buffer** defaults to a funded reward estimate of at least 2× estimated costs. Choose 3× for a larger buffer or any positive net. Auto rechecks after accounting for the latest route, minimum output, account setup and reward delivery. These thresholds do not predict the odds of payment or profit.
- **Sell** normally follows a confirmed payment from the original vault to the trading account’s paired-token account after the buy. The bot checks that the coin balance still equals the amount bought, requests a fresh SOL route, simulates it and attempts to sell only that position. The 0.5% slippage tolerance applies to the latest quote. It does not limit how far the coin can fall before that quote.
- **Unpaid exit** defaults to two minutes from buy submission. Choose 1, 2, 3, 5 or 10 minutes, or wait indefinitely. When the deadline passes without a verified receipt, Auto tries to sell even at a loss. A confirmed timed sale pauses Auto for review. The timer continues through Stop and restarts, so resuming can trigger an immediate sale. A failed route can leave you holding tokens. Auto can retry transient checks twice at 15-second intervals. It never blindly resubmits a transaction with unknown status.
- **Reward** stays in the paired asset. After a normal sale, the bot forwards the verified credit to your original main wallet and reuses the remaining SOL. A late reward after a timed sale can stay in the trading account until you return funds. A same-coin reward, unexpected balance change, missing route, failed transaction or unresolved confirmation can pause trading. Review the position before resuming.
- **Stop** prevents new submissions. Transactions already sent can still settle. You can stop from the scanner even after disconnecting the main wallet. **Restart** rechecks the existing budget. A server restart never turns trading back on by itself.

Keep the local server running, the computer awake and the network connected. Closing or refreshing the tab does not stop a funded bot. Your main wallet connection can be restored silently on refresh when the provider allows it. It signs out after 24 hours without user input. This is separate from Auto.

Budgets created before timed exits retain their earlier rules of positive estimated net and indefinite waiting. To change fixed limits, stop, return funds and create a new budget after closing the empty account.

**Watch the warning above the scanner.** It shows when real trading is on, when the bot holds a coin and when a transfer is pending. Select the warning to review your budget or use **Stop** immediately. If it says **Auto status unknown**, assume trades may still be running. Reconnect and verify the status before taking any further action. Stop leaves coins in the trading account. There is no automatic stop-loss.

## Return or recover funds

- Choose **Stop → Return funds**. Review the original destination and confirm. Remaining SOL after fees and all supported tokens in the trading account go to that address. An open position returns as tokens. Returning ends trading for that budget. Keep the backup for late payments.
- If a token is frozen or cannot be returned, **Can’t return a token? → Review SOL-only return** lets you recover native SOL separately. This leaves tokens behind. Recovering them later may require adding SOL for fees. A transfer may also fail if funds cannot cover account deposits.
- If a transaction is pending, open the signature on Solscan and use **Check status**. The worker records the signature before sending and will not automatically resubmit an uncertain payment. If the blockhash has expired and the result is still unknown, it permits recovery only.
- After restarting, unlock the saved budget with its password. On a replacement computer, stop the original instance first, open **Auto → Restore backup** and choose the encrypted file. A restored backup can only return funds to the original address. A lost password or loss of both file copies can permanently prevent recovery.
- The local encrypted file is `~/Library/Application Support/StonkRadar/budget-v1.json` on macOS or `~/.local/share/stonkradar/budget-v1.json` on Linux. Keep it outside source control. Closing an empty budget archives its encrypted file locally. If the active file is damaged, quit the server, preserve it under another name and restore the verified backup.

## How the numbers work

StonkRadar uses a $20 eligibility assumption, an estimated 2.5% operating deduction and a $5 watch target. Actual distribution timing, asset, eligibility and amounts can change. Stonk.fun may pay in the coin itself, delay a round or skip it. [Stonk.fun reward terms](https://stonkfun.xyz/rewards-disclaimer)

The scanner estimates your extra share of the total pot after adding the purchase. It subtracts the larger of the pool fee floor and the loss from current round-trip SOL quotes, plus a network allowance and configured extras. A pool estimate omits SOL conversion. An upper bound uses minimum known costs. Neither qualifies for Auto. The final Auto check also accounts for slippage, simulated account funding, possible exit account deposits and forwarding the reward. Historical vault amounts cover all recipients. The USDC equivalent is an estimate.

The scanner prioritizes recent launches, watchlist entries, near-target pots and active pools. It monitors up to 130 trading-fee markets at a time. Some launches, routes, prices or balances may be missing or delayed. Up to six near-target vaults receive direct Solana subscriptions while Auto watches. Polling continues alongside notifications. Public services can rate-limit requests. Missing fresh data prevents entries. There is no guarantee of arriving before another trader, qualifying for a payout, finding an exit or making a profit.

## Privacy and local controls

- The browser keeps a provider hint and activity timestamp in session storage for refresh. An unlocked budget also uses a temporary control token in this tab. A stopped, inactive budget locks after ten minutes. A running bot needs access to its own signing key in the local worker’s memory.
- The independent trading key and transaction journal are encrypted at rest using scrypt and AES-256-GCM. Secrets never belong in the repository. Only run this app on a trusted computer. The local server receives the budget password to unlock the file. It never requests your main wallet’s secret. [Node.js crypto](https://nodejs.org/docs/latest-v22.x/api/crypto.html)
- Public blockchain transfers are visible. Stonk.fun supplies market data. Solana receives public account reads, simulations and submitted transactions. Jupiter receives market and quote inputs and the separate trading address when building a route. Images may be requested from permitted token hosts. [Stonk.fun API](https://stonkfun.xyz/developers) and [Jupiter swap builds](https://developers.jup.ag/docs/swap/build)
- Keep the server on loopback. Do not expose it with a tunnel, host it publicly or share your trading account between running copies. The protections assume a trusted local installation and browser. The tool is independent of Stonk.fun.

## Development

The release includes built JavaScript. Node.js 22 and Python 3.9+ run the local app and the offline test suite without a dependency install. Rebuild generated scripts with the locked dependencies after changing `client/` or `fee-source.mjs`.

```sh
npm test
npm ci
npm run build
STONK_LIVE_TEST=1 npm test
```

The optional live test reads a public Solana launch. Trading tests use local fixtures and generated test identities. They never broadcast a real transaction. Source and bundled library notices are included.
