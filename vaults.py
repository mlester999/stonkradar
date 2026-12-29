"""Batch reads of Stonk's trade-funded reward accounts. Every network call is read only."""
import base64
import datetime
import struct
import sys
import threading
import time
from common import rpc, get, pubkey, check, valid_wallet, CURVE, TOKEN, CLOCK, SF, JUP, fee_vaults

ROUTER='H4WHypLXipT1SZYbfH7SsAwm4iS1khnUuaueWZGHc6tn'
SPL='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
FEE_AUTH='9sHpTfmVpCfP2zexRNK6j38NBchMv1RWpdXPK5NEcZan'
PLATFORMS={30:'66CwTvzppcUfUhs7XXyMFw9jAovokjxJQq9vm64P89BX',
           100:'5SNwWxf9orfhfEiMdpUdkyUNdpk2N7WSZcG8yPbiriYH'}
SOL='So11111111111111111111111111111111111111112'
USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
ON_CURVE=('new','aboutToGraduate')
PARSED={'encoding':'jsonParsed','commitment':'confirmed'}
ERR=(TypeError,ValueError,IndexError,KeyError,StopIteration,OverflowError,AttributeError)

def supported(row):
    return (row.get('source')=='trading-fees' and row.get('bps') in PLATFORMS
            and all(valid_wallet(row.get(k)) for k in ('mint','pool','quoteMint')))

def registrations(rows):
    """One quote-group RPC for a batch of mints, or an exact mint filter for one."""
    by_mint={r['mint']:r for r in rows}
    first=rows[0]
    match={'offset':40,'bytes':first['quoteMint']} if len(rows)>1 else {'offset':8,'bytes':first['mint']}
    opts=dict(encoding='base64',commitment='confirmed',withContext=True,
              dataSlice={'offset':0,'length':168},filters=[{'dataSize':251},{'memcmp':match}])
    result={}
    for entry in rpc('getProgramAccounts',ROUTER,opts)['value']:
        try:
            acct=entry['account']
            raw=base64.b64decode(acct['data'][0],validate=True)
            if len(raw)!=168 or raw[:8]!=bytes.fromhex('bd905c5727503c40') or acct['owner']!=ROUTER:continue
            mint=pubkey(raw[8:40])
            if mint not in by_mint:continue
            row=by_mint[mint]
            quote,token,platform,vault=[pubkey(raw[i:i+32]) for i in (40,72,104,136)]
            if quote!=row['quoteMint'] or token not in (TOKEN,SPL) or platform!=PLATFORMS[row['bps']]:continue
            if vault=='1'*32:continue
            result[mint]=dict(vault=vault,token=token,quote=quote,platform=platform,registry=entry['pubkey'])
        except ERR:continue
    return result

def parse_curve(account,row,dec):
    """Only expose reserves for current, matching, open LaunchLab bonding curves."""
    if row.get('status') not in ON_CURVE or not account:return {}
    try:
        check(account['owner']==CURVE and account['data'][1]=='base64')
        b=base64.b64decode(account['data'][0],validate=True)
        check(len(b)==429 and b[:8]==bytes.fromhex('f7ede3f5d7c3de46') and b[17]==0)
        check(b[18]<=18 and b[19]==dec and pubkey(b[173:205])==PLATFORMS[row['bps']])
        check(pubkey(b[205:237])==row['mint'] and pubkey(b[237:269])==row['quoteMint'])
        supply,sell,a,z,x,y,target=struct.unpack_from('<QQQQQQQ',b,21)
        check(0<=x<sell<=supply and x<a and z>0 and y<target)
        return dict(curve=[(a-x)/10**b[18],(z+y)/10**dec],baseDecimals=b[18],
            supplyRaw=supply,totalSellARaw=sell,realARaw=x,realBRaw=y,totalFundRaisingBRaw=target,
            remainingQuote=(target-y)/10**dec,platform=PLATFORMS[row['bps']],vaultA=pubkey(b[269:301]),curveStatus=0)
    except ERR:return {}

def quantity(account,reg,fee=False):
    check(account['owner']==reg['token'] and not account['executable'])
    a=account['data']['parsed']['info']
    check(a['mint']==reg['quote'] and a['state']=='initialized')
    if fee:check(a['owner']==FEE_AUTH)
    t=a['tokenAmount']
    raw=int(t['amount']);dec=t['decimals']
    check(0<=raw<2**64 and type(dec) is int and 0<=dec<=18)
    return raw/10**dec,dec

def price(quote,prices,slot,at):
    item=prices.get(('Jupiter',quote))
    if item and -60<=slot-item[1]<=480:return item[0],'Jupiter'
    item=prices.get(('Stonk',quote))
    if item and abs(at-item[1])<=125:return item[0],'Stonk'
    return None,None

def curve_fees_or_payout(tx,row,reg,sig):
    """Decode the actual claim path. The source of a graduated CPMM claim is pool inventory."""
    msg=tx['transaction']['message'];m=tx['meta']
    check(not m['err'] and tx['transaction']['signatures'][0]==sig)
    vault=reg['vault'];idx=next(i for i,k in enumerate(msg['accountKeys']) if k['pubkey']==vault)
    def amount(side):
        return int(next(v['uiTokenAmount']['amount'] for v in m[side+'TokenBalances']
                        if v['accountIndex']==idx and v['mint']==reg['quote']))
    delta=amount('post')-amount('pre')
    logs=m.get('logMessages') or []
    for ix in msg['instructions']:
        if ix.get('programId')!=ROUTER:continue
        keys=ix.get('accounts',[])
        if reg['registry'] not in keys or vault not in keys or reg['quote'] not in keys:continue
        if delta<0 and 'Program log: Instruction: PayHolders' in logs:
            return dict(lastPayout=int(tx['blockTime']),payoutSig=sig)
        if (delta>0 and 'Program log: Instruction: ClaimCurve' in logs and row.get('status') in ON_CURVE
            and len(keys)>=11 and keys[2]==row['mint'] and keys[5]==row['pool']
            and keys[8]==vault and keys[10]==FEE_AUTH):
            src=keys[9]
            balances=[v for v in m['preTokenBalances'] if v['mint']==reg['quote'] and v.get('owner')==FEE_AUTH
                      and msg['accountKeys'][v['accountIndex']]['pubkey']==src]
            if balances and int(balances[0]['uiTokenAmount']['amount'])==delta:return dict(feeVault=src)
    return {}

def batches(rows,routes,fees):
    """Each batch includes the chain clock and at most 99 other accounts."""
    groups=[];part=[];keys=[CLOCK]
    for row in rows:
        mint=row['mint'];reg=routes.get(mint)
        if not reg or reg['quote']!=row['quoteMint'] or reg['platform']!=PLATFORMS[row['bps']]:continue
        wanted=[reg['vault']]
        if row.get('status') in ON_CURVE:
            wanted.append(row['pool'])
            if mint in fees:wanted.append(fees[mint])
        if len(keys)+len(wanted)>100:
            groups.append((part,keys));part=[];keys=[CLOCK]
        part.append((row,reg));keys.extend(wanted)
    if part:groups.append((part,keys))
    return groups

def creator_addresses(pools,owners,invalid):
    """Each router mint must have its own creator. Never share a creator fee pot."""
    for m,raw in pools.items():
        creator=raw[333:365]
        if creator in owners and owners[creator]!=m:
            invalid.update((m,owners[creator]))
        if creator==bytes(32):invalid.add(m)
        owners[creator]=m
    return {m:k for m,k in zip(pools,fee_vaults(list(pools.values()))) if m not in invalid and valid_wallet(k)}

def read_group(group,prices,fees,payments,pools=None):
    items,keys=group
    response=rpc('getMultipleAccounts',keys,PARSED)
    check(len(response['value'])==len(keys))
    accts=dict(zip(keys,response['value']))
    clock=accts[CLOCK]['data']['parsed']['info'];at=clock['unixTimestamp'];slot=clock['slot']
    check(slot==response['context']['slot'] and abs(time.time()-at)<12)
    result={}
    for row,reg in items:
        mint=row['mint']
        try:
            units,dec=quantity(accts[reg['vault']],reg)
            fx,source=price(reg['quote'],prices,slot,at)
            item=dict(unregistered=False,registry=reg.get('registry'),vault=reg['vault'],units=units,decimals=dec,fx=fx,fxSource=source,
                      funded=units*fx if fx else None,at=at,slot=slot,curve=None,fees=None,feeUnits=None)
            item.update(parse_curve(accts.get(row['pool']),row,dec))
            if item['curve'] and pools is not None and mint not in fees:
                pools[mint]=base64.b64decode(accts[row['pool']]['data'][0])
            if item['curve'] and fees.get(mint) in accts:
                try:
                    unclaimed,d=quantity(accts[fees[mint]],reg,True)
                    if d==dec:item.update(feeVault=fees[mint],feeUnits=unclaimed,fees=unclaimed*fx if fx else None)
                except ERR:pass
            if mint in payments:item.update(payments[mint])
            result[mint]=item
        except ERR:continue
    return result,slot,at

def pre_registration(rows,verified,prices):
    """One consistent pool and fee snapshot. New SDK resolutions apply on the next tick."""
    chosen=[r for r in rows if supported(r) and r.get('status') in ON_CURVE][:45]
    keys=[CLOCK]
    for r in chosen:
        keys.append(r['pool'])
        item=verified.get(r['mint'])
        if item:keys.append(item[1])
    if len(keys)==1:return {},0,0
    response=rpc('getMultipleAccounts',keys,PARSED)
    check(len(response['value'])==len(keys))
    accounts=dict(zip(keys,response['value']))
    clock=accounts[CLOCK]['data']['parsed']['info']
    at=clock['unixTimestamp'];slot=clock['slot']
    check(slot==response['context']['slot'] and abs(time.time()-at)<12)
    output={};unseen={};fingerprints={}
    for r in chosen:
        mint=r['mint'];quote=r['quoteMint']
        try:
            pool=accounts[r['pool']]
            raw=base64.b64decode(pool['data'][0],validate=True)
            dec=raw[19]
            curve=parse_curve(pool,r,dec)
            if not curve:continue
            # Bind the SDK result to this exact creator, mint pair, platform, and pool.
            identity=(r['pool'],raw[173:269],raw[333:365])
            known=verified.get(mint)
            if not known or identity!=known[0]:
                verified.pop(mint,None)
                unseen[mint]=raw;fingerprints[mint]=identity
                continue
            addr=known[1]
            account=accounts.get(addr)
            if not account or account['owner'] not in (TOKEN,SPL):continue
            units,actual=quantity(account,dict(token=account['owner'],quote=quote),True)
            if actual!=dec:continue
            fx,source=price(quote,prices,slot,at)
            if not fx:continue
            output[mint]=dict(unregistered=True,vault=None,units=0.,funded=0.,
                              decimals=dec,at=at,slot=slot,feeVault=addr,feeUnits=units,
                              fees=units*fx,fx=fx,fxSource=source,**curve)
        except ERR:continue
    if unseen:
        # SDK verifies that the creator is the router PDA for the base mint,
        # then derives Raydium's actual creator fee account using the quote mint.
        addresses=fee_vaults(list(unseen.values()))
        for mint,addr in zip(unseen,addresses):
            if valid_wallet(addr):verified[mint]=(fingerprints[mint],addr)
    return output,slot,at

def publish_early(updates,routes,balances,publish):
    """Called under the registry lock so a late response cannot undo registration."""
    fresh={}
    for mint,item in updates.items():
        if mint in routes or balances.get(mint,(-1,))[0]>=item['slot']:continue
        if abs(time.time()-item['at'])>=12:continue
        balances[mint]=(item['slot'],0.)
        fresh[mint]=item
    if fresh:publish(fresh)

def start(catalog,publish):
    """Start independent bounded pollers without blocking dashboard startup."""
    stop=threading.Event()
    routes={};fees={};payments={};prices={};balances={};urgent={};clock=[0,0]
    def rows():
        return [r for r in catalog()[:130] if supported(r)]
    def launch(name,job):
        def loop():
            while not stop.is_set():
                t=time.monotonic()
                try:delay=job()
                except Exception as e:
                    if '--debug' in sys.argv:print(name,str(e)[:90],file=sys.stderr)
                    delay=2
                    if getattr(e,'code',None)==429:
                        try:delay=max(15,min(300,int((e.headers or {}).get('Retry-After','15'))))
                        except (AttributeError,ValueError,TypeError):delay=15
                stop.wait(max(.05,delay-(time.monotonic()-t)))
        threading.Thread(name='vault-'+name,target=loop,daemon=True).start()

    registry_lock=threading.Lock()
    verified={}
    def numeraires(updates,slot,at):
        sol,sol_source=price(SOL,prices,slot,at)
        usdc=price(USDC,prices,slot,at)[0]
        lookup={r['mint']:r['quoteMint'] for r in rows()}
        for mint,v in updates.items():
            v.update(solUsd=sol,usdcUsd=usdc,solPriceSlot=prices[('Jupiter',SOL)][1] if sol_source=='Jupiter' else None)
            quote=lookup.get(mint)
            if v.get('fxSource')=='Jupiter':
                v['assetPriceSlot']=prices.get(('Jupiter',quote),(None,None))[1]
            else:v['assetPriceSlot']=None
    def early():
        candidates=[r for r in rows() if r['mint'] not in routes and r.get('status') in ON_CURVE][:45]
        if not candidates:return 1
        keep={r['mint'] for r in candidates}
        for mint in list(verified):
            if mint not in keep:verified.pop(mint,None)
        updates,slot,at=pre_registration(candidates,verified,prices)
        numeraires(updates,slot,at)
        if slot>clock[0]:clock[:]=[slot,at]
        if not stop.is_set():
            with registry_lock:
                publish_early(updates,routes,balances,publish)
        return 3

    attempted={}
    def discover():
        now=time.monotonic()
        todo=[r for r in rows() if r['mint'] not in routes and attempted.get(r['mint'],0)<=now]
        if not todo:return 1
        group=[r for r in todo if r['quoteMint']==todo[0]['quoteMint']]
        for r in group:
            young=time.time()-(r.get('created') or 0)<90
            attempted[r['mint']]=now+(10 if young else 45)
        try:
            matched=registrations(group)
            with registry_lock:routes.update(matched)
        except Exception as e:
            # On rate limits, try the highest-priority unresolved mint first after backoff.
            if getattr(e,'code',None)==429:
                for r in group:attempted.pop(r['mint'],None)
            raise
        return 2.65 if len(todo)>12 else 4.2

    pending={};tried=set();owners={};invalid=set()
    def derive():
        blobs={k:pending.pop(k) for k in list(pending)}
        if not blobs:return .35
        tried.update(blobs)
        verified=creator_addresses(blobs,owners,invalid)
        fees.update(verified)
        for k in invalid:fees.pop(k,None)
        return .7

    rounds=[0]
    def poll():
        groups=batches(rows(),routes,fees)
        if not groups:return .4
        turn=rounds[0];rounds[0]+=1
        i=0 if len(groups)==1 or turn%2==0 else 1+(turn//2)%(len(groups)-1)
        blobs={}
        updates,slot,at=read_group(groups[i],prices,fees,payments,blobs)
        numeraires(updates,slot,at)
        # Establish the first baseline with accrued fees where possible. Otherwise
        # discovering a previously funded fee account can look like a fresh trade.
        for k,v in blobs.items():
            if k not in tried and k not in pending:
                pending[k]=v
                updates.pop(k,None)
        if slot>clock[0]:clock[:]=[slot,at]
        for m,v in list(updates.items()):
            prev=balances.get(m)
            if prev and prev[0]>slot:
                updates.pop(m)
                continue
            if prev and v['units']<prev[1]:urgent[m]=at
            balances[m]=(slot,v['units'])
        if updates:publish(updates)
        return 1.03 if len(groups)==1 else .60

    last_fx={}
    def jupiter():
        current=rows()
        if not current:return .3
        quotes=list(dict.fromkeys([SOL,USDC]+[r['quoteMint'] for r in current]))
        now=time.monotonic()
        wanted=[k for k in quotes if now-last_fx.get(k,-100)>(9 if k in (SOL,USDC) else 12)][:50]
        if not wanted:return 1
        for q in wanted:last_fx[q]=now
        d=get(JUP+'price/v3?ids='+','.join(wanted))
        for q in wanted:
            try:
                rate=float(d[q]['usdPrice']);block=int(d[q]['blockId'])
                if 0<rate<1e9:prices[('Jupiter',q)]=(rate,block)
            except ERR:pass
        return 15.2

    fallback={}
    def stonk():
        if not clock[0]:return 2
        now=time.monotonic()
        # Include the numeraires even if no current launch pays in SOL or USDC.
        options=dict.fromkeys([USDC,SOL]+[r['quoteMint'] for r in rows()])
        def needs_rate(m):
            active,source=price(m,prices,*clock)
            if source=='Jupiter' or now-fallback.get(m,-100)<35:return False
            return not active or clock[1]-prices[('Stonk',m)][1]>76
        q=next((m for m in options if needs_rate(m)),None)
        if not q:return 2
        fallback[q]=now
        d=get(SF+'launchlab/pricing?quoteMint='+q)['data']
        check(d['quote']['mint']==q)
        rate=float(d['prices']['quoteUsd'])
        timestamp=datetime.datetime.fromisoformat(d['prices']['observedAt'].replace('Z','+00:00')).timestamp()
        if abs(clock[1]-timestamp)<=125:
            if 0<rate<1e9:prices[('Stonk',q)]=(rate,timestamp)
            sol=float(d['prices'].get('solUsd') or 0)
            if 0<sol<1e7 and timestamp>=prices.get(('Stonk',SOL),(None,0))[1]:
                prices[('Stonk',SOL)]=(sol,timestamp)
        return 3

    checked={};queue={}
    def trace():
        now=time.monotonic()
        active=[r for r in rows() if r['mint'] in routes]
        priority=next((r for r in active if r['mint'] in urgent),None)
        row=priority or next((r for r in active if r['mint'] not in fees and r.get('status') in ON_CURVE
                             and r['mint'] not in invalid and checked.get(r['mint'],0)<=now),None)
        if not row:return 1
        m=row['mint'];reg=routes[m]
        checked[m]=now+40
        if priority or not queue.get(m):
            entries=rpc('getSignaturesForAddress',reg['vault'],{'limit':6,'commitment':'confirmed'})
            queue[m]=[v['signature'] for v in entries if not v['err']]
        if not queue[m]:
            urgent.pop(m,None)
            return 2
        sig=queue[m][0]
        tx=rpc('getTransaction',sig,dict(PARSED,maxSupportedTransactionVersion=1))
        queue[m].pop(0)
        try:decoded=curve_fees_or_payout(tx,row,reg,sig)
        except ERR:decoded={}
        if 'feeVault' in decoded and m not in invalid:fees[m]=decoded['feeVault']
        if 'lastPayout' in decoded and decoded['lastPayout']>=payments.get(m,{}).get('lastPayout',0):
            if type(row.get('decimals')) is int:
                import flow
                e=flow.decode(dict(row,vault=reg['vault']),dict(signature=sig,slot=tx['slot'],blockTime=tx['blockTime']),tx)
                if e:decoded['payoutUnits']=e['amount']
            payments[m]=decoded
        if priority:urgent.pop(m,None)
        if queue[m] and m not in fees:checked[m]=now+2
        return 2.1

    for name,fn in [('registry',discover),('pre-registration',early),('accounts',poll),('creator',derive),('fx',jupiter),('fx-backup',stonk),('claims',trace)]:
        launch(name,fn)
    return stop
