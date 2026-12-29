'use strict'
// Local state machine tests. Fake cluster, clock, balances and unsigned plans.
// The real deposit and holder instruction decoders have separate fixture tests.
const test=require('node:test')
const assert=require('node:assert/strict')
const {Trader,crossings,eligible}=require('./trader.cjs')
const sdk=require('./solana.js')
const when=1700000000
const policy={cap:5000,holders:12,owner:'main',lamports:700000000}
const rank={quoted:true,confirmed:true,eligible:true,cap:2500,wallets:2,gain:.325,costs:.8,
  fundedNet:.9,price:1,reward:1.625,total:48,quoteAt:when,scanAt:when}
const row=(slot=100,units=4,changes={})=>({slot,units,at:when,fx:1,solUsd:50,source:'trading-fees',
  mint:'coin',symbol:'DEMO',quoteMint:'reward',registry:'registry',vault:'vault',route:0,extra:0,
  decimals:6,baseDecimals:6,solPriceSlot:slot,assetPriceSlot:slot,rank,funded:units,bps:30,...changes})
const post=row(101,5.5)
test('first observation, old crossing, lost feed, same slot, quote gaps and price-only rises cannot buy',()=>{
 const run=(a,b)=>{const seen=new Map();assert.equal(crossings([a],seen,policy,when).length,0);return crossings(b,seen,policy,when).length}
 assert.equal(run(row(),[post]),1)
 assert.equal(run(post,[row(102,6.1)]),0)
 assert.equal(run(row(),[row(100,5.5)]),0)
 assert.equal(run(row(),[row(101,4,{fx:2,funded:8})]),0)
 assert.equal(run(row(),[row(101,5.5,{fx:1.3,funded:7.15})]),0)
 const seen=new Map()
 crossings([row()],seen,policy,when)
 crossings([],seen,policy,when+1)
 assert.deepEqual(crossings([post],seen,policy,when+2),[])
 for(const patch of [{cap:5001},{wallets:13},{wallets:0},{fundedNet:0},{quoted:false},{confirmed:false},{eligible:false},{quoteAt:when-21},{scanAt:when-25}]){
   assert.equal(run(row(),[row(101,5.5,{rank:{...rank,...patch}})]),0)
 }
 assert(!eligible({...post,unregistered:true},policy,when))
 assert(!eligible({...post,source:'transfer-tax'},policy,when))
 assert(!eligible({...post,at:when-7},policy,when))
})
test('simultaneous profitable crossings are ranked by funded net before selecting a single buy',()=>{
 const seen=new Map()
 const second={mint:'second',vault:'second-vault',rank:{...rank,fundedNet:1.5}}
 crossings([row(),row(100,4,second)],seen,policy,when)
 const next=crossings([post,row(101,5.1,second)],seen,policy,when)
 assert.deepEqual(next.map(r=>r.mint),['second','coin'])
})
function fixture(config={}){
 let sec=when,trigger=101,credit=false,fake=false,round=0,paidSlot=107
 const sent=[],checks=[],saved=[],owner='budget'
 const v={wallet:owner,policy:{...policy,...config.policy},record:{cycles:0,funded:true,used:true,backed:true},save(){return structuredClone(this.record)},
  sign(tx){assert(tx);return {signature:tx+'-'+round,kind:tx}}}
 const disk={write(data){saved.push(data)}}
 const amount=24000000n
 const balances={items:[{address:'only-budget',amount}],total:amount}
 const chain={
  verify:async()=>{},recent:async()=>({blockhash:'mock',lastValidBlockHeight:800}),tokens:async who=>{
    assert.equal(who,owner)
    return [{mint:'reward',address:'budget-ata',program:'spl',amount:9999n},
      ...(v.record.position&&!v.record.position.sold?[{mint:'coin',address:'only-budget',amount}]:[])]
  },
  balance:async who=>{assert.equal(who,owner);return config.balance??650000000},
  height:async()=>config.height||400,market:(who,r)=>{assert.equal(who,owner);return ()=>{}},
  signatures:async (addr,before,limit)=>{
   if(addr==='vault')return [...Array.from({length:config.failedHeaders||0},()=>({err:true,slot:trigger,signature:'failed'})),
    {slot:trigger,signature:'deposit-'+round}].slice(0,limit)
   assert.equal(addr,'budget-ata')
   if(config.receiptError)throw Error('Receipt unavailable')
   return credit?[{slot:paidSlot,signature:'receipt-'+round}]:fake?[{slot:paidSlot,signature:'different-wallet'}]:[]
  },
  transaction:async sig=>({sig}),
  simulateTransfer:async tx=>assert.equal(tx,'reward'),
  broadcast:async signed=>{
    assert.equal(saved.at(-1).pending.signature,signed.signature,'journal must precede broadcast')
    sent.push(signed.kind)
    if(config.unknown)throw Error('Lost connection')
  },
  confirm:async sig=>{
    if(config.unknown)return null
    if(config.onSend)await config.onSend()
    return {slot:trigger+1+sent.length,failed:config.fail===sig.split('-')[0]}
  },
  status:async()=>config.resolved||null
 }
 const ctx={quoteProgram:'spl',baseDecimals:6,vaultOwner:'legitimate',vaultUnits:5500000n}
 const lib={
   verifiedMarket:async()=>({ctx}),
   tokenAddress:()=> 'budget-ata',
   eventFor:(plan,tx,sig)=>{
    assert.equal(tx.sig,sig)
    if(sig.startsWith('deposit'))return config.badDeposit?null:{kind:'deposit',sig,pre:4000000n,post:5500000n,slot:trigger,at:sec-(config.age||0)}
    assert.equal(plan.owner,owner)
    if(sig==='different-wallet')return {kind:'otherPayout'}
    return {kind:'receipt',destination:'budget-ata',credit:1000n,slot:paidSlot,sig}
   },
   deliveryCost:async()=>config.delivery||10000,
   balances:async()=>({total:v.record.position?(config.ownReward?amount+123n:amount):(config.coinChanged?1n:0n)}),
   vaultRead:async()=>({raw:config.paidEarly?0n:5500000n}),
   prepare:async({r,mode,owner:who,deposit})=>{
     assert.equal(who,owner)
     checks.push(mode)
     if(mode==='pair')assert.equal(deposit.kind,'deposit')
     if(config.delay)await config.delay()
     const sell=mode==='sell'
     if(sell&&config.saleError)throw Error(config.saleError)
     return {mode,owner,r,ctx,buy:'buy',sell:'sell',lamports:500000000n,amount,
       holds:sell?{...balances,total:config.changed?amount+1n:amount}:{items:[],total:0n},
       sale:{minimum:480000000n,amount},lastValidBlockHeight:500,extra:0,route:0,
       cost:config.cost||1,setup:.001,exitReserve:0}
   },
   recheckHolders:async()=>({cap:config.liveCap||2500,wallets:config.liveHolders||2,total:config.liveTotal||48,price:1}),
   entryTest:sdk.entryTest,
   matchesBalance:()=>!config.holdChanged,
   returnToken:async(from,to,source,n)=>{assert.equal(from,owner);assert.equal(to,policy.owner);assert.equal(source.mint,'reward');assert.equal(n,1000n);return 'reward'}
 }
 const t=new Trader(v,disk,chain,()=>{},lib,()=>sec*1000)
 t.tick([],50)
 function tick(units=5.5,slot=trigger){
   const r=row(slot,units,{at:sec,rank:{...rank,quoteAt:sec,scanAt:sec}})
   return t.tick([r],50)
 }
 return {v,t,chain,sent,saved,checks,tick,
  async start(){await t.resume();await tick(4,trigger-1)},
  go(n=3){sec+=n},
  credit(slot=trigger+7){paidSlot=slot;credit=true},
  unrelated(){fake=true},
  async reset(){credit=fake=false;trigger+=20;round++;sec+=60;await tick(4,trigger-1)}
 }
}
test('two full cycles after one start, even after the old 55-second limit, with no new approval',async()=>{
 const f=fixture()
 await f.start();await f.tick()
 assert.deepEqual(f.sent,['buy'])
 f.unrelated();f.go();await f.tick()
 assert.equal(f.t.phase,'holding')
 assert.deepEqual(f.sent,['buy'])
 f.credit();f.go();await f.tick()
 assert.deepEqual(f.sent,['buy','sell','reward'])
 assert(f.t.active);assert.equal(f.t.record.cycles,1)
 await f.tick(6,105);assert.equal(f.sent.length,3)
 await f.reset();await f.tick()
 f.credit();f.go();await f.tick()
 assert.deepEqual(f.sent,['buy','sell','reward','buy','sell','reward'])
 assert.equal(f.t.record.cycles,2)
 assert.equal(f.t.record.position,undefined)
 f.t.stop()
 await f.reset();await f.tick()
 assert.equal(f.sent.length,6)
})
test('no payout, an earlier credit, or an unrelated payment leaves one position open',async()=>{
 const f=fixture()
 await f.start();await f.tick()
 f.unrelated();f.go();await f.tick()
 f.credit(99);f.go(300);await f.tick()
 assert.deepEqual(f.sent,['buy'])
 assert.equal(f.t.phase,'holding')
 assert(!f.t.record.position.receipt)
 f.t.stop();await f.t.resume()
 assert(f.t.record.position)
 assert.deepEqual(f.checks,['pair'])
})
test('slow, costly, unfunded, stale, changed or unverified deposits never reach the signer',async()=>{
 for(const c of [{age:8},{cost:2},{delivery:30000000},{height:490},{badDeposit:true},{coinChanged:true},{paidEarly:true},{liveCap:8000},{liveHolders:13},{liveTotal:9999}]){
  const f=fixture(c)
  await f.start();await f.tick()
  assert.deepEqual(f.sent,[],JSON.stringify(c))
 }
 const low=fixture({balance:519999999})
 await assert.rejects(low.start(),/0.02 SOL/)
})
test('a changed position never authorizes sale of excess coin, even after receipt',async()=>{
 for(const c of [{changed:true},{holdChanged:true}]){
  const f=fixture(c)
  await f.start();await f.tick();f.credit();f.go();await f.tick()
  assert.deepEqual(f.sent,['buy']);assert(!f.t.active)
 }
})
test('stop during simulation prevents submission, stop during confirmation preserves the holding',async()=>{
 const a=fixture({delay:()=>a.t.stop()})
 await a.start();await a.tick()
 assert.deepEqual(a.sent,[]);assert(!a.t.active)
 const b=fixture({onSend:()=>b.t.stop()})
 await b.start();await b.tick()
 assert.deepEqual(b.sent,['buy']);assert(b.t.record.position);assert(!b.t.active)
})
test('failure or uncertain broadcast halts trading and never retries a wire',async()=>{
 for(const c of [{fail:'buy'},{unknown:true}]){
  const f=fixture(c)
  await f.start();await f.tick()
  assert(!f.t.active);f.go(30);await f.tick()
  assert.deepEqual(f.sent,['buy'])
  if(c.unknown){
    assert.equal(f.t.record.pending.kind,'buy')
    await assert.rejects(f.t.resume(),/unknown/)
    c.resolved={slot:104,failed:false}
    await f.t.resume()
    assert(f.t.record.position)
  }
  assert.deepEqual(f.sent,['buy'])
 }
})
test('stop after the sale resumes only reward delivery',async()=>{
 const c={}
 const f=fixture(c)
 await f.start();await f.tick()
 f.credit();f.go()
 c.onSend=()=>f.t.stop()
 await f.tick()
 assert.deepEqual(f.sent,['buy','sell'])
 assert(f.t.record.position.sold)
 delete c.onSend
 await f.t.resume();await f.tick()
 assert.deepEqual(f.sent,['buy','sell','reward'])
})


test('a live vault update uses the same deposit and profit checks as polling and will not replay an older poll',async()=>{
 const f=fixture()
 await f.start()
 const change={mint:'reward',tokenAmount:{amount:'5500000',decimals:6}}
 await f.t.observed('vault',99,change)
 await f.t.observed('other',101,change)
 await f.t.observed('vault',101,{...change,mint:'unrelated'})
 assert.equal(f.sent.length,0)
 await f.t.observed('vault',101,change)
 assert.deepEqual(f.sent,['buy'])
 await f.tick(4,100)
 assert.equal(f.t.rows.get('coin').slot,101)
 f.credit()
 await f.t.observed('budget-ata',108,{owner:'budget',mint:'reward'})
 assert.deepEqual(f.sent,['buy','sell','reward'])
 const g=fixture({badDeposit:true})
 await g.start()
 await g.t.observed('vault',101,change)
 assert.deepEqual(g.sent,[])
})
test('account notifications are bounded, confirmed, unsubscribed on change and ignored after stop',()=>{
 const {AccountFeed}=require('./feed.cjs'),messages=[],events=[]
 const socket={readyState:1,send:line=>messages.push(JSON.parse(line)),close:()=>{socket.closed=true}}
 const f=new AccountFeed((...e)=>events.push(e),()=>socket)
 f.update(['vault1','vault2','vault3','vault4','vault5','vault6','vault7'])
 assert.equal(messages.length,6);assert.equal(messages[0].params[1].commitment,'confirmed')
 const ack=(id,result)=>socket.onmessage({data:JSON.stringify({id,result})})
 ack(1,0)
 const changed=slot=>socket.onmessage({data:JSON.stringify({method:'accountNotification',params:{subscription:0,
  result:{context:{slot},value:{data:{parsed:{info:{state:'initialized',tokenAmount:{amount:'50'}}}}}}}})})
 changed(7);assert.equal(events[0][0],'vault1')
 f.update(['vault2']);assert(messages.find(x=>x.method==='accountUnsubscribe'))
 changed(9);assert.equal(events.length,1)
 f.close();assert(socket.closed);assert(!f.live.size)
 ack(2,3);assert(!f.live.size)
})


test('an unexpected increase in the purchased coin pauses before any sale, including a same-coin reward',async()=>{
 const f=fixture({ownReward:true})
 await f.start();await f.tick()
 f.go();await f.tick()
 assert(!f.t.active)
 assert.match(f.t.note,/same-coin/)
 assert.deepEqual(f.sent,['buy'])
})

test('a successful deposit can still be verified beneath failed transactions',async()=>{
 const f=fixture({failedHeaders:64})
 await f.start();await f.tick()
 assert.deepEqual(f.sent,['buy'])
})
test('cost buffer is required again after simulation and account costs',async()=>{
 const two={...policy,minCover:2}
 assert(eligible(post,two,when))
 assert(!eligible(post,{...policy,minCover:3},when))
 assert(!eligible({...post,rank:{...rank,costs:NaN}},two,when))
 const f=fixture({policy:two})
 await f.start();await f.tick()
 assert.deepEqual(f.checks,['pair'])
 assert.deepEqual(f.sent,[])
 assert.match(f.t.note,/buffer/)
})
test('a timer survives Stop and restart and only sells the bot position once',async()=>{
 const f=fixture({policy:{maxWaitSec:120}})
 await f.start();await f.tick()
 const deadline=(when+120)*1000
 assert.equal(f.t.state().current.deadline,deadline)
 assert.equal(f.saved.find(e=>e.pending?.kind==='buy').pending.position.deadline,deadline)
 f.go(115);f.unrelated();await f.tick()
 f.t.stop();f.go(4);await f.t.resume();await f.tick()
 assert.equal(f.t.state().current.deadline,deadline)
 assert.deepEqual(f.sent,['buy'])
 f.go(1);await f.tick()
 assert.deepEqual(f.sent,['buy','sell'])
 assert.equal(f.t.record.position,undefined)
 assert.equal(f.t.state().timeouts,1)
 assert.equal(f.t.state().cycles,0)
 assert(f.t.state().timedOut)
 assert.equal(f.t.active,false)
 f.credit();f.go();await f.tick()
 assert.deepEqual(f.sent,['buy','sell'])
})
test('a verified payment takes priority on the deadline and is forwarded after sale',async()=>{
 const f=fixture({policy:{maxWaitSec:60}})
 await f.start();await f.tick();f.go(61);f.credit();await f.tick()
 assert.deepEqual(f.sent,['buy','sell','reward'])
 assert.equal(f.t.state().timeouts,0)
 assert.equal(f.t.state().cycles,1)
 assert(f.t.active)
})
test('timer cannot spend changed balances, sign with stale data, or run through Stop',async()=>{
 for(const c of [{ownReward:true},{holdChanged:true},{changed:true},{}]){
  const f=fixture(Object.assign(c,{policy:{maxWaitSec:60}}))
  await f.start();await f.tick();f.go(62)
  if(!c.ownReward&&!c.holdChanged&&!c.changed)c.delay=()=>f.t.stop()
  await f.tick()
  assert.deepEqual(f.sent,['buy'])
  assert.equal(f.t.active,false)
  assert.equal(f.t.state().timeouts,0)
 }
 const stale=fixture({policy:{maxWaitSec:60}})
 await stale.start();await stale.tick();stale.go(60)
 await stale.t.tick([],50)
 assert.equal(stale.t.phase,'delayed')
 assert.deepEqual(stale.sent,['buy'])
 stale.go(16);await stale.tick()
 assert.deepEqual(stale.sent,['buy','sell'])
})
test('a failed reward read never becomes a receipt and a missing route has bounded retries',async()=>{
 const c={policy:{maxWaitSec:120},receiptError:true}
 const f=fixture(c)
 await f.start();await f.tick();f.go(60);await f.tick()
 assert.deepEqual(f.sent,['buy'])
 f.go(60);await f.tick()
 assert.deepEqual(f.sent,['buy','sell'])
 const g=fixture({policy:{maxWaitSec:120},saleError:'Jupiter could not build this route.'})
 await g.start();await g.tick();g.go(120);await g.tick()
 assert.equal(g.t.phase,'delayed')
 for(let n=0;n<3;n++){g.go(16);await g.tick()}
 assert.equal(g.t.active,false)
 assert(g.t.state().current)
 assert.equal(g.t.state().timeouts,0)
 assert.deepEqual(g.checks,['pair','sell','sell','sell'])
 assert.deepEqual(g.sent,['buy'])
})
test('failed and unknown timed sales cannot turn into retries, rewards or fake wins',async()=>{
 for(const flag of [{fail:'sell'},{unknown:true}]){
  const c={policy:{maxWaitSec:120}},f=fixture(c)
  await f.start();await f.tick();Object.assign(c,flag);f.go(120);await f.tick()
  assert.equal(f.t.active,false)
  assert.equal(f.t.state().timeouts,0)
  assert(f.t.state().current)
  assert.equal(f.t.state().cycles,0)
  f.go(90);await f.tick()
  assert.deepEqual(f.sent,['buy','sell'])
  if(flag.unknown){
   assert(f.t.record.pending.timedOut)
   c.resolved={slot:341,failed:false}
   await assert.rejects(f.t.resume(),/pending transaction/)
   assert.equal(f.t.active,false)
   await f.t.refresh()
   assert.equal(f.t.state().timeouts,1)
   assert(!f.t.state().current)
   assert(!f.t.active)
  }
 }
})
