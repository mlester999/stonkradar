"""SOL round trips for every near-target market. No user account is sent in quotes."""
import base64, collections, math, struct, sys, threading, time
from functools import lru_cache
from urllib.parse import urlencode
from common import TOKEN, CURVE, POOL_OWNER, get, rpc, check, pubkey, valid_wallet, JUP, public_addresses
from estimate import TIERS, MIN_HOLD, OPS
from vaults import SOL, USDC, SPL

CPMM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C'
CP_AUTH='GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL'
CP_CONFIG={30:'9bVov41zAY4L81MkFzqPYirqyh2jDktxys2RdDd6Y4vq',100:'vzuWpAaK5JxW5nuL5n6AsKJwcNb6KBKD7GGgXJEZNoB'}
Q_URL=JUP+'swap/v2/order?'
FIXED_BUY=25.
NEAR=4.
# Ages are upper limits, even when an RPC provider is rate limiting the scanner.
HOLD_TTL=55
QUOTE_TTL=42
NETWORK_SOL=.00003
class NoRoute(ValueError):pass

def key(b,i):return pubkey(b[i:i+32])
def readacct(x,program):
    check(x and not x.get('executable') and x['owner']==program and x['data'][1]=='base64')
    return base64.b64decode(x['data'][0],validate=True)
def u64(b,i):return struct.unpack_from('<Q',b,i)[0]

def route(src,dst,amount):
    check(0<amount<2**64)
    # /order without a taker returns a comparison quote, never a transaction.
    params=dict(inputMint=src,outputMint=dst,amount=str(amount),slippageBps=50)
    try:q=get(Q_URL+urlencode(params))
    except Exception as exc:
        if getattr(exc,'code',0)==400:raise NoRoute() from exc
        raise
    if not q.get('outAmount') or not q.get('routePlan'):raise NoRoute()
    check(q['inputMint']==src and q['outputMint']==dst and q['swapMode']=='ExactIn')
    check(int(q['inAmount'])==amount and 0<int(q['outAmount'])<2**64)
    # Quoted final output includes the aggregator fee. Never add it a second time.
    fee=q.get('platformFee') or {}
    check(not q.get('taker') and not q.get('transaction') and int(q['slippageBps'])==50)
    check(0<=int(q.get('feeBps') or 0)<=100 and int(fee.get('feeBps') or 0)==int(q.get('feeBps') or 0))
    check(all(0<int(leg['bps'])<=10000 for leg in q['routePlan']))
    return q

def pair_leg(q,r,buy):
    m=r['mint']
    legs=[x['swapInfo'] for x in q['routePlan'] if x['swapInfo']['outputMint' if buy else 'inputMint']==m]
    if not legs:raise NoRoute()
    leg=legs[0]
    pool=leg['ammKey']
    if not all(x['ammKey']==pool and x['inputMint' if buy else 'outputMint']==r['quoteMint'] for x in legs):raise NoRoute()
    if r['status']=='graduated':
        if leg['label']!='Raydium CP' or not valid_wallet(pool):raise NoRoute()
    elif pool!=r['pool'] or leg['label']!='Raydium Launchlab':raise NoRoute()
    return pool

def quote_pair(r,size):
    sol=r['solUsd'];check(0<sol<1e7)
    started=time.time()
    amt=math.floor(size/sol*1e9)
    try:
        b=route(SOL,r['mint'],amt)
        pool=pair_leg(b,r,True)
    except NoRoute:return dict(at=time.time(),error='No verified buy route',pool=None)
    units=int(b['outAmount'])
    try:
        s=route(r['mint'],SOL,units)
        if pair_leg(s,r,False)!=pool:raise NoRoute()
    except NoRoute:return dict(at=time.time(),error='No verified sell route',pool=pool)
    # V2 order quotes carry no context slot. Bound the total read interval and
    # age them against the confirmed vault slot observed before the requests.
    finished=time.time()
    returned=int(s['outAmount'])
    check(0<=finished-started<9 and abs(finished-r['at'])<12 and 0<returned<=amt*1.02)
    return dict(at=started,pool=pool,sol=sol,slot=r['slot'],amount=amt,units=units,
                back=returned,loss=max(0,1-returned/amt),routeLen=max(len(b['routePlan']),len(s['routePlan'])))

def accounts(keys):
    d=rpc('getMultipleAccounts',keys,dict(encoding='base64',commitment='confirmed'))
    return d['context']['slot'],d['value']

@lru_cache(maxsize=300)
def cp_keys(pool):
    _,(first,)=accounts([pool])
    x=readacct(first,CPMM)
    check(len(x)==637 and x[:8]==bytes.fromhex('f7ede3f5d7c3de46'))
    return x[:328]

def cp_info(r,pool):
    # Cache only immutable account keys. Fetch every reserve, fee and supply in a single slot.
    x=cp_keys(pool)
    config,va,vb=key(x,8),key(x,72),key(x,104)
    slot,(live,ca,ta,tb,ma)=accounts([pool,config,va,vb,r['mint']])
    b=readacct(live,CPMM);c=readacct(ca,CPMM)
    check(len(b)==637 and b[:328]==x[:328] and not (b[329]&4))
    check(c[:8]==bytes.fromhex('daf42168cbcb2b6f') and len(c)>=116)
    aa,ab=key(b,168),key(b,200)
    check({aa,ab}=={r['mint'],r['quoteMint']})
    pair=[]
    for i,(tk,mint) in enumerate(((ta,aa),(tb,ab))):
        program=key(b,232+32*i)
        check(program in (TOKEN,SPL))
        vault=readacct(tk,program)
        check(key(vault,0)==mint and key(vault,32)==CP_AUTH and vault[108]==1)
        reserve=u64(vault,64)-sum(u64(b,off+i*8) for off in (341,357,397))
        dec=b[331+i];check(0<=dec<=18 and reserve>0)
        pair.append((reserve/10**dec,dec,(va,vb)[i],u64(vault,64)))
    (x,dec,base_vault,inv),(y,prec,_,_)=pair if aa==r['mint'] else pair[::-1]
    raw=readacct(ma,TOKEN)
    check(dec==raw[44] and prec==r['decimals'] and raw[45]==1)
    fee=(u64(c,12)+(u64(c,108) if b[390] else 0))/1e6
    check(0<fee<.2)
    return dict(x=x,y=y,dec=dec,vault=base_vault,fee=fee,supply=u64(raw,36),reserve=inv,slot=slot)

def scan(r,cp_pool=None):
    mint=r['mint']
    grad=r['status']=='graduated'
    if grad:
        if not cp_pool:
            cp_pool=public_addresses([dict(config=CP_CONFIG[r['bps']],mint=mint,quote=r['quoteMint'])])[0]
            if not cp_pool:raise NoRoute()
        meta=cp_info(r,cp_pool)
        target,auth,supply=meta['vault'],CP_AUTH,meta['supply']
    else:
        check(r.get('curve') and r.get('vaultA') and r.get('platform')==TIERS[r['bps']][0])
        meta=None;target=r['vaultA'];auth=POOL_OWNER;supply=int(r['supplyRaw'])
    args=dict(encoding='base64',commitment='confirmed',withContext=True,
              dataSlice={'offset':32,'length':40},filters=[{'memcmp':{'offset':0,'bytes':mint}}])
    d=rpc('getProgramAccounts',TOKEN,args)
    owners=collections.Counter()
    inventory=0;total=0
    for rec in d['value']:
        raw=base64.b64decode(rec['account']['data'][0],validate=True)
        check(len(raw)==40)
        amt=u64(raw,32)
        if not amt:continue
        owner=pubkey(raw[:32]);total+=amt
        if rec['pubkey']==target:
            check(owner==auth);inventory=amt
        if owner not in (POOL_OWNER,CP_AUTH):owners[owner]+=amt
    check(0<inventory<=supply and .98*supply<=total<=supply)
    if grad:check(abs(meta['reserve']-inventory)<max(2,inventory*.025))
    return dict(slot=d['context']['slot'],at=time.time(),cp=meta,cpPool=cp_pool if grad else None,
                owners=dict(owners),inventory=inventory)

def kind(r,now):
    return r.get('source')=='trading-fees' and r.get('bps') in TIERS and r.get('pot') is not None and abs(r.get('at',0)-now)<12 and bool(r.get('fx')) and (r.get('curve') or r.get('status')=='graduated')

def evaluate(r,opts,scan_data,quotes,now=None,wallet=None):
    """Reprice aggregate holders and the actual quoted round trip against this vault tick."""
    now=time.time() if now is None else now
    result=dict(calc=None,connectedTokens=None,connectedUsd=None,wallets=None,total=None,reason='Reading balances',quoteState='waiting',asOf=r.get('at'),funded=r.get('funded'))
    def stop(reason):
        result['reason']=reason
        return result
    if not kind(r,now):return stop('Waiting for a confirmed pool and price')
    h=scan_data; q=quotes
    grad=r.get('status')=='graduated'
    if q and not 0<=now-q['at']<QUOTE_TTL:q=None
    if not h or not 0<=now-h['at']<HOLD_TTL or abs(h['slot']-r['slot'])>165 or grad!=bool(h['cp']):
        return stop((q or {}).get('error') or 'Checking eligible balances')
    if grad:
        cp=h['cp']
        if q and q.get('pool') and q['pool']!=h['cpPool']:return stop('Checking the new swap pool')
        x,y,dec,fee=cp['x'],cp['y'],cp['dec'],cp['fee']
    else:
        x,y=r['curve'];dec=r['baseDecimals'];fee=TIERS[r['bps']][1]
        sold=r['realARaw']
        if abs(r['supplyRaw']-h['inventory']-sold)>max(1,.02*sold):return stop('Supply changed · refreshing')
    price=r['fx']*y/x;sc=10**dec
    check(0<price<1e8 and 0<=r['funded']<=r['pot'] and math.isfinite(r['pot']))
    values=[v/sc*price for v in h['owners'].values() if v]
    eligible=[v for v in values if v>=MIN_HOLD]
    total=sum(eligible)
    old=opts.get('held',0) if not wallet else h['owners'].get(wallet,0)/sc*price
    if wallet:
        result.update(connectedTokens=h['owners'].get(wallet,0)/sc,connectedUsd=old)
    result.update(price=price,feeRate=fee,decimals=dec,swapPool=h.get('cpPool') if grad else r['pool'],wallets=len(eligible),owners=len(values),total=total,topShare=max(eligible)/total if total else None,
                  scanAt=h['at'],marketCap=price*(h['cp']['supply'] if grad else r['supplyRaw'])/sc)
    if old>=MIN_HOLD and old>total+.00001:return stop('Held amount exceeds eligible balances')
    size=opts['buy'];sol=r.get('solUsd')
    if not sol:return stop('Waiting for SOL price')
    spend=size*(1-fee)/r['fx']
    direct=x*spend/(y+spend)
    if not grad and (spend>=r['remainingQuote'] or direct*sc>=r['totalSellARaw']-r['realARaw']):
        return stop('Buy would cross graduation')
    # No usable exit can qualify as an opportunity. Show a clearly labelled upper bound when possible.
    why='Checking SOL round trip' if not q else q.get('error')
    quoted=False
    fee_floor=size*(1-(1-fee)**2)
    cost=fee_floor
    tokens=direct
    if q and not why:
        if (abs(r['slot']-q['slot'])>130 or abs(sol/q['sol']-1)>.02 or
                abs(q['amount']*q['sol']/1e9-size)>.001 or q['units']/sc>direct*1.055):
            why='Price changed · refreshing SOL route'
        else:
            tokens=q['units']/sc;cost=max(cost,size*q['loss']);quoted=True
            result.update(quoteAt=q['at'],exitUsd=size*(1-q['loss']),entrySol=q['amount']/1e9,exitSol=q['back']/1e9)
    # Price both directions independently against the current pool reserves.
    # This cannot verify the SOL conversion, an executable exit or future liquidity.
    # Never show a modeled profit when Jupiter explicitly found no usable route.
    modeled=not quoted and not (why or '').startswith('No verified')
    if modeled:
        sell_input=direct*(1-fee)
        pool_return=r['fx']*y*sell_input/(x+sell_input)
        cost=max(fee_floor,size-pool_return)
    extras=opts['extra']+2*size*opts['route']/100+sol*NETWORK_SOL
    cost+=extras
    position=tokens*price*(1-opts['route']/100)
    after=old+position
    prior=old if old>=MIN_HOLD else 0
    share=after/(max(0,total-prior)+after) if after>=MIN_HOLD else 0.
    gain=max(0.,share-(prior/total if prior and total else 0.))*(1-OPS)
    funded=gain*r['funded'];added=gain*r['pot']
    # A first holder can theoretically receive everything. Flag the assumption and disallow automation.
    price_live=all(type(r.get(k)) is int and abs(r[k]-r['slot'])<=95 for k in ('assetPriceSlot','solPriceSlot'))
    reliable=bool(quoted and total and price_live and not r.get('unregistered'))
    calc=dict(after=after,eligible=after>=MIN_HOLD,share=share,fees=fee_floor,costs=cost,added=added,
              settled=funded,full=share*(1-OPS)*r['pot'],net=added-cost,fundedNet=funded-cost,
              required=cost/gain if gain else None,quoted=quoted,modeled=modeled,confirmed=reliable,
              covered=bool(reliable and funded>cost and r['funded']>=5 and after>=MIN_HOLD),
              gain=gain,extras=extras)
    result.update(calc=calc,position=position,quoteState='fresh' if quoted else 'unavailable' if why and why.startswith('No verified') else 'waiting')
    return stop(why or ('No current eligible holders' if not total else 'Fees only · vault unconfirmed' if r.get('unregistered') else 'SOL round trip' if price_live else 'Price refresh due'))

def summary(d):
    c=d.get('calc') or {}
    return dict(gain=c.get('gain'),total=d.get('total'),price=d.get('price'),net=c.get('net'),fundedNet=c.get('fundedNet'),share=c.get('share'),costs=c.get('costs'),
                reward=c.get('added'),required=c.get('required'),eligible=c.get('eligible'),wallets=d.get('wallets'),
                owners=d.get('owners'),modeled=c.get('modeled',False),quoted=c.get('quoted',False),confirmed=c.get('confirmed',False),
                covered=c.get('covered',False),quoteState=d.get('quoteState'),reason=d.get('reason'),
                scanAt=d.get('scanAt'),quoteAt=d.get('quoteAt'),cap=d.get('marketCap'))

class Book:
    def __init__(self,app):
        self.app=app
        self.holders={};self.routes={}
        self.attempts={'quote':{},'scan':{}}
        self.failed_quotes=0
    def route_health(self,success):
        # A missing route for an individual coin is a valid reply. An unreachable
        # provider is different and should put positive alerts on hold across coins.
        if success:
            self.failed_quotes=0
            self.app.last.pop('quotePaused',None)
        else:
            self.failed_quotes+=1
            if self.failed_quotes>=2:self.app.last['quotePaused']=int(time.time())
    def candidates(self,now):
        a=self.app;rows=[]
        for m in a.section:
            r=a.rows.get(m)
            if not r or not kind(r,now):continue
            active=m==a.active
            if not (active or m in a.pins or r['pot']>=min(3.75,a.cfg['threshold'])):continue
            rows.append(r)
        return rows

    def select(self,job,now):
        a=self.app
        scores=[]
        for r in self.candidates(now):
            m=r['mint'];active=m==a.active
            warm=r['pot']<min(NEAR,a.cfg['threshold']) and m not in a.pins
            small=(r.get('cap') or math.inf)<=5000
            # While funded, prefer pools approaching a crossing inside the user's
            # limits. These prices only prime the cache. The worker rechecks everything.
            limits=getattr(a,'bot_limits',None)
            # Reuse the existing refresh budget for paper candidates only
            # when a real trading session or wallet does not need it.
            if not limits and not a.owner:
                limits=getattr(a,'paper_limits',None)
            rank=r.get('rank') or {}
            cap=rank.get('cap') or r.get('cap')
            holders=rank.get('wallets')
            candidate=bool(limits and not getattr(a,'bot_mint','') and not r.get('unregistered') and
                (r.get('pot') or 0)>=3.75 and (r.get('funded') or 0)<5 and
                cap and 0<cap<=limits['cap'] and (holders is None or limits['holders'] is None or 0<holders<=limits['holders']))
            sizes=[FIXED_BUY]
            if active and a.cfg['buy']!=FIXED_BUY:sizes.insert(0,a.cfg['buy'])
            for amount in (sizes if job=='quote' else [0]):
                k=(m,amount)
                if job=='quote' and not r.get('solUsd'):continue

                last=self.attempts[job].get(k,0)
                # Give an unpriced candidate priority, then rotate by age. Avoid starving large pools.
                age=now-last
                period=(6 if active else 14 if small else 22) if job=='scan' else (12 if active and a.owner else 25 if active else 28 if small else 36)
                if warm and not active:period=36
                if candidate and (job=='scan' or amount==FIXED_BUY):period=8 if job=='scan' else 15.4
                if job=='scan' and r.get('rank',{}).get('reason','').startswith('Supply changed'):
                    period=3 if active else min(8,period)
                if age<period:continue
                priority=(100 if not last else min(200,age/period))
                if not last:priority+=(10 if active else 0)+(4 if small else 0)-(8 if warm else 0)
                if last and age>=32 and not warm:priority+=40
                if job=='quote':
                    # Quote one selection frequently enough to review an order while
                    # leaving bounded capacity for new low-cap and overdue markets.
                    if active and a.owner and amount==FIXED_BUY:priority+=140
                    elif active and (not last or age>=30):priority+=70
                    elif not warm and (small or m in a.pins):priority+=6
                    rank=r.get('rank') or {}
                    if not warm and not r.get('unregistered') and (rank.get('net') or 0)>0:priority+=14
                    if last and age>=90:priority+=50
                elif active and last and not warm and age>=9:priority+=50
                if candidate and (job=='scan' or amount==FIXED_BUY):
                    # A modeled loss may improve when a larger deposit lands. Keep
                    # a rotation for other markets instead of starving the entire list.
                    priority+=22 if job=='scan' else 92
                    if (rank.get('net') or 0)>0 or (rank.get('required') or math.inf)<7:
                        priority+=80
                    if job=='quote' and not holders:priority-=68
                scores.append((priority,-abs(5-r['pot']),k,r.copy()))
        if scores:
            _,_,k,r=max(scores,key=lambda item:item[:2])
            self.attempts[job][k]=now
            return k,r
    def values(self,r,now,detail=False):
        a=self.app;m=r['mint']
        amount=a.cfg['buy'] if detail else FIXED_BUY
        opts=dict(a.cfg,buy=amount,held=a.cfg['held'] if m==a.active else 0)
        try:
            quotes=self.routes.get((m,amount))
            if a.last.get('quotePaused'):quotes=dict(at=now,error='SOL quotes delayed')
            return evaluate(r,opts,self.holders.get(m),quotes,now,a.wallet)
        except (ValueError,KeyError,TypeError,ArithmeticError,OverflowError):
            return dict(reason='Inconsistent pool data',calc=None)
    def refresh(self,ms=None):
        a=self.app;now=time.time()
        for m in ms if ms is not None else list(a.section):
            r=a.rows.get(m)
            if not r:continue
            if not kind(r,now):r.pop('rank',None)
            elif m==a.active or m in self.holders or r['pot']>=min(4.,a.cfg['threshold']):
                r['rank']=summary(self.values(r,now))
            if m==a.active:a.detail=self.values(r,now,True) if kind(r,now) else {}
    def run(self,job):
        a=self.app;last_clean=0
        while not a.stop.is_set():
            now=time.time()
            with a.cv:
                task=self.select(job,now)
                if now-last_clean>50:
                    last_clean=now
                    keep=set(a.section)
                    cache=self.holders if job=='scan' else self.routes
                    for k in list(cache):
                        if (k if job=='scan' else k[0]) not in keep or now-cache[k]['at']>90:cache.pop(k,None)
                    for k,t in list(self.attempts[job].items()):
                        if now-t>180:self.attempts[job].pop(k,None)
            if not task:
                a.stop.wait(.27);continue
            k,r=task;m=k[0]
            delay=(1.24 if r.get('status')=='graduated' else .76) if job=='scan' else 7.65
            try:
                if job=='quote':value=quote_pair(r,k[1])
                else:value=scan(r,(self.routes.get((m,FIXED_BUY)) or {}).get('pool'))
                with a.cv:
                    if job=='scan':self.holders[m]=value
                    else:
                        self.route_health(True)
                        self.routes[k]=value
                    self.refresh([m])
                    if m in a.rows and a.cfg['mode']=='positive':a.signal(a.rows[m],None,time.time())
                    a.wake()
            except Exception as err:
                if job=='quote' and isinstance(err,OSError):
                    with a.cv:
                        self.route_health(False)
                        if self.failed_quotes==2:
                            self.refresh()
                            a.wake()
                    delay=max(delay,min(9,self.failed_quotes*1.65))
                if '--debug' in sys.argv:print('rank',job,m[:5],type(err).__name__,getattr(err,'code',''),flush=True)
                if getattr(err,'code',0)==429:
                    try:delay=min(90,max(12,int((err.headers or {}).get('Retry-After','15'))))
                    except Exception:delay=15
            a.stop.wait(max(.12,delay-(time.time()-now)))
    def start(self):
        for job in ('scan','quote'):
            threading.Thread(target=self.run,args=(job,),name='ranking-'+job,daemon=True).start()
