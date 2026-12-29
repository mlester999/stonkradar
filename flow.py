"""Bounded public vault activity for the market selected in StonkRadar."""
import collections
import re
import sys
import threading
import time
from common import rpc, valid_wallet

ROUTER = 'H4WHypLXipT1SZYbfH7SsAwm4iS1khnUuaueWZGHc6tn'
LIMIT = 14
POLL = 12.0
SPACING = .78
BACKFILL = 2.1
SIG = re.compile(r'[1-9A-HJ-NP-Za-km-z]{85,88}')


def decode(row, record, tx):
    """Derive gross vault changes, including the operating portion of each payment."""
    try:
        sig = record['signature']
        if (record.get('err') or tx['meta']['err'] or tx['transaction']['signatures'][0] != sig
                or tx['slot'] != record['slot'] or tx['blockTime'] != record['blockTime']):
            return None
        msg, meta = tx['transaction']['message'], tx['meta']
        vault, quote, mint = row['vault'], row['quoteMint'], row['mint']
        idx = next(i for i, item in enumerate(msg['accountKeys']) if item['pubkey'] == vault)
        prec = row['decimals']
        if type(prec) is not int or not 0 <= prec <= 18:
            return None

        def balance(side):
            entry = next(v for v in meta[side+'TokenBalances'] if v['accountIndex'] == idx
                         and v['mint'] == quote and v['uiTokenAmount']['decimals'] == prec)
            return int(entry['uiTokenAmount']['amount']), entry['owner']

        before, owner = balance('pre')
        after, current_owner = balance('post')
        if owner != current_owner or before == after or not 0 <= min(before, after) <= max(before, after) < 2**64:
            return None
        logs = meta.get('logMessages') or []
        kind = None
        for ix in msg['instructions']:
            if ix.get('programId') != ROUTER:
                continue
            keys = ix.get('accounts', [])
            if after < before and 'Program log: Instruction: PayHolders' in logs:
                if keys[3:6] == [owner, vault, quote]:
                    kind = 'paid'
                    break
            if after > before and len(keys) >= 9 and keys[2] == mint:
                if ('Program log: Instruction: ClaimCurve' in logs and keys[8] == vault
                        and keys[6] == quote):
                    kind = 'claim'
                    break
                if ('Program log: Instruction: ClaimCpmm' in logs and len(keys) >= 20
                        and quote in keys[12:14] and keys[18] == vault):
                    kind = 'claim'
                    break
        if kind:
            return dict(kind=kind, sig=sig, at=tx['blockTime'],
                        amount=abs(after - before) / 10**prec, post=after / 10**prec)
    except (ValueError, KeyError, TypeError, AttributeError, IndexError, StopIteration):
        pass
    return None


def headers(vault):
    refs = rpc('getSignaturesForAddress', vault, {'limit': LIMIT + 6, 'commitment':'confirmed'})
    rows = [h for h in refs if not h.get('err') and type(h.get('blockTime')) is int
            and type(h.get('slot')) is int and SIG.fullmatch(h.get('signature') or '')]
    rows.sort(key=lambda h: (h['slot'], h.get('transactionIndex') or 0), reverse=True)
    return rows


class _History:
    """One worker owns the recent headers, event cache and backoff for a given vault."""
    def __init__(self):
        self.refs = []
        self.events = {}
        self.retry = {}
        self.refresh = 0
        self.units = None

    def poll(self, row, now):
        """At most one RPC per call. New balances take precedence over older rows."""
        units = row.get('units')
        if now >= self.refresh or units != self.units:
            records = headers(row['vault'])
            same = bool(records and self.refs and records[0]['signature']==self.refs[0]['signature'])
            due_soon = units != self.units and same
            self.units = units
            self.refresh = now + (1.5 if due_soon else POLL)
            self.refs = records
            keep = {h['signature']:(h['slot'], h['blockTime']) for h in records}
            self.events = {k:v for k,v in self.events.items() if keep.get(k)==v[:2]}
            self.retry = {k:v for k,v in self.retry.items() if k in keep}
            return True

        count = 0
        for h in self.refs:
            sig = h['signature']
            if sig in self.events:
                count += self.events[sig][2] is not None
                if count >= LIMIT:
                    break
                continue
            if now < self.retry.get(sig, 0):
                continue
            try:
                tx = rpc('getTransaction', sig, {'encoding':'jsonParsed', 'commitment':'confirmed',
                                                'maxSupportedTransactionVersion':1})
                if not tx or tx.get('slot') != h['slot'] or tx.get('blockTime') != h['blockTime']:
                    raise ValueError('Transaction not yet available')
                self.events[sig] = (h['slot'], h['blockTime'], decode(row, h, tx))
                self.retry.pop(sig, None)
            except Exception:
                self.retry[sig] = now + 4
                raise
            return True
        return False

    def snapshot(self):
        rows=[]
        for i,h in enumerate(self.refs):
            item=self.events.get(h['signature'])
            if item and item[2]:
                event=item[2].copy()
                # Only pair consecutive confirmed records with a matching running balance.
                if event['kind']=='paid' and i+1<len(self.refs):
                    older=self.events.get(self.refs[i+1]['signature'])
                    if older and older[2] and older[2]['kind']=='claim':
                        delay=h['blockTime']-older[1]
                        if delay>=0 and abs(older[2]['post']-event['amount']-event['post'])<1e-8:
                            event['delay']=delay
                rows.append(event)
                if len(rows)>=LIMIT:break
        return rows


def _key(row):
    if not row or row.get('source') != 'trading-fees' or type(row.get('decimals')) is not int:
        return None
    values = tuple(row.get(k) for k in ('mint', 'vault', 'quoteMint'))
    if all(valid_wallet(v) for v in values):
        return values + (row['decimals'],)
    return None


def _backoff(error):
    if getattr(error, 'code', 0) != 429:
        return 1.25
    try:
        seconds = float((getattr(error, 'headers', None) or {}).get('Retry-After', '15'))
    except (TypeError, ValueError):
        seconds = 15
    return max(12., min(120., seconds))


def start(selected, publish):
    """Return a threading.Event. Set it to stop the background history reader."""
    stop = threading.Event()

    def read():
        cache = collections.OrderedDict()
        last = None
        while not stop.is_set():
            started = time.monotonic()
            try:
                row = selected()
                key = _key(row)
                if not key:
                    last = None
                    stop.wait(.22)
                    continue
                history = cache.pop(key, None) or _History()
                cache[key] = history
                if len(cache) > 12:
                    cache.popitem(last=False)
                used = history.poll(row, started)
                events = history.snapshot()
                if last != (key, events) and not stop.is_set() and key == _key(selected()):
                    publish(key[0], [e.copy() for e in events])
                    last = key, events
                if not used:
                    stop.wait(.22)
                    continue
                stop.wait(max(.04, SPACING - (time.monotonic()-started)))
                # Public nodes may throttle getTransaction well below the general
                # RPC budget. Slow archival reads, but let fresh balances jump the queue.
                while len(history.events) >= 4 and time.monotonic()-started < BACKFILL:
                    if stop.wait(.15):
                        return
                    current = selected()
                    if _key(current) != key or current.get('units') != history.units:
                        break
            except Exception as error:
                if '--debug' in sys.argv:
                    print('history', type(error).__name__, str(error)[:100], file=sys.stderr)
                stop.wait(_backoff(error))

    threading.Thread(target=read, name='selected-vault-activity', daemon=True).start()
    return stop
