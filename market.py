"""A single read-only scanner shared by all local tabs."""
import collections, datetime, math, re, threading, time, sys, urllib.error
import common, ranking, stream, vaults
from common import SF, JUP, get, valid_wallet
V2='https://stonkfun.xyz/api/v2/'
COMPUTE='2KP156mkU9rmCYBjosQ6QqUpHMi7Q7owkqMPTLnxWHhg'
LIMIT=130
TARGET=5.
DEFAULT=dict(common.DEFAULT,arm=0.,launch=False)
CDN=('static.datapi.jup.ag','axiom-sol-v2.sfo3.cdn.digitaloceanspaces.com','cdn.tokencdn.xyz','gateway.irys.xyz','cdn2.levitatingbananatree.xyz','metadata.jup.ag')
ART=re.compile('https://(?:'+'|'.join(re.escape(x) for x in CDN)+r')/[-a-zA-Z0-9_/.?=%&]+$')
PUBLIC='mint symbol name quoteSymbol created source bps cap volume image status pending stream vault at funded fees units feeUnits fx pot lastPayout signature payoutSig noted collected curveOK unregistered feeVault solUsd usdcUsd solPriceSlot assetPriceSlot quoteMint pool decimals baseDecimals slot fundedSince lastDrop registry payoutUnits payoutAt payoutStart'.split()

def epoch(iso):
    return int(datetime.datetime.fromisoformat(iso.replace('Z','+00:00')).timestamp())
def label(x):
    return re.sub(r'[\x00-\x1f\u202a-\u202e\u2066-\u2069]','',str(x or '')).strip()[:72]
def amount(x):
    return x if type(x) in (int,float) and math.isfinite(x) and x>=0 else None
def art(s):
    if s and isinstance(s,str) and len(s)<400 and ART.fullmatch(s):return s
def normalize(t,recent=False):
    q=t.get('quote') or {}
    m=t.get('market') or t
    f=int(t.get('rewardRateBps') or t.get('feeRewardBps') or 0)
    source=t.get('rewardSource') or ('trading-fees' if t.get('isRewardLaunch') and f in (30,100)
        else 'unknown' if t.get('isRewardLaunch') or t.get('mode')=='reward' else 'standard')
    v=dict(mint=t['mint'],pool=t['pool'],quoteMint=t.get('quoteMint') or q['mint'],
        quoteSymbol=label(t.get('quoteSymbol') or q.get('symbol')),name=label(t.get('name')),
        symbol=label(t.get('symbol')) or t['mint'][:6],created=epoch(t['createdAt']),
        cap=amount(m.get('marketCapUsd')),volume=amount(m.get('volume24hUsd')),
        image=art(t.get('imageUrl') or t.get('logoUrl')),bps=f,source=source,status=t.get('status') or 'new',
        pending=bool(recent and t.get('pending')))
    if not all(valid_wallet(v[k]) for k in ('mint','pool','quoteMint')):raise ValueError('Bad mint')
    return v

def valid_pot(row,now):
    return row.get('source')=='trading-fees' and amount(row.get('pot')) is not None and abs(now-row.get('at',0))<12

class Scanner:
    def __init__(self):
        self.cv=threading.Condition()
        self.stop=threading.Event()
        self.started=time.time()
        self.seq=0
        self.rows={}
        self.groups={}
        self.book={}
        self.last={}
        self.active=''
        self.bot_mint=''
        self.bot_limits=None
        self.paper_limits=None
        # A short journal for explaining signals between simulator samples.
        # These observations are never eligible to open a position by themselves.
        self.paper_deposits=collections.deque(maxlen=128)
        self.paper_seq=0
        self.pins=[]
        self.section=[];self.newest=[]
        self.cfg=DEFAULT.copy()
        self.owner=self.wallet=None
        self.lastActivity=0
        self.detail={}
        self.refresh=threading.Event()
        self.history={}
        self.moves=collections.deque(maxlen=160)
        self.alerts=collections.deque(maxlen=100)
        self.alertid=0
        self.triggered={}
        self.stream=None
        self.clients=collections.Counter()
        self.generation=0
        self.initial=True
        self.bookmarks=ranking.Book(self)
        self.historyPrices={}
        self.paidAlerts={}
        self.priorityMints=collections.deque(maxlen=70)
        self.lastLookup={}
        self.ranking=False
    def wake(self):
        self.seq+=1
        self.cv.notify_all()
    def invalidate(self):
        self.detail={}
        if self.ranking:self.bookmarks.refresh()
        self.generation+=1
        self.refresh.set()
        self.wake()
    def forget(self):
        if self.owner:
            self.owner=self.wallet=None
            self.alerts.clear()
            self.invalidate()
    def expire_idle(self):
        if self.owner and self.lastActivity and time.time()-self.lastActivity>=86400:
            self.forget()
            return True
        return False
    def select(self,mint):
        if mint==self.active:return
        self.active=mint
        self.cfg['held']=0
        self.initial=False
        self.invalidate()
    def catalog(self):
        with self.cv:return [dict(self.rows[k]) for k in self.section if k in self.rows]
    def selected(self):
        with self.cv:return dict(self.rows.get(self.active,{}))
    def arrange(self):
        now=time.time()
        newest=sorted(self.rows,key=lambda m:-self.rows[m]['created'])
        newest=[m for m in newest if m in self.groups.get('new',()) or m in self.groups.get('recent',()) or (self.rows[m].get('stream') and now-self.rows[m]['created']<10800) or m in self.groups.get('launch',())]
        self.newest=newest[:70]
        hot=[m for m in self.section if m in self.rows and valid_pot(self.rows[m],now) and self.rows[m]['pot']>=3]
        hot.sort(key=lambda m:abs(self.rows[m]['pot']-TARGET))
        order=[self.active,getattr(self,'bot_mint',''),*self.pins,COMPUTE,*newest[:12],*hot[:40],*self.groups.get('paid',[])[:24],*self.groups.get('curve',[])[:12],*self.groups.get('volume',[])[:15],
            *newest[:42],*self.groups.get('curve',[])[:55],*self.groups.get('volume',[])[:50],*newest,*self.groups.get('curve',[]),*self.groups.get('volume',[])]
        self.section=[m for m in dict.fromkeys(order) if m in self.rows and self.rows[m]['source']=='trading-fees' and self.rows[m]['bps'] in (30,100)][:LIMIT]
        if not self.active and self.section:
            self.active=COMPUTE if COMPUTE in self.section else self.section[0]
            self.invalidate()
        if self.initial and (now-self.started)>8 and not self.owner and not self.cfg['held']:
            # Open a priced example once. Never jump away after manual selection.
            possible=[m for m in self.section if valid_pot(self.rows[m],now) and self.rows[m]['pot']>=4]
            priced=[m for m in possible if self.rows[m].get('rank',{}).get('confirmed') and
                    self.rows[m]['rank'].get('net') is not None and now-(self.rows[m]['rank'].get('quoteAt') or 0)<35]
            if priced:
                best=max(priced,key=lambda m:self.rows[m]['rank']['net'])
                self.select(best)
                self.initial=False
            elif now-self.started>25:
                if possible:self.select(min(possible,key=lambda m:abs(self.rows[m]['pot']-TARGET)))
                self.initial=False
        if len(self.rows)>560:
            keep=set(order+self.newest+[self.active]+self.pins)
            for m in list(self.rows):
                if m not in keep and len(self.rows)>440:
                    self.historyPrices.pop(m,None);self.rows.pop(m);self.book.pop(m,None);self.history.pop(m,None);self.triggered.pop(m,None)
    def alert(self,r,kind,net=None):
        self.alertid+=1
        self.alerts.appendleft(dict(id=self.alertid,image=r.get('image'),quote=r.get('quoteSymbol'),kind=kind,mint=r['mint'],symbol=r['symbol'],at=int(time.time()),pot=r.get('pot'),early=bool(r.get('unregistered')),net=net,buy=25 if self.ranking else self.cfg['buy'],funded=r.get('funded'),crossed=r.get('fundedSince'),payoutAt=r.get('payoutAt')))
    def merge(self,group,values):
        with self.cv:
            keys=[]
            for row in values:
                m=row['mint'];keys.append(m)
                old=self.rows.get(m)
                if old:
                    if row['pool']!=old['pool'] or row['quoteMint']!=old['quoteMint']:continue
                    if 'at' in old:row.pop('slot',None)
                    row['created']=min(old['created'],row['created'])
                    if group in ('recent','stream','launch') and not old.get('pending'):
                        for k in ('status','pending','bps','source','cap','volume'):row.pop(k,None)
                    if old.get('source') in ('trading-fees','transfer-tax') and row.get('source')=='unknown':
                        row.pop('source',None);row.pop('bps',None)
                    if old.get('image','').startswith('https://static.datapi.'):row.pop('image',None)
                    if old.get('status')=='graduated':row['status']='graduated'
                    if row.get('status')=='graduated' and old['status']!='graduated':
                        for k in ('curve','fees','feeUnits','pot'):old.pop(k,None)
                    old.update({k:v for k,v in row.items() if v is not None and v!=''})
                else:
                    r=self.rows[m]={k:v for k,v in row.items() if v is not None}
                    if (r['created']>=self.started-1 or (group=='stream' and abs(time.time()-r['created'])<10)) and group in ('stream','launch','new','recent'):
                        r['noted']=int(time.time())
                        self.move(r,'launch',r['created'],sig=r.get('signature'))
                        if self.cfg['launch'] and self.cfg['mode']!='off':self.alert(r,'launch')
            if group!='stream':self.groups[group]=keys
            self.last[group]=int(time.time())
            self.arrange()
            self.wake()
    def move(self,r,kind,at,**fields):
        self.moves.appendleft(dict(mint=r['mint'],symbol=r['symbol'],quoteSymbol=r.get('quoteSymbol',''),at=at,kind=kind,**fields))
    def signal(self,r,prev,now):
        m=r['mint'];p=r.get('pot');cfg=self.cfg
        if not valid_pot(r,now):return
        triggers=self.triggered.setdefault(m,set())
        if prev is not None and r['units']<prev-1e-8:
            triggers.clear()
            r['lastDrop']=r['at']
            return
        if p<cfg['threshold']*.95:triggers.discard('near')
        if r['funded']<TARGET*.95:triggers.discard('funded')
        if now-r.get('lastDrop',0)<8 or cfg['mode']=='off' or p<cfg['threshold']:return
        if cfg['arm'] and (not r.get('lastPayout') or now-r['lastPayout']<cfg['arm']):return
        net=None
        if cfg['mode']=='positive':
            if self.ranking:
                if self.last.get('quotePaused'):return
                a=r.get('rank') or {}
                if not a.get('covered') or now-(a.get('quoteAt') or 0)>20 or now-(a.get('scanAt') or 0)>25:return
                net=a['fundedNet']
            else:
                a=self.detail.get('calc') or {}
                if m!=self.active or not a.get('covered') or self.detail.get('asOf',0)<now-10 or self.detail.get('funded')!=r['funded']:return
                net=a['net']
        # On the first read, show current rankings without sounding historical crossings.
        if not r.get('observed') and now-r['created']>20:
            if cfg['mode']!='positive':
                triggers.add('near')
                if r['funded']>=TARGET:triggers.add('funded')
            return
        if r['funded']>=TARGET and cfg['second'] and 'funded' not in triggers:
            triggers.update(('funded','near'));self.alert(r,'funded',net)
        elif 'near' not in triggers:
            triggers.add('near');self.alert(r,'near',net)
    def record_paid(self,r,stamp,amount=None,first=None):
        # A payment indicator needs a decoded router transaction.
        if stamp<r.get('payoutAt',0):return
        at=r.get('payoutAt',0)
        r['payoutAt']=stamp
        if first:r['payoutStart']=first
        elif stamp-at>5:r.pop('payoutStart',None)
        if amount is not None:r['payoutUnits']=amount
        elif stamp>at:r.pop('payoutUnits',None)
        m=r['mint']
        if (0<=time.time()-stamp<10 and stamp>=self.started and self.cfg['mode']=='all' and
            self.cfg['second'] and (m==self.active or m in self.pins) and stamp-self.paidAlerts.get(m,0)>12):
            self.alert(r,'paid')
            self.paidAlerts[m]=stamp
    def publish(self,updates):
        now=time.time()
        with self.cv:
            for m,u in updates.items():
                r=self.rows.get(m)
                if not r or u['slot']<r.get('slot',0) or m not in self.section:continue
                if r.get('vault') and u.get('unregistered'):continue
                if r.get('status')=='graduated' and u.get('curve'):continue
                old=r.get('units') if not r.get('unregistered') else None
                if u.get('unregistered') and r.get('unregistered'):old=0.
                if r.get('unregistered') and not u.get('unregistered') and m==self.active:self.invalidate()
                if old is not None and u['units']+1e-9<old:r.pop('fundedSince',None)
                if (old is not None and r.get('source')=='trading-fees' and not r.get('unregistered')
                    and not u.get('unregistered') and r.get('vault') and r.get('registry')
                    and u.get('vault',r['vault'])==r['vault'] and u.get('fx')
                    and old*u['fx']<TARGET<=u['units']*u['fx'] and u['slot']>r.get('slot',0)):
                    self.paper_seq+=1
                    self.paper_deposits.append(dict(id=self.paper_seq,mint=m,symbol=r['symbol'],
                        vault=r['vault'],slot=u['slot'],at=u['at'],funded=u['units']*u['fx'],
                        units=u['units'],gap=u['at']-r.get('at',0)))
                if (old is not None and u['units']>old and not u.get('unregistered') and
                    u.get('fx') and (r.get('funded') or 0)<TARGET and old*u['fx']<TARGET<=u['funded']
                    and 0<=u['at']-r.get('at',0)<=8 and abs(now-u['at'])<8):
                    r['fundedSince']=u['at']
                if u.get('payoutSig') and u.get('lastPayout') and u['lastPayout']>r.get('payoutAt',0):
                    self.record_paid(r,u['lastPayout'],u.get('payoutUnits'))
                u.pop('payoutUnits',None)
                if u.get('lastPayout',0)<=r.get('lastPayout',0):
                    u.pop('lastPayout',None);u.pop('payoutSig',None)
                r.update(u)
                r['curveOK']=bool(r.get('curve'))
                r['pot']=None if r.get('funded') is None else r['funded']+(r.get('fees') or 0)
                if old is not None and abs(old-r['units'])>1e-9:
                    kind='in' if r['units']>old else 'out'
                    if kind=='in':r['collected']=u['at']
                    self.move(r,kind,u['at'],amount=abs(r['units']-old),post=r['units'],usd=abs(r['units']-old)*r['fx'] if r['fx'] else None)
                    if m==self.active:self.invalidate()
                if self.ranking:self.bookmarks.refresh([m])
                self.signal(r,old,now)
                if valid_pot(r,now):r['observed']=True
            self.wake()
    def history_update(self,m,events):
        with self.cv:
            self.history[m]=events
            if m in self.rows:
                recent=[]
                for e in events:
                    if e['kind']=='paid':
                        if recent and recent[0]['at']-e['at']>5:break
                        recent.append(e)
                    elif recent:break
                if recent:
                    e=recent[0];r=self.rows[m]
                    if e['at']>=r.get('lastPayout',0)-3:r.update(lastPayout=max(r.get('lastPayout',0),e['at']),payoutSig=e['sig'])
                    units=sum(v.get('amount',0) for v in recent)
                    first=next((v['at'] for v in recent if 'delay' in v),None)
                    self.record_paid(r,e['at'],units or None,first)
            self.wake()
    def fetch(self,group,path):
        d=get(path)
        if d.get('degraded'):raise ValueError('Feed delayed')
        if group=='recent':
            values=d['pools']
            if time.time()-epoch(d['generatedAt'])>45:raise ValueError('Feed delayed')
        elif group=='launch':values=d['data']['launches']
        elif group in ('compute','lookup','past'):values=[d['data']['token']]
        else:values=d['data']['tokens']
        rows=[]
        for t in values:
            try:rows.append(normalize(t,group=='recent'))
            except (KeyError,TypeError,ValueError,OverflowError):continue
        self.merge(group,rows)
        return rows
    def metadata(self):
        now=time.time()
        with self.cv:
            seq=list(dict.fromkeys([self.active,*self.newest[:20],*self.section,*self.newest]))
            wanted=[m for m in seq if m in self.rows and now-self.book.get(m,0)>600 and not self.rows[m].get('image','').startswith('https://static.datapi.')][:40]
            if not wanted:return
            for m in wanted:self.book[m]=now
        a=get(JUP+'tokens/v2/search?query='+','.join(wanted))
        with self.cv:
            for x in a:
                m=x.get('id')
                if m in wanted and m in self.rows and art(x.get('icon')):self.rows[m]['image']=x['icon']
                if m in wanted and m in self.rows and x.get('createdAt') and x.get('launchpad')=='stonkfun':
                    self.rows[m]['created']=min(self.rows[m]['created'],epoch(x['createdAt']))
            self.wake()
    def payout_prices(self):
        r=self.selected()
        if not r or not r.get('vault'):return
        m=r['mint']
        d=get(V2+'tokens/'+m+'/rewards/payouts?limit=100')
        prices={}
        for e in d.get('rows',()):
            if e.get('assetMint')==r['quoteMint'] and amount(e.get('priceUsd')):prices[e['signature']]=e['priceUsd']
        with self.cv:
            self.historyPrices[m]=prices
            self.wake()
    def payouts(self):
        d=get(V2+'rewards/launches?sort=recent&limit=100')
        with self.cv:
            public=[]
            for x in d['rows']:
                if valid_wallet(x.get('mint')):
                    public.append(x['mint'])
                r=self.rows.get(x['mint'])
                if r and x.get('lastPayoutAt') and x['asset']['mint']==r['quoteMint']:
                    at=epoch(x['lastPayoutAt'])
                    if at>r.get('lastPayout',0):
                        r['lastPayout']=at
                        if abs(at-r.get('payoutAt',0))>3:
                            r.pop('payoutSig',None);r.pop('payoutUnits',None)
            self.groups['paid']=public
            self.priorityMints.clear()
            self.priorityMints.extend(m for m in public[:35] if m not in self.rows and time.time()-self.lastLookup.get(m,0)>120)
            self.arrange()
            self.wake()
    def recent_paid_lookup(self):
        with self.cv:
            now=time.time()
            if (common.valid_wallet(self.bot_mint) and self.bot_mint not in self.rows and
                    now-self.lastLookup.get(self.bot_mint,0)>15):
                self.priorityMints.appendleft(self.bot_mint)
                self.lastLookup.pop(self.bot_mint,None)
            while self.priorityMints:
                m=self.priorityMints.popleft()
                if m not in self.rows and now-self.lastLookup.get(m,0)>120:break
            else:return
            self.lastLookup={k:t for k,t in self.lastLookup.items() if now-t<=120}
            self.lastLookup[m]=now
        self.fetch('past',SF+'tokens/'+m)
    def start(self):
        import flow
        self.newest=[]
        def loop(name,delay,job,wait):
            while not self.stop.wait(wait):
                start=time.monotonic();wait=delay
                try:job()
                except Exception as e:
                    if '--debug' in sys.argv:print(name,type(e).__name__,getattr(e,'code',''),flush=True)
                    if getattr(e,'code',0)==429:wait=max(30,delay)
                wait=max(.3,wait-(time.monotonic()-start))
        def task(name,delay,job,wait=0):
            threading.Thread(name=name,target=loop,args=(name,delay,job,wait),daemon=True).start()
        def feed(name,path,interval,wait=0):
            task(name,interval,lambda:self.fetch(name,path),wait)
        self.stream=stream.start(lambda rows:self.merge('stream',rows))
        feed('recent',V2+'launches/recent?limit=100',1.6)
        feed('new',SF+'tokens?sort=newest&pageSize=100',14)
        feed('curve',SF+'tokens?mode=reward&sort=volume&status=new&pageSize=100',36)
        feed('volume',SF+'tokens?mode=reward&sort=volume&pageSize=100',44)
        feed('compute',SF+'tokens/'+COMPUTE,75)
        feed('launch',SF+'launches?pageSize=100',22,1)
        task('art',30.5,self.metadata,2)
        task('payouts',34,self.payouts,3)
        task('recent-payouts',4,self.recent_paid_lookup,5)
        self.vstop=vaults.start(self.catalog,self.publish)
        self.fstop=flow.start(self.selected,self.history_update)
        self.ranking=True
        self.bookmarks.start()
        task('payout-prices',18,self.payout_prices,2)
        def idle():
            with self.cv:self.expire_idle()
        task('wallet-expiry',20,idle,20)
    def close(self):
        self.stop.set();self.refresh.set()
        if self.stream:self.stream()
        if hasattr(self,'fstop'):self.fstop.set()
        if hasattr(self,'vstop'):self.vstop.set()
        with self.cv:self.wake()
    def snapshot(self,client=''):
        hidden=bool(self.owner and client!=self.owner)
        now=time.time()
        keys=dict.fromkeys([self.active,*self.pins,*self.newest,*self.section,*self.groups.get('curve',[]),*self.groups.get('volume',[]),*self.groups.get('new',[])])
        rows=[]
        for m in keys:
            r=self.rows.get(m)
            if not r:continue
            obj={k:r[k] for k in PUBLIC if k in r}
            # The index records its ingestion time, which can be a few seconds after the block.
            if r.get('payoutUnits') and r.get('fx') and abs(r.get('lastPayout',0)-r.get('payoutAt',0))<=3 and valid_pot(r,now):
                obj['payoutUsd']=r['payoutUnits']*(self.historyPrices.get(m,{}).get(r.get('payoutSig')) or r['fx'])
            if m in self.section and not hidden and valid_pot(r,now) and r.get('rank'):
                obj['rank']=r['rank']
            rows.append(obj)
        selected=self.rows.get(self.active,{})
        fresh=valid_pot(selected,now) and now-self.detail.get('asOf',0)<12 and (selected.get('curve') or selected.get('status')=='graduated')
        return dict(rows=rows,section=self.section,newest=self.newest,pins=self.pins,active=self.active,settings=dict(self.cfg,held=0) if hidden else self.cfg,
          state={} if hidden or not fresh else self.detail,connected=bool(self.owner and self.owner==client),elsewhere=hidden,
          version=self.seq,stamp=int(now),live=self.last,stream=bool(self.stream and self.stream.ready.is_set()),
          moves=list(self.moves)[:75],events=[dict(e,paidFx=self.historyPrices.get(self.active,{}).get(e['sig'])) for e in self.history.get(self.active,[])],alerts=[] if hidden else list(self.alerts))
