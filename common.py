"""Shared validation and public data requests for StonkRadar."""
import sys, json, os, urllib.request, urllib.error, datetime, threading, time, base64, struct, collections
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import http.client, gzip

POOL_OWNER='WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh'
CURVE='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'
TOKEN='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
CLOCK='SysvarC1ock11111111111111111111111111111111'
RPC='https://api.mainnet-beta.solana.com'
SF='https://stonkfun.xyz/api/public/v1/'
JUP='https://api.jup.ag/'
DEFAULT=dict(buy=25.0,held=0.0,extra=0.0,route=0.0,arm=240,threshold=4.0,mode='all',second=True,sound=True)

BASE58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

def valid_wallet(s):
    """A canonical base58-encoded 32-byte public address, never a secret."""
    if not isinstance(s,str) or not 32<=len(s)<=44:return False
    n=0
    for ch in s:
        i=BASE58.find(ch)
        if i<0:return False
        n=n*58+i
    return n.bit_length()<=256 and pubkey(n.to_bytes(32,'big'))==s

def config(v):
    if not isinstance(v,dict):raise ValueError('Expected an object')
    out=DEFAULT.copy()
    for k,lo,hi in [('buy',.01,1e6),('held',0,1e8),('extra',0,1e4),('route',0,25),('arm',0,3600),('threshold',.01,1e5)]:
        x=float(v.get(k,out[k]))
        if not lo<=x<=hi: raise ValueError('Invalid '+k)
        out[k]=x
    for k in ('second','sound'):out[k]=bool(v.get(k,out[k]))
    if v.get('mode') in ('all','positive','off'):out['mode']=v['mode']
    wallet=v.get('wallet')
    if wallet is not None and wallet!='':
        if not valid_wallet(wallet):raise ValueError('Invalid public address')
        out['wallet']=wallet
    return out

_network=threading.local()
def get(url,payload=None,attempts=2):
    # Reuse a secure connection per worker to avoid repeated TLS setup and connection churn.
    from urllib.parse import urlsplit
    dest=urlsplit(url)
    if dest.scheme!='https' or dest.netloc not in ('stonkfun.xyz','api.mainnet-beta.solana.com','api.jup.ag'):raise ValueError('Unknown feed')
    if not hasattr(_network,'connections'):_network.connections={}
    body=json.dumps(payload).encode() if payload is not None else None
    headers={'User-Agent':'StonkRadar/3.0','Accept':'application/json','Accept-Encoding':'gzip'}
    if body:headers['Content-Type']='application/json'
    # The keyless Price, Tokens and Swap APIs share one rolling minute.
    # Reserve room for a user-initiated order review in the browser.
    jup=None
    if url.startswith(JUP):
        jup=_jupiter.get(url[len(JUP):].split('/')[0])
        check(jup is not None)
    for attempt in range(attempts):
        if jup:jup.wait()
        c=_network.connections.get(dest.netloc)
        if not c:
            c=http.client.HTTPSConnection(dest.netloc,timeout=5)
            _network.connections[dest.netloc]=c
        try:
            c.request('POST' if body else 'GET',dest.path+('?'+dest.query if dest.query else ''),body,headers)
            response=c.getresponse()
            raw=response.read(28_000_000)
            if response.status==429 and jup:
                for budget in _jupiter.values():budget.limited(response.headers)
            if response.status!=200:raise urllib.error.HTTPError(url,response.status,response.reason,response.headers,None)
            return json.loads(gzip.decompress(raw) if response.getheader('Content-Encoding')=='gzip' else raw)
        except (ConnectionError,http.client.HTTPException):
            c.close()
            if attempt+1>=attempts:raise
        except Exception:
            c.close()
            raise

# The same public-node method budget is shared by launch, ranking and vault workers.
# Keep trading requests outside this background queue. A 429 pauses the matching reads
# across workers, instead of starting multiple independent retries.
class ReadBudget:
    def __init__(self,limit,spread=0,window=10.25):
        self.window=window
        self.lock=threading.Lock()
        self.due=0
        self.stamps=collections.deque()
        self.limit=limit
        self.spread=spread
    def wait(self):
        while True:
            with self.lock:
                t=time.monotonic()
                while self.stamps and t-self.stamps[0]>=self.window:self.stamps.popleft()
                ready=max(self.due,self.stamps[0]+self.window if len(self.stamps)>=self.limit else t)
                if t>=ready:
                    self.stamps.append(t)
                    self.due=t+self.spread
                    return
            time.sleep(min(.45,max(.01,ready-t)))
    def limited(self,headers):
        try:cooldown=min(300,max(1,float((headers or {}).get('Retry-After',12))))
        except (ValueError,TypeError):cooldown=12
        try:cooldown=max(cooldown,min(300,float((headers or {}).get('x-ratelimit-reset',0))-time.time()+.5))
        except (ValueError,TypeError):pass
        with self.lock:self.due=max(self.due,time.monotonic()+cooldown)

# Up to 22 background requests per rolling minute. An order review may
# need two V2 builds plus a compact-route retry. Leave additional headroom.
_jupiter={'price':ReadBudget(4,15.15,60.5),'tokens':ReadBudget(2,30.3,60.5),
          'swap':ReadBudget(16,.10,60.5)}
_budgets={
    'getProgramAccounts':ReadBudget(9,.44),
    'getMultipleAccounts':ReadBudget(27,.055),
    'getTransaction':ReadBudget(9,.15),
    'getSignaturesForAddress':ReadBudget(15,.08),
}
def reserve_trading_reads(active):
    # Leave capacity for the short burst of verified reads at a deposit. The
    # public node and the local simulator use the same source IP as the scanner.
    for method,normal,reserved in (('getMultipleAccounts',27,19),('getProgramAccounts',9,7),
                                   ('getSignaturesForAddress',15,10),('getTransaction',9,6)):
        budget=_budgets[method]
        with budget.lock:budget.limit=reserved if active else normal

def rpc(method,*args):
    budget=_budgets.get(method)
    if not budget:raise ValueError('Read-only')
    budget.wait()
    try:
        d=get(RPC,dict(jsonrpc='2.0',id=1,method=method,params=args))
        if (d.get('error') or {}).get('code')==429:
            raise urllib.error.HTTPError(RPC,429,'RPC rate limit',{},None)
        if d.get('result') is None:raise ValueError('RPC unavailable')
        return d['result']
    except urllib.error.HTTPError as error:
        if error.code==429:budget.limited(error.headers)
        raise

def check(ok):
    if not ok:raise ValueError('Unexpected data')

def pubkey(n):
    s=''
    num=int.from_bytes(n,'big')
    while num:
        num,r=divmod(num,58)
        s=BASE58[r]+s
    return '1'*(len(n)-len(n.lstrip(bytes(1))))+s

def fee_vaults(pools):
    """Resolve publicly specified Raydium creator fee accounts using the Solana SDK."""
    if not pools:return []
    return public_addresses([base64.b64encode(b[333:365]+b[237:269]+b[205:237]).decode() if b and len(b)==429 else '' for b in pools])

def public_addresses(pools):
    import subprocess,shutil
    if not pools:return []
    node=shutil.which('node') or next((str(p) for p in [Path.home()/'.hermes/node/bin/node',Path('/opt/homebrew/bin/node'),Path('/usr/local/bin/node')] if p.exists()),None)
    if node:
        try:
            keys=pools
            data=subprocess.check_output([node,str(Path(__file__).with_name('fees.cjs'))],input=json.dumps(keys).encode(),timeout=4,stderr=subprocess.DEVNULL)
            out=json.loads(data)
            if len(out)==len(pools):return [v if valid_wallet(v) else None for v in out]
        except (OSError,ValueError,subprocess.SubprocessError):pass
    return [None]*len(pools)
