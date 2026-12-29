"""Read-only market data for the virtual account.

The client can ask about an existing public quote. It cannot supply a wallet,
mint, amount, RPC method or trade. No signer, funding path or transaction build.
"""
from collections import OrderedDict
from math import isfinite
from threading import Lock
import time
import common, flow, ranking
from bot_service import snapshot

FIELDS='mint symbol quoteSymbol quoteMint source vault registry slot units fx at solUsd funded cap payoutAt'.split()

def depth(row, book, now):
    """Small public snapshot for price-impact estimates, never a sell quote.

    LaunchLab pricing uses the virtual reserves. Keep actual limits separate.
    CPMM reserves come from the most recent scan of the same pool.
    """
    try:
        fx=row['fx']
        if not (0<fx and abs(now-row['at'])<=6 and
                abs(row['slot']-row['assetPriceSlot'])<=95):return None
        if row['status']=='graduated':
            h=book.holders[row['mint']]
            cp=h['cp']
            if not (cp and h.get('cpPool') and 0<=now-h['at']<=24 and
                    abs(cp['slot']-row['slot'])<=70):return None
            info=dict(kind='cpmm',base=cp['x'],usd=cp['y']*fx,supply=cp['supply']/10**cp['dec'],
                      fee=cp['fee'],pool=h['cpPool'],dec=cp['dec'])
        else:
            x,y=row['curve']
            scale=10**row['baseDecimals']
            info=dict(kind='curve',base=x,usd=y*fx,supply=row['supplyRaw']/scale,
                      fee=ranking.TIERS[row['bps']][1],pool=row['pool'],dec=row['baseDecimals'],
                      remaining=(row['totalSellARaw']-row['realARaw'])/scale,
                      raiseLeft=row['remainingQuote']*fx)
            if 'realBRaw' in row:info['cash']=row['realBRaw']/10**row['decimals']*fx
        if not (all(isfinite(v) and v>=0 for k,v in info.items() if k not in ('kind','pool')) and
                min(info['base'],info['usd'],info['supply'])>0 and info['fee']<.2):return None
        return info
    except (KeyError,TypeError,ArithmeticError,ValueError):return None

def events(row, kind, after, limit):
    headers=common.rpc('getSignaturesForAddress',row['vault'],{'limit':128,'commitment':'confirmed'})
    candidates=[v for v in headers if not v.get('err') and v.get('slot',0)>after
                and flow.SIG.fullmatch(v.get('signature') or '') and type(v.get('blockTime')) is int]
    for h in candidates[:limit]:
        if kind=='claim' and (h['slot']>row['slot'] or abs(time.time()-h['blockTime'])>7):continue
        tx=common.rpc('getTransaction',h['signature'],{'encoding':'jsonParsed','commitment':'confirmed',
                                                        'maxSupportedTransactionVersion':1})
        e=flow.decode(row,h,tx)
        if e and e['kind']==kind:
            yield dict(e,slot=h['slot'])

class PaperQuotes:
    def __init__(self,app):
        self.app=app
        self.cache=OrderedDict()
        self.positions=OrderedDict()
        self.lock=Lock()
        self.until=0.

    def market(self):
        # Always price a new $25 buy with zero existing holdings, even if
        # the scanner is displaying another size or has a wallet connected.
        with self.app.cv:
            now=time.time()
            data=snapshot(self.app,now)
            rows=[]
            for r in data['rows']:
                out={k:r[k] for k in FIELDS if k in r}
                book=self.app.bookmarks
                pool=depth(self.app.rows[r['mint']],book,now)
                if pool:out['depth']=pool
                rank=r.get('rank') or {}
                if rank:out['rank']=rank
                if rank.get('quoted') and abs(now-rank['quoteAt'])<=20:
                    quote=book.routes.get((r['mint'],25.))
                    if quote and pool and pool['pool']==quote.get('pool'):
                        out['buyQty']=quote['units']/10**pool['dec']
                if (rank.get('confirmed') and rank.get('eligible') and (rank.get('fundedNet') or 0)>0
                        and r.get('funded',0)>=5 and r.get('units') is not None and
                        abs(now-r['at'])<=6 and abs(now-rank['quoteAt'])<=20):
                    q=book.routes[(r['mint'],25.)]
                    key=r['mint']+'-'+str(r['slot'])+'-'+str(int(q['at']*1000))
                    # Bind the quote, the observed deposit and position size.
                    dec=pool['dec'] if pool else r.get('baseDecimals')
                    if not isinstance(dec,int) or not 0<=dec<=18:
                        rows.append(out)
                        continue
                    self.cache.setdefault(key,(now,r,dict(q,baseDec=dec)))
                    out['ref']=key
                rows.append(out)
            while self.cache and (len(self.cache)>512 or now-next(iter(self.cache.values()))[0]>1200):
                self.cache.popitem(last=False)
        return dict(rows=rows,at=now,solUsd=data['solUsd'])

    def read(self,action,key):
        # Expensive reads are bounded and separate from the scanner lock.
        with self.app.cv:
            cached=(self.cache if action=='entry' else self.positions).get(key)
            if not cached or action not in ('entry','payout','exit'):return {'error':'unknown'}
            first,r,q=cached
            now=time.time()
            if now-first>1200:return {'error':'expired'}
            live=self.app.rows.get(r['mint'],{}).copy()
            if not all(r[k]==live.get(k) for k in ('mint','vault','quoteMint','registry')):return {'error':'changed'}
            pool=depth(live,self.app.bookmarks,now)
            if pool and pool['pool']!=q['pool']:pool=None
        if not self.lock.acquire(blocking=False):return {'error':'busy'}
        try:
            if time.monotonic()<self.until:return {'error':'busy'}
            self.until=time.monotonic()+.65
            if action=='entry':
                if abs(now-r['at'])>6 or live.get('units')!=r['units']:return {'error':'late'}
                for e in events(r,'claim',max(0,r['slot']-40),5):
                    if (e['post']==r['units'] and abs(time.time()-e['at'])<=7 and
                            (e['post']-e['amount'])*r['fx']<5<=e['post']*r['fx']):
                        with self.app.cv:
                            latest=self.app.rows.get(r['mint'],{})
                            if latest.get('units')!=r['units'] or latest.get('vault')!=r['vault']:break
                            # Keep opened test positions while other quotes rotate.
                            self.positions[key]=cached
                            if len(self.positions)>32:self.positions.popitem(last=False)
                            return dict(slot=latest['slot'],depositSlot=e['slot'],sig=e['sig'],
                                        qty=q['units']/10**q['baseDec'],solSpent=q['amount']/1e9,
                                        extras=r['extra']+50*r['route']/100+r['solUsd']*ranking.NETWORK_SOL,
                                        depth=pool)
                return {'error':'unverified'}
            if action=='payout':
                for e in events(r,'paid',r['slot'],6):
                    return e
                return {'error':'unverified'}
            # Quote the actual virtual quantity, even if the vault has emptied
            # and the coin is no longer in the near-target ranking.
            if not (live.get('solUsd') and abs(now-live.get('at',0))<=6
                    and abs(live['solPriceSlot']-live['slot'])<=95):return {'error':'stale'}
            sale=ranking.route(r['mint'],ranking.SOL,q['units'])
            if ranking.pair_leg(sale,r,False)!=q['pool']:return {'error':'changed'}
            if time.time()-now>8:return {'error':'stale'}
            extra=r['extra']+50*r['route']/100+live['solUsd']*ranking.NETWORK_SOL
            proceeds=int(sale['outAmount'])/1e9
            if not (isfinite(proceeds) and proceeds>0):return {'error':'route'}
            return dict(sol=proceeds,solUsd=live['solUsd'],extras=extra,at=now,depth=pool)
        except ranking.NoRoute:
            return {'error':'route'}
        except Exception:
            return {'error':'offline'}
        finally:
            self.lock.release()
