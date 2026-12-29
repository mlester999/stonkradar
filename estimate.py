"""Read-only single-market detail for trading-fee LaunchLab curves.

Only public mint scans and anonymous, same-pool indicative quotes are cached.
The selected address and address-specific results never enter the cache.
"""
import base64
import collections
import math
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urlencode

from common import rpc, get, pubkey, check

TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
POOL_OWNER = 'WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh'
TIERS = {
    30: ('66CwTvzppcUfUhs7XXyMFw9jAovokjxJQq9vm64P89BX', .0130),
    100: ('5SNwWxf9orfhfEiMdpUdkyUNdpk2N7WSZcG8yPbiriYH', .0225),
}
MIN_HOLD = 20.0
OPS = .025
QUOTE_URL = 'https://api.jup.ag/swap/v2/order?'
_lock = threading.Lock()
_cache = {}
_after = {}


def _read(bucket, key, ttl, spacing, request):
    """Bound requests across tabs and edits, and never reuse an expired result."""
    now = time.monotonic()
    with _lock:
        for k, (expiry, _) in list(_cache.items()):
            if now >= expiry:
                del _cache[k]
        if (bucket, key) in _cache:
            return _cache[bucket, key][1]
        if now < _after.get(bucket, 0):
            return None
        _after[bucket] = now + spacing
    try:
        result = request()
    except Exception as error:
        if isinstance(error, HTTPError) and error.code == 429:
            try:
                seconds = float((error.headers or {}).get('Retry-After', '20'))
            except ValueError:
                seconds = 20
            with _lock:
                _after[bucket] = time.monotonic() + max(10, min(90, seconds))
        return None
    with _lock:
        _cache[bucket, key] = (now + ttl, result)
    return result


def _owners(mint, pool_vault):
    # The first 32 bytes are the mint. Slice the owner and raw SPL amount.
    args = dict(encoding='base64', commitment='confirmed', withContext=True,
                dataSlice={'offset': 32, 'length': 40},
                filters=[{'memcmp': {'offset': 0, 'bytes': mint}}])
    d = rpc('getProgramAccounts', TOKEN_2022, args)
    amounts = collections.Counter()
    pool_amount = None
    for rec in d['value']:
        raw = base64.b64decode(rec['account']['data'][0], validate=True)
        check(len(raw) == 40)
        owner = pubkey(raw[:32])
        n = int.from_bytes(raw[32:], 'little')
        amounts[owner] += n
        if rec['pubkey'] == pool_vault:
            check(owner == POOL_OWNER)
            pool_amount = n
    check(pool_amount and amounts.pop(POOL_OWNER, None) == pool_amount)
    return int(d['context']['slot']), pool_amount, dict(amounts)


def _quotes(mint, quote, pool, buy, fx, decimals, base_decimals, reference_slot):
    def exact_in(source, dest, amount):
        params = dict(inputMint=source, outputMint=dest, amount=amount, onlyDirectRoutes='true')
        q = get(QUOTE_URL + urlencode(params))
        check(q['inputMint'] == source and q['outputMint'] == dest)
        check(int(q['inAmount']) == amount and int(q['outAmount']) > 0)
        check(len(q['routePlan']) == 1 and q['routePlan'][0]['swapInfo']['ammKey'] == pool)
        return int(q['outAmount']), int(q.get('contextSlot',reference_slot))
    qty = int(buy * 10**decimals / fx)
    check(0 < qty < 2**64)
    tokens, first = exact_in(quote, mint, qty)
    back, last = exact_in(mint, quote, tokens)
    check(abs(first - last) <= 60 and 0 < back / qty <= 1.02)
    return first, last, fx, tokens / 10**base_decimals, 1 - back / qty


def _calc(buy, old, position, total, tier, funded, pot, extra, route, loss):
    """Compare incremental rewards against the cost of a round trip.

    A pre-existing eligible holding already earns a share. Funded estimates
    exclude fees awaiting collection, and costs use the larger of the published
    fee floor and two indicative quotes, avoiding a second pool fee charge.
    """
    prior = old if old >= MIN_HOLD else 0.
    after = old + position
    share = after / (total - prior + after) if after >= MIN_HOLD else 0.
    gain = max(0., share - prior / total) * (1 - OPS)
    fees = buy * (1 - (1 - tier)**2)
    costs = max(fees, buy * (loss or 0)) + extra + 2 * buy * route
    settled = gain * funded
    added = gain * pot
    return dict(after=after, eligible=after >= MIN_HOLD, share=share,
                fees=fees, costs=costs, added=added, settled=settled,
                full=share * pot * (1 - OPS), net=added - costs,
                required=costs / gain if gain else None, quoted=loss is not None,
                covered=bool(after >= MIN_HOLD and funded >= 5 and
                             loss is not None and settled > costs))


def estimate(row, cfg, wallet=None):
    """Compute just the selected mint, with optional local public-address lookup."""
    result = dict(calc=None, connectedUsd=None, connectedTokens=None, wallets=None,
                  total=None, reason='Waiting for live pool data', quoteState='waiting')

    def stop(msg):
        result['reason'] = msg
        return result

    try:
        if (row.get('source') != 'trading-fees' or row.get('bps') not in TIERS
                or row.get('communityMode') or row.get('transferFee')):
            return stop('This reward model needs a different calculation')
        if row.get('status') == 'graduated' or row.get('curveStatus', 0) not in (0, None):
            return stop('Graduated pool · curve estimate unavailable')
        early=bool(row.get('unregistered') and row.get('feeVault') and not row.get('vault') and row.get('funded')==0 and row.get('fees') is not None)
        if not row.get('curve') or not (row.get('vault') or early) or not row.get('fx'):
            return result
        platform, tier = TIERS[row['bps']]
        check(row['platform'] == platform)
        if abs(time.time() - row['at']) > 12:
            return stop('Pool data delayed · estimate paused')
        mint, quote, pool = row['mint'], row['quoteMint'], row['pool']
        slot, base, decimals = int(row['slot']), int(row['baseDecimals']), int(row['decimals'])
        check(0 <= base <= 18 and 0 <= decimals <= 18)
        scale = 10**base
        x, y = map(float, row['curve'])
        fx, funded = float(row['fx']), float(row['funded'])
        pot = float(row['pot']) if row.get('pot') is not None else funded
        check(all(math.isfinite(v) and v > 0 for v in (x, y, fx)))
        check(0 <= funded <= pot and math.isfinite(pot))
        buy = float(cfg.get('buy', 25))
        old = float(cfg.get('held', 0))
        route = float(cfg.get('route', 0)) / 100
        extra = float(cfg.get('extra', 0))
        check(.01 <= buy <= 1e6 and 0 <= old <= 1e8 and 0 <= extra <= 1e4 and 0 <= route <= .25)
        px = fx * y / x
        spend = buy * (1 - tier) * (1 - route) / fx
        tokens = x * spend / (y + spend)
        remaining = float(row['remainingQuote'])
        result.update(price=px, feeRate=tier)
        if spend >= remaining or tokens * scale >= int(row['totalSellARaw']) - int(row['realARaw']):
            return stop('Pool nearing graduation')
        h = _read('scan', (mint, pool), 9, 1.5, lambda: _owners(mint, row['vaultA']))
        if not h or abs(slot - h[0]) > 75:
            return stop('Waiting for a fresh holder scan')
        supply, sold = int(row['supplyRaw']), int(row['realARaw'])
        _, inventory, owners = h
        check(0 <= sold <= supply and inventory > 0)
        if not .98 * supply <= inventory + sum(owners.values()) <= supply:
            return stop('Holder scan incomplete')
        # Do not combine a fresh price with a materially different pool inventory.
        if abs(supply - inventory - sold) > max(1, .02 * sold):
            return stop('Pool changed · refreshing holders')
        wallet = wallet or cfg.get('wallet')
        if wallet:
            held_tokens = owners.get(wallet, 0) / scale
            old = held_tokens * px
            result.update(connectedTokens=held_tokens, connectedUsd=old)
        eligible = [n / scale * px for n in owners.values() if n / scale * px >= MIN_HOLD]
        total = sum(eligible)
        result.update(wallets=len(eligible), total=total)
        if not total:
            return stop('No eligible holders in the scan')
        if old >= MIN_HOLD and old > total:
            return stop('Held amount exceeds eligible holdings')
        key = (mint, quote, pool, buy, decimals, base)
        q = _read('quote', key, 15, 10,
                  lambda: _quotes(mint, quote, pool, buy, fx, decimals, base, slot))
        loss = None
        if q:
            first, last, reference, quoted_tokens, quoted_loss = q
            full_spend = buy * (1 - tier) / fx
            expected = x * full_spend / (y + full_spend)
            if (max(abs(first - slot), abs(last - slot)) <= 90 and
                    abs(reference / fx - 1) <= .02 and abs(quoted_tokens / expected - 1) <= .02):
                loss = quoted_loss
                tokens = min(tokens, quoted_tokens)
        if abs(time.time() - row['at']) > 12:
            return stop('Pool data delayed · estimate paused')
        position = tokens * px
        calc = _calc(buy, old, position, total, tier, funded, pot, extra, route, loss)
        result.update(calc=calc, position=position,
                      quoteState='fresh' if loss is not None else 'stale' if q else 'unavailable')
        return stop('Live estimate' if loss is not None else 'Fee floor only · waiting for fresh quotes')
    except (ValueError, KeyError, TypeError, OverflowError, ArithmeticError, AssertionError):
        return stop('Missing or inconsistent market data')
