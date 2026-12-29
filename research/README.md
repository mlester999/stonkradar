# Do late buys pay for themselves?

**This sample does not support a reliable profit claim.** Of 12 observed late entries that appeared to clear $20, 11 received a reward. We could match 11 full exits. All 11 received payments and **nine lost value** on the paired-token trade. Their median return was −41.38% before SOL conversion and network costs. These were other traders, with different position sizes and holding periods. Four entries came from a single AGI round.

The app’s six fictional outcomes illustrate the mechanics. The measurements below use public transactions and locally observed market readings. No funded trades were placed for the study.

## How fast was the first payout?

At the December 29, 2026 scan, 75 tracked registered fee vaults had estimated market caps above zero and at most $5,000. We took the last 14 successful vault references per market, or all available if fewer, through 04:23:40 UTC. The 676 records start on December 28 at 02:12:59 UTC. They include 410 decoded fee deposits, 158 holder-payment transfers, 50 account creations and 58 unchanged balances. The cohort was chosen using its **later** market caps, so this selection favors coins that were small when checked.

For each deposit, we multiplied the before and after amounts by the same reference price from the scan. We counted transitions from below $5 to at least $5. Each transition was paired with the first later verified holder transfer from that vault. Adjacent balances were reconciled, and all 124 crossings in this sample had a subsequent payment reference. The median delay was 14 seconds, the 90th percentile was 305 seconds, and the range was 3 seconds to 35 minutes 6 seconds. Fifteen were within five seconds.

| Wait | Public payout by this time after deposit | Public payout strictly after hypothetical entry and within the wait |
| --- | ---: | ---: |
| 1 minute | 89 | 88 |
| 2 minutes | 93 | 92 |
| 3 minutes | 96 | 95 |
| 5 minutes | 109 | 109 |
| 10 minutes | 123 | 122 |

The last column assumes an entry exactly three seconds after deposit. It counts a delay greater than three seconds and at most three seconds plus the wait. One payout was in the same recorded second as that entry. The table measures the first public payment. It cannot tell whether a specific buyer qualified, when a particular wallet was paid or what the exit price would be.

Price sensitivity matters. Repricing both sides with the later payout’s recorded claim price still produced a crossing for 117 cases. Three changed classification and four lacked that price. This is a hindsight check. The historical caps, quotes, holder lists and exact price feed available to a trader at entry were not reconstructed.

## Did individual late buyers receive anything?

For 115 of the 124 rounds, the available pool history began before the deposit and covered at least 20 seconds after payment. We examined 371 successful pool references from five seconds before through ten seconds after the first transfer. To study late entries, we required an earlier slot than the payout, a matching Raydium LaunchLab exact-input buy event, a visible increase in the fee payer’s token holdings equal to the event output, and no intervening observed sale before the payout. We grouped entries by signer and round. This narrow definition misses other pools, routed signers, split orders and same-slot ordering.

Of 37 matched entries, 12 started at zero in the accounts touched by the transaction and reached an estimated $20 after the buy. We marked the position using the post-trade curve balances and the scan’s reference price. This cannot establish platform eligibility, a complete wallet balance or a buyer’s intent. We looked for an increase in the owner’s paired-token balance during verified holder-payment transactions in the same round, stopping at the next deposit or after five seconds. One entry showed no matching credit. It occurred in an earlier slot in the same second as the payout. The reason is unknown.

For each of those 12 purchases we checked the acquired token account’s later public references through the study cutoff. A full exit required the first subsequent balance change to be a matching same-signer sale from the exact acquired quantity to zero. One position grew further and was excluded from returns. Two matched sales appeared within two minutes of payout. Nine took longer. Lack of an observed sale does not imply a failed exit.

For the 11 completed comparisons we used `(sale output + reward − buy input) / buy input` in raw units of the same paired token. This captures the quoted-asset leg including pool fees and actual price movement. It omits the rest of the route, SOL conversion, network costs, account deposits, failed submissions and other payments outside the window. Only one of the 11 actual rewards exceeded the scanner’s two-sided pool fee floor. This is a retrospective comparison, unsuitable as a live signal.

In one case, 44 failed transactions with the same fee payer contained a Raydium sell instruction for that account and pool. The fee records total 616,115 lamports, or 0.000616115 SOL. An earlier instruction can stop execution before the swap. These are neither 44 distinct trades nor an estimate of a failure rate. [Raydium instruction layouts](https://github.com/raydium-io/raydium-sdk-V2/blob/master/src/raydium/launchpad/instrument.ts) and [Solana fees](https://solana.com/docs/core/fees)

## How much did selling move the price?

![An AGI trade showing the price change during the hold and the sale’s own effect](../docs/simulation-history.png)

For all 11 matched exits, we extracted the pre- and post-swap effective reserves from each matching LaunchLab event. The sale alone reduced the implied market cap by **0.66% to 7.50%** across these events. We kept the movement between purchase and sale separate. These figures describe this sample only.

For the purchase closest to $25 at the reference prices, the trader spent about $24.55 on AGI. The cap moved from $3,330 to $3,407 on the buy. During the hold it fell to $1,462, then the sale pushed it to $1,440. The sale returned about $10.30 and the payment was worth about $0.13. The paired-token loss was about $14.12 at that reference price. The observed holding period was 367 seconds. This example does not model an immediate exit or prove the return of a $25 bot trade.

For each event we use total base supply times the ratio of effective quote reserves to effective base reserves, with mint precision and the same fixed quote-to-USD rate for both sides. The percentage change is independent of that USD rate. Dollar displays use the study’s reference prices, so they differ from contemporaneous SOL proceeds. The test in [test_simulation.cjs](../test_simulation.cjs) compares the simulator’s constant-product output with the reported reserves and sell outputs on all 22 swaps. It checks the curve calculation. Future fills and payout eligibility remain uncertain. [Raydium LaunchLab bonding curve](https://docs.raydium.io/products/launchlab/bonding-curve)

## A separate Compute example

On December 28 at 12:35:14 UTC, a wallet was paid three seconds after a top-up buy. That pot was already funded. The trade size differed from the simulator’s $25.

| Time relative to payout | Paired-token movement |
| --- | ---: |
| [First buy, −5s](https://solscan.io/tx/Qg7D57Dny18YMi4bB4uoRbeaRJ1G4ntuHuCrhpzcRoycGvR2dRDSNJSKCbf5oZbVFsZpfiBSWwTQjr7r8HuTrCP) | −99.265388 FRONTIER |
| [Second buy, −3s](https://solscan.io/tx/59VJ2DUb6LXrsPJkxyE6YDri3SmM4FQqvsA4sD7UJ22TJgjVQWGQW6JuWe5236szjK6mEJJEESjaevZn4mZhZqnQ) | −12.408072 FRONTIER |
| [Holder payment](https://solscan.io/tx/wXvRodZBPKXM9noaSkqV9sdggs4aaMdLFs3p8dzHUpPJZiCTWTboTEqczSVbNPtaNi5WyxxHHpxeMA66ac191zy) | +2.280273 FRONTIER |
| [Full sale, +27s](https://solscan.io/tx/52tN9xsAW9HncYptdZQpYBeewkQMHUWHEUpcecU5kRKn52gwSDxd15sq8je58wfGgtt6EBXT12EvUNDMU4axKj5U) | +95.230356 FRONTIER |
| **Paired-token result** | **−14.162831 FRONTIER (−12.68%)** |

In another round, an account [sold its full Compute balance in slot 487106548](https://solscan.io/tx/5MoFCcMBmzmJzxEiqRTVNeMetNuJzqussZXZVrwAG6yH84kKKDgbfJRJRYvvjHBJcD3w836uiUHj5v9E3Qg75CFr) and its owner [received 1.735016 FRONTIER in slot 487106550](https://solscan.io/tx/2T9QYhUmN2Qp3PT7RgNMoEmr1vkBL8aH5CenW8NE8ZiAKnTEjtN4RJpjdjAVHA33JVhDbAZ4LSvZjwB9aoBY9AB9). Both have the same block timestamp. Seeing a payout land cannot reveal when holdings were measured. No fixed schedule or reward is assured. [Stonk.fun reward terms](https://stonkfun.xyz/rewards-disclaimer)

## Would the scanner have allowed an entry?

From December 29 at 04:23:42 through 05:03:42 UTC, we observed 103 registered markets over 40 minutes. We replayed fresh vault readings, comparing consecutive rising slots at the same price with no more than seven seconds between observations. We saw 13 potential $5 crossings. All available market-cap estimates exceeded $5,000. None had both a fresh confirmed two-way quote and a recent holder scan. **Zero passed the initial rules.** We did not place orders or attribute profit to a skipped entry. Polling, limited quote capacity and gaps can all reduce coverage. This sample was taken before restarting the updated local service.

## Recheck the extracts

Run these from the repository root.

```sh
python3 -B research/replay.py
python3 -B -m unittest test_research
```

The script recomputes the timing pairs, threshold sensitivity and aggregate outcomes from the normalized files. Pass `--write` to regenerate [the paired rounds](rounds.csv) and [the app summary](timing.json). The extracts contain public signatures, reference prices and derived observations. They do not contain raw RPC responses. For a separate check, use the signatures with [Solana transaction details](https://solana.com/docs/rpc/http/gettransaction) and [address histories](https://solana.com/docs/rpc/http/getsignaturesforaddress). The public payment ledger is documented in the [Stonk.fun developer API](https://stonkfun.xyz/developers).

- [Markets and reference prices](markets.csv) and [vault events](events.csv) use Unix seconds and integer token balances before dividing by the mint precision.
- [Late buys](late-entries.csv) and [sale follow-up](follow-up.csv) include the signatures needed to inspect each leg. Multiple signatures for one entry are space separated. A blank sale means no comparable full exit.
- [Swap reserves](swap-reserves.csv) include raw effective reserves immediately before and after each matched trade. These account for the curve’s virtual reserves. The quote-side fee is the sum of the fee fields in the swap event. Each signature links back to a matched buy or sale.
- [Failed transaction references](failed-references.csv) identify the included sell instructions and the network fee paid on each transaction.
- [Observed scanner signals](observed.csv) contain the candidate crossings, including any missing quote inputs. The file omits uneventful polls.
