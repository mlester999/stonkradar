"""Read-only launch notifications; official Stonk records remain authoritative.

No packages or credentials required. Node 22+ handles TLS and WebSocket frames.
The independent public HTTP feed remains available if streaming is unavailable.
"""
import atexit
import collections
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time
import urllib.error

from common import CURVE, POOL_OWNER, TOKEN, rpc, valid_wallet

# Stonk /api/public/v1/launchlab/pricing platform IDs. A mention alone is
# insufficient: ordinary swaps also mention these platform config accounts.
PLATFORMS = {
    '66CwTvzppcUfUhs7XXyMFw9jAovokjxJQq9vm64P89BX': ('trading-fees',30),
    '5SNwWxf9orfhfEiMdpUdkyUNdpk2N7WSZcG8yPbiriYH': ('trading-fees',100),
    '6BwHHDg3u1854jC8PDLXvR4spTcLNaoBxLJNGC4nTESt': ('transfer-tax',0),
    'CUqSiwPs6C4WyntMgaFazLp7wYQfaLp5URbjUP9V7SNi': ('transfer-tax',0),
    '4E876qZTE9FJMrBzgVtBrSrzz2TLivB5Y5QXPjB4gZL7': ('unknown',0),
}
SYMBOLS = {
    '58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ':'FRONTIER',
    'So11111111111111111111111111111111111111112':'SOL',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v':'USDC',
}
INIT = 'Program log: Instruction: InitializeWithToken2022'
SIGNATURE = re.compile(r'[1-9A-HJ-NP-Za-km-z]{85,88}')


def _label(value, limit):
    return ''.join(c for c in str(value or '') if c.isprintable()).strip()[:limit]


def parse_launch(tx, signature):
    """Match a successful LaunchLab initialization to its new mint and vaults."""
    meta = tx.get('meta') or {}
    transaction = tx.get('transaction') or {}
    if meta.get('err') is not None or INIT not in (meta.get('logMessages') or []):
        return []
    if (transaction.get('signatures') or [None])[0] != signature or not tx.get('blockTime'):
        return []
    instructions = list(transaction['message']['instructions'])
    for group in meta.get('innerInstructions') or []:
        instructions.extend(group['instructions'])
    metadata, accounts, taxes = {}, set(), {}
    for ix in instructions:
        parsed = ix.get('parsed')
        # Solana returns a plain string for memo instructions.
        if not isinstance(parsed, dict):
            continue
        kind = parsed.get('type')
        info = parsed.get('info')
        if not isinstance(info, dict):
            continue
        if kind == 'initializeAccount3' and info.get('owner') == POOL_OWNER:
            accounts.add((info.get('account'), info.get('mint')))
        if ix.get('programId') != TOKEN:
            continue
        if kind == 'initializeTokenMetadata' and info.get('mintAuthority') == POOL_OWNER:
            metadata[info.get('mint')] = info
        if kind == 'initializeTransferFeeConfig':
            taxes[info.get('mint')] = int(info.get('transferFeeBasisPoints',0))
    rows = {}
    for ix in instructions:
        a = ix.get('accounts') or []
        if ix.get('programId') != CURVE or len(a) < 11 or a[3] not in PLATFORMS or a[4] != POOL_OWNER or a[10] != TOKEN:
            continue
        pool, mint, quote, token_ata, quote_ata = a[5:10]
        if not all(map(valid_wallet,(pool,mint,quote))) or mint == quote:
            continue
        if mint not in metadata or (token_ata,mint) not in accounts or (quote_ata,quote) not in accounts:
            continue
        source,bps = PLATFORMS[a[3]]
        if source == 'transfer-tax':
            bps = taxes.get(mint,0)
            if not 0 < bps <= 10000:
                continue
        elif taxes.get(mint,0):
            continue
        info = metadata[mint]
        # Do not request a user-controlled metadata URL. Discovery attaches
        # artwork and adopted fee details from the separate indexed feed.
        rows[mint] = dict(mint=mint, pool=pool, quoteMint=quote,
                          quoteSymbol=SYMBOLS.get(quote,''), name=_label(info.get('name'),96),
                          symbol=_label(info.get('symbol'),32), created=int(tx['blockTime']),
                          status='new', source=source, bps=bps, pending=True, stream=True,
                          slot=tx['slot'], signature=signature)
    return list(rows.values())


# No network payload is ever executed. Only candidate signatures cross the
# process boundary. Closing the parent's stdin pipe also stops the child.
_JS = r"""
const platforms = JSON.parse(process.argv[1]);
if (typeof WebSocket === "undefined") process.exit(64);
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
process.stdout.on("error", () => process.exit(0));
const ws = new WebSocket("wss://api.mainnet-beta.solana.com/");
const subs = new Set();
let last = Date.now();
ws.onopen = () => platforms.forEach((id,i) => ws.send(JSON.stringify({
  jsonrpc:"2.0", id:i+1, method:"logsSubscribe",
  params:[{mentions:[id]}, {commitment:"confirmed"}]
})));
ws.onmessage = e => {
  let msg;
  try { msg = JSON.parse(e.data); } catch { return; }
  last = Date.now();
  if (msg.error) process.exit(2);
  if (msg.id && Number.isInteger(msg.result)) {
    subs.add(msg.result);
    if (subs.size === platforms.length) console.log("ready");
    return;
  }
  if (msg.method !== "logsNotification" || !subs.has(msg.params?.subscription)) return;
  const v = msg.params?.result?.value;
  if (v && !v.err && v.logs?.includes("Program log: Instruction: InitializeWithToken2022")
      && /^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(v.signature)) {
    console.log(v.signature);
  }
};
ws.onclose = ws.onerror = () => process.exit(1);
setTimeout(() => { if (subs.size !== platforms.length) process.exit(1); }, 12000);
setInterval(() => { if (Date.now()-last > 90000) process.exit(1); }, 15000);
"""


def _node():
    # A Finder launch may have a shorter PATH than an interactive terminal.
    for path in (shutil.which('node'), Path.home()/'.hermes/node/bin/node',
                 Path.home()/'.local/bin/node', '/opt/homebrew/bin/node', '/usr/local/bin/node'):
        if path and os.path.isfile(path) and os.access(path,os.X_OK):
            return str(path)
    return None


def _fetch(signature, stop):
    """Allow for propagation from the subscription node to the RPC reader."""
    for delay in (0, .45, 1.25):
        if stop.wait(delay):
            break
        try:
            tx = rpc('getTransaction', signature, {'encoding':'jsonParsed',
                     'commitment':'confirmed','maxSupportedTransactionVersion':1})
            return parse_launch(tx,signature)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                try:
                    wait = float(e.headers.get('Retry-After','15'))
                except (AttributeError, TypeError, ValueError):
                    wait = 15
                stop.wait(max(15,min(300,wait)))
                break
        except (ValueError, OSError, TypeError, KeyError, IndexError, AttributeError):
            pass
    return []


def start(publish):
    """Return a stop function with connected() and a ready threading.Event."""
    done = threading.Event()
    online = threading.Event()
    child = []

    def stop():
        done.set()
        for proc in child[:]:
            if proc.poll() is None:
                try:
                    proc.terminate()
                except OSError:
                    pass
        if threading.current_thread() is not thread:
            thread.join(timeout=5)
        atexit.unregister(stop)

    def listen():
        node = _node()
        if not node:
            return
        recent = collections.deque(maxlen=256)
        backoff = 2
        while not done.is_set():
            since = time.monotonic()
            try:
                with subprocess.Popen([node,'-e',_JS,json.dumps(list(PLATFORMS))],
                                      stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL,text=True,
                                      encoding="ascii",bufsize=1) as p:
                    child.append(p)
                    try:
                        if done.is_set():
                            return
                        for line in p.stdout:
                            if done.is_set():
                                return
                            sig = line.strip()
                            if sig == 'ready':
                                online.set()
                            elif SIGNATURE.fullmatch(sig) and sig not in recent:
                                recent.append(sig)
                                rows = _fetch(sig,done)
                                if rows and not done.is_set():
                                    publish(rows)
                                if done.wait(.55):
                                    return
                    finally:
                        online.clear()
                        child.clear()
                        if p.poll() is None:
                            p.terminate()
                if p.returncode == 64:
                    return
            except (OSError, ValueError, RuntimeError):
                online.clear()
            if time.monotonic()-since > 60:
                backoff = 2
            if done.wait(backoff):
                return
            backoff = min(60,backoff*2)

    stop.ready = online
    stop.connected = online.is_set
    thread = threading.Thread(target=listen,name='Stonk launch stream',daemon=True)
    atexit.register(stop)
    thread.start()
    return stop
