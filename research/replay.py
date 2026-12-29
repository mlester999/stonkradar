"""Reproduce the read-only timing study from the shipped public balance extracts.

Run python3 -B research/replay.py [--write]. No RPC, wallet, or network needed.
The entry delay is a sensitivity assumption, never a measured fill or snapshot.
"""
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path
import csv
import json
import math
import statistics
import sys

ROOT=Path(__file__).resolve().parent
LIMITS=(60,120,180,300,600)
TARGET=Decimal('5')

def load(name):
    with (ROOT/name).open(newline='',encoding='utf8') as file:
        return list(csv.DictReader(file))

def parse(markets,events):
    index={m['mint']:m for m in markets}
    rows=defaultdict(list)
    signatures=set()
    for e in events:
        mint=e['mint']
        assert mint in index and e['signature'] not in signatures
        signatures.add(e['signature'])
        prev=rows[mint][-1] if rows[mint] else None
        pre=int(e['pre']) if e['pre']!='' else None
        post=int(e['post'])
        kind=e['kind']
        assert 0<=post<2**64 and (pre is None or 0<=pre<2**64)
        if prev:
            assert int(e['slot'])>=int(prev['slot'])
            assert int(e['blockTime'])>=int(prev['blockTime'])
            assert pre==int(prev['post']), 'Discontinuous vault history'
        assert kind==('created' if pre is None and post==0 else 'claim' if post>pre else 'paid' if post<pre else 'unchanged')
        rows[mint].append(e)
    return index,rows

def crosses(market,e,fx):
    scale=10**int(market['decimals'])
    return int(e['pre'])*fx<TARGET*scale<=int(e['post'])*fx

def rounds(markets,events):
    index,rows=parse(markets,events)
    for mint,history in rows.items():
        market=index[mint]
        fx=Decimal(market['fx'])
        for i,e in enumerate(history):
            if e['kind']!='claim' or not crosses(market,e,fx):continue
            # One first PayHolders transfer, even when a round spans several.
            payout=next((v for v in history[i+1:] if v['kind']=='paid'),None)
            at=int(e['blockTime'])
            delay=(int(payout['blockTime'])-at) if payout else None
            price=payout.get('claimFx') if payout else None
            check=('yes' if crosses(market,e,Decimal(price)) else 'no') if price else 'unknown'
            yield dict(mint=mint,depositAt=at,delaySec=delay,alsoCrossesAtClaimPrice=check,
                       deposit=e['signature'],firstPayout=payout['signature'] if payout else '')

def summarize(markets,events,entries,delay=3):
    times=sorted(x['delaySec'] for x in entries if x['delaySec'] is not None)
    claim=Counter(x['alsoCrossesAtClaimPrice'] for x in entries)
    groups=Counter(e['kind'] for e in events)
    def horizon(seconds):
        # A strict lower bound avoids counting payouts in the same timestamp
        # as a hypothetical buy. No credit for earlier or missing payouts.
        return dict(seconds=seconds,by=sum(t<=seconds for t in times),
                    afterEntry=sum(delay<t<=delay+seconds for t in times))
    return dict(cutoff=min(int(m['readAt']) for m in markets),coins=len(markets),refs=len(events),
                claims=groups['claim'],payments=groups['paid'],crossings=len(entries),
                distinct=len(set(x['mint'] for x in entries)),unresolved=len(entries)-len(times),
                earliest=min(times),latest=max(times),median=statistics.median(times),
                p90=times[math.ceil(.9*len(times))-1],withinFive=sum(t<=5 for t in times),
                entryDelay=delay,tooEarly=sum(t<=delay for t in times),
                horizons=[horizon(s) for s in LIMITS],agree=claim['yes'],disagree=claim['no'],noPrice=claim['unknown'])

def calculate():
    markets=load('markets.csv')
    events=load('events.csv')
    entries=list(rounds(markets,events))
    study=summarize(markets,events,entries)
    study['followUp']=late_results(markets,entries)
    study['swaps']=observed_swaps(markets)
    return entries,study

def observed_swaps(markets):
    """Record the change from the user's swap separately from market moves."""
    index={m['mint']:m for m in markets}
    reserves=load('swap-reserves.csv')
    by_sig={r['signature']:r for r in reserves}
    paired=[]
    for t in load('follow-up.csv'):
        if not t['fullSale']:continue
        b,s=by_sig[t['buy']],by_sig[t['fullSale']]
        assert b['side']=='buy' and s['side']=='sell' and int(b['slot'])<int(s['slot'])
        assert all(b[k]==s[k] for k in ['symbol','mint','quote','supplyRaw','baseDecimals'])
        assert b['mint']==t['mint']
        market=index[b['mint']]
        factor=Decimal(market['fx'])/10**int(market['decimals'])
        assert int(b['baseBeforeRaw'])-int(b['baseAfterRaw'])==int(s['baseAfterRaw'])-int(s['baseBeforeRaw'])>0
        assert int(b['quoteAfterRaw'])-int(b['quoteBeforeRaw'])+int(b['feeRaw'])==int(t['inputRaw'])
        assert int(s['quoteBeforeRaw'])-int(s['quoteAfterRaw'])-int(s['feeRaw'])==int(t['saleRaw'])
        caps=[int(x['supplyRaw'])*factor*int(x['quote'+at+'Raw'])/int(x['base'+at+'Raw'])
              for x in (b,s) for at in ('Before','After')]
        assert caps[0]<caps[1] and caps[2]>caps[3]
        assert abs(caps[1]-Decimal(t['approxCapUsd']))<=Decimal('.00501')
        amounts=[float(int(t[k])*factor) for k in ['inputRaw','saleRaw','paymentRaw','netRaw']]
        paired.append(dict(symbol=b['symbol'],quote=b['quote'],buy=t['buy'],sale=t['fullSale'],
                           paid=t['paidIn'],held=int(s['at'])-int(b['at']),seconds=int(t['secondsBefore']),
                           caps=[float(c) for c in caps],amounts=amounts))
    assert len(by_sig)==len(reserves)==2*len(paired)
    return sorted(paired,key=lambda v:abs(v['amounts'][0]-25))

def late_results(markets,rounds):
    tiers={m['mint']:int(m['feeTier']) for m in markets}
    payments={v['firstPayout'] for v in rounds}
    late=load('late-entries.csv')
    followed=load('follow-up.csv')
    failed=load('failed-references.csv')
    observed=load('observed.csv')
    for e in late:
        assert e['firstPayment'] in payments and 0<=int(e['secondsBefore'])<=5
    keys={(e['firstPayment'],e['buy']) for e in late if e['existing']=='False' and float(e['approxPositionUsd'])>=20}
    assert keys=={(e['firstPayment'],e['buy']) for e in followed} and len(keys)==len(followed)
    matched=[e for e in followed if e['fullSale']]
    returns=[]
    above=0
    for e in matched:
        cost=int(e['inputRaw'])
        reward=int(e['paymentRaw'])
        assert int(e['netRaw'])==int(e['saleRaw'])+reward-cost
        returns.append(int(e['netRaw'])/cost)
        fee={30:.013,100:.0225}[tiers[e['mint']]]
        above+=reward>cost*(1-(1-fee)**2)
    assert all(e['hasSellInstruction']=='True' and e['sameSigner']=='True' for e in failed)
    assert len({e['signature'] for e in failed})==sum(int(e['failedRefs']) for e in followed)
    return dict(entries=len(late),tracked=len(followed),paid=sum(int(e['paymentRaw'])>0 for e in followed),
                fullSales=len(matched),coins=len(set(e['mint'] for e in matched)),
                quickSales=sum(0<=int(e['saleDelaySec'])<=120 for e in matched),
                losses=sum(r<0 for r in returns),positive=sum(r>0 for r in returns),
                medianPct=round(100*statistics.median(returns),2),aboveFloor=above,
                failed=len(failed),failedFees=sum(int(e['networkFeeLamports']) for e in failed),
                forwardCrossings=len(observed),forwardReady=sum(e['quoteReady']=='True' for e in observed),
                forwardPassed=sum(e['passesQuickScreen']=='True' for e in observed))

if __name__=='__main__':
    entries,study=calculate()
    result=json.dumps(study,indent=2)
    print(result)
    if '--write' in sys.argv:
        (ROOT/'timing.json').write_text(result+'\n',encoding='utf8')
        with (ROOT/'rounds.csv').open('w',encoding='utf8',newline='') as f:
            out=csv.DictWriter(f,fieldnames=list(entries[0]),lineterminator='\n')
            out.writeheader()
            out.writerows(entries)
