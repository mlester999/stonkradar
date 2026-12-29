'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {example,script,names,PaperSession,defaults}=require('./simulation.js')
const {eligible,crossings}=require('./strategy.js')
const trader=require('./trader.cjs')
const finish=name=>example(name,1000)
test('the scripted buy precedes the example payout by four seconds and forwards the reward after the sale',()=>{
 assert.equal(example('paid',5.9).bought,false)
 assert.equal(example('paid',6).funded,6.4)
 assert.equal(example('paid',7.9).wallet.sol,1)
 assert.equal(example('paid',8).wallet.sol,.5)
 assert.equal(example('paid',8).remaining,120)
 assert.equal(example('paid',11.9).wallet.reward,0)
 assert.equal(example('paid',12).wallet.reward,1.87)
 assert.equal(example('paid',16).wallet.qty,0)
 assert.equal(example('paid',16).wallet.reward,1.87)
 assert.equal(example('paid',18).wallet.forwarded,1.87)
 assert.deepEqual(finish('paid').wallet,{sol:.982,solUsd:50,qty:0,reward:0,forwarded:1.87,profit:.97,paid:1.87,proceeds:24.1})
})
test('seeking, replay and speed changes never double-credit a virtual trade',()=>{
 for(const name of Object.keys(names)){
   const initial=example(name,0)
   const {length,steps}=script(name)
   for(const e of steps){
     const frame=example(name,e.at)
     assert.deepEqual(frame.step,e)
     assert(frame.points.every(p=>p[0]<=frame.at))
     assert.equal(frame.sold,Number.isFinite(frame.wallet.profit))
   }
   assert.equal(length,finish(name).at)
   assert.deepEqual(initial,example(name,-5))
 }
})
test('a public payout can miss us and a timer is measured from buy time',()=>{
 for(const name of ['late','miss']){
   assert.equal(example(name,12).paid,name==='miss')
   assert.equal(example(name,18).time,128)
   assert.equal(example(name,18).remaining,0)
   assert.equal(example(name,19).wallet.profit,null)
   assert.equal(finish(name).wallet.profit,-1.2)
   assert.equal(finish(name).wallet.forwarded,0)
 }
})
test('the example ledger does not hide losses, skipped buys or blocked exits',()=>{
 assert.equal(finish('drop').wallet.profit,-3.73)
 assert.equal(finish('skip').wallet.sol,1)
 assert.equal(finish('skip').wallet.profit,null)
 const blocked=finish('blocked')
 assert.equal(blocked.wallet.profit,null)
 assert.equal(blocked.wallet.qty,15200000)
 assert.equal(blocked.wallet.reward,1.87)
 assert.equal(blocked.wallet.forwarded,0)
})
const row=(at,units,patch={})=>({
 mint:'kite',vault:'v',registry:'r',ref:'q',source:'trading-fees',symbol:'KITE',slot:at,at,
 solUsd:50,fx:1,units,funded:units,rank:{cap:1900,wallets:2,quoted:true,confirmed:true,eligible:true,
 quoteAt:at,scanAt:at,gain:.3,costs:.8,fundedNet:1.12},...patch
})
const watch=(s,at,units,patch)=>s.observe({rows:[row(at,units,patch)],at,solUsd:50})
const proof={sig:'claim',qty:500,slot:101,depositSlot:101}
const exit={at:106,sol:.484,solUsd:50,extras:.1}
function open(assume=true){
 const s=new PaperSession(defaults,assume)
 assert.equal(watch(s,100,4.75),undefined)
 const req=watch(s,101,6.4)
 assert.equal(req.action,'entry')
 s.result(req,proof,101.2)
 assert.equal(s.wallet.qty,500)
 return s
}
test('Auto and virtual trading share a single signal filter and reject stale quotes and pre-funded pots',()=>{
 assert.equal(trader.crossings,crossings);assert.equal(trader.eligible,eligible)
 const s=new PaperSession()
 assert.equal(watch(s,100,6.2),undefined)
 assert.equal(watch(s,101,6.5),undefined)
 assert.equal(watch(s,102,4.1),undefined)
 assert.equal(watch(s,103,5.1,{rank:{...row(103,5.1).rank,quoteAt:82}}),undefined)
 assert.equal(s.skipped,1)
 watch(s,104,4.8)
 assert.equal(watch(s,105,5.2,{rank:{...row(105,5.2).rank,fundedNet:.01}}),undefined)
 assert.equal(s.skipped,2)
 assert.equal(s.wallet.sol,1)
 watch(s,106,4.75);s.clearBaseline()
 assert.equal(watch(s,107,5.1),undefined)
 assert.equal(s.crossed,2)
})
test('failed and stale deposit reads leave all test money untouched',()=>{
 for(const [info,now] of [[{error:'busy'},100],[proof,110],[{...proof,depositSlot:100},101]]){
   const s=new PaperSession()
   watch(s,100,4.75);const req=watch(s,101,6.4)
   s.result(req,info,now)
   assert.equal(s.wallet.sol,1)
   assert.equal(s.position,undefined)
   assert.equal(s.skipped,1)
 }
})
test('live mode needs public payout evidence before crediting its estimated share',()=>{
 const s=open()
 const req=watch(s,103,0)
 assert.equal(req.action,'payout')
 for(const bad of [{slot:101,at:103,kind:'paid'},{slot:103,at:101,kind:'paid'},{slot:103,at:103,kind:'claim'}]){
   s.result(req,{...bad,amount:6.4},104)
   assert.equal(s.wallet.paid,0)
 }
 s.result(req,{slot:103,at:103,kind:'paid',amount:6.4},104)
 assert.equal(s.wallet.paid,1.92)
 const sale=watch(s,106,0)
 assert.equal(sale.action,'exit')
 s.result(sale,exit,106)
 s.result(sale,exit,106)
 assert.equal(s.wallet.profit,1.02)
 assert.equal(s.wallet.sol,.982)
 assert.equal(s.completed[0].missed,-.9)
 assert.equal(s.screen().closed,1)
 assert.equal(s.screen().wins,1)
 assert.equal(s.wallet.forwarded,0)
 watch(s,109,0)
 assert.equal(s.wallet.forwarded,1.92)
 assert.equal(s.wallet.reward,0)
 assert.equal(s.position,null)
 assert.equal(watch(s,116,6.5),undefined)
})
test('missed rewards use a timed virtual sale, then pause with a loss',()=>{
 const s=open(false)
 const req=watch(s,104,0)
 s.result(req,{slot:104,at:104,kind:'paid',amount:6.4},104)
 assert.equal(s.wallet.paid,0)
 assert.equal(watch(s,221,0),undefined)
 const sale=watch(s,222,0)
 assert.equal(sale.action,'exit')
 s.result(sale,{...exit,at:222},222)
 assert.equal(s.wallet.profit,-.9)
 assert.equal(s.paused,true)
 assert.equal(watch(s,224,6.4),undefined)
})
test('a failed live exit never invents proceeds or permits a second buy',()=>{
 const s=open()
 const sale=watch(s,222,6.4)
 s.result(sale,exit,222) // quote is stale
 assert.equal(watch(s,224,6.4),undefined)
 for(const t of [237,252])s.result(watch(s,t,6.4),{error:'route'},t)
 assert.equal(s.paused,true)
 assert.equal(s.wallet.sol,.5)
 assert.equal(s.wallet.qty,500)
 assert.equal(s.wallet.profit,null)
 assert.equal(s.screen().closed,0)
})

test('inspecting a near pot only changes the view and never changes selection on a crossing',()=>{
 const s=new PaperSession()
 const other={symbol:'BIRD',mint:'bird',vault:'other',ref:'q2'}
 const observe=(at,amount)=>s.observe({at,solUsd:50,rows:[row(at,amount),row(at,4.65,other)]})
 observe(100,4.95)
 assert.equal(s.near[0].row.mint,'kite')
 assert.equal(s.near[1].status,'Watching deposit')
 s.inspect('bird')
 assert.equal(s.screen().coin.mint,'bird')
 const check=observe(101,6.4)
 assert.equal(check.row.mint,'kite')
 s.result(check,proof,101.1)
 s.inspect('bird')
 assert.equal(s.screen().coin.mint,'kite')
 assert.equal(s.wallet.qty,500)
})
test('paper quotes respect freshness, cap and holder limits and cannot reuse a lost feed',()=>{
 const s=new PaperSession({...defaults,holders:1})
 watch(s,100,4.6)
 assert.equal(s.near[0].status,'Too many holders')
 watch(s,101,4.75,{rank:{...row(100,4).rank,cap:8000}})
 assert.equal(s.near[0].status,'Over cap')
 watch(s,102,4.8,{rank:{...row(100,4).rank,wallets:1,confirmed:false}})
 assert.equal(s.near[0].net,null)
 assert.equal(s.screen().estimate,null)
 s.observe({at:103,rows:[],solUsd:null})
 assert.equal(s.seen.size,0)
 assert.equal(watch(s,104,6.4),undefined)
 assert.equal(s.wallet.sol,1)
})

const impact=require('./impact.js')
const reservoir={kind:'curve',base:9000,usd:900,supply:15000,fee:.013,pool:'pool'}
const near=(x,y)=>assert(Math.abs(x-y)<1e-7,x+' <> '+y)

test('the buy raises spot cap and a full sale reverses it, with both fees paid',()=>{
 const p=impact.purchase(reservoir,25)
 const s=impact.sale(p.next,p.qty)
 assert.equal(p.before,1500)
 assert(p.after>p.before)
 assert(s.after<s.before)
 near(s.after,1500)
 near(s.value,25*(1-.013)**2)
 near(p.next.base*p.next.usd,reservoir.base*reservoir.usd)
 assert(s.spot>s.value&&s.impact>0)
 assert.notEqual(s.before-s.after,25)
 assert.equal(impact.cap(reservoir),1500) // never mutates the observed pool
})
test('a thin market moves more than a deep one at equal market cap',()=>{
 const small=impact.sale(reservoir,250)
 const thick=impact.sale({...reservoir,usd:1800,base:18000},250)
 assert.equal(small.before,thick.before)
 assert(small.change<thick.change)
 assert(small.value<thick.value)
 const cp=impact.sale({...reservoir,kind:'cpmm'},250)
 near(cp.value,900*246.75/(9000+246.75))
})
test('invalid, illiquid and migrating pools cannot invent impact or proceeds',()=>{
 for(const p of [null,{...reservoir,base:-1},{...reservoir,usd:Infinity},{...reservoir,fee:1},{...reservoir,kind:'unknown'}]){
   assert.equal(impact.purchase(p,25),null)
   assert.equal(impact.sale(p,15),null)
 }
 assert.equal(impact.purchase({...reservoir,remaining:10},25),null)
 assert.equal(impact.purchase({...reservoir,raiseLeft:15},25),null)
 assert.equal(impact.sale({...reservoir,cash:1},250),null)
 assert.equal(impact.shift(reservoir,-1),null)
 assert.throws(()=>impact.demo('paid',Infinity))
})
test('moving the walkthrough price changes both the exit and P&L, but never future-credits them',()=>{
 for(const pct of [-50,-10,0,5,25]){
   const x=example('paid',8,pct),y=example('paid',14,pct),z=example('paid',22,pct)
   assert.equal(x.wallet.profit,null)
   assert.equal(x.mark,-.9)
   assert.equal(x.total,0)
   assert.equal(y.mark,z.total)
   assert.equal(y.closed,0)
   assert(z.final.before>z.final.after)
   near(z.final.before,z.entry.after*(1+pct/100))
   near(z.wallet.sol*50+z.wallet.forwarded-50,z.total)
   near(z.trades[0].missed+z.trades[0].reward,z.total)
   assert.equal(z.closed,1)
   if(pct< -5)assert(z.total<0)
 }
 const miss=example('miss',60,10)
 assert.equal(miss.wallet.paid,0)
 assert.equal(miss.trades[0].exit,'timer')
 assert(miss.total>0)
 for(const name of ['blocked','skip']){
   const f=example(name,60)
   assert.equal(f.mark,null)
   assert.equal(f.closed,0)
   assert.equal(f.total,0)
   assert.equal(f.final,null)
 }
})
test('session totals keep gain, loss, rewards and return on turnover separate',()=>{
 const results=[finish('paid'),finish('drop'),finish('late'),finish('blocked'),finish('skip')].flatMap(f=>f.trades)
 assert.deepEqual(impact.totals(results),{wins:1,lost:2,closed:3,gains:.97,losses:-4.93,total:-3.96,rewards:3.74,roi:-3.96/75})
 assert.equal(impact.totals([]).roi,null)
})
test('paper accounting applies full-size route output once, records both impact snapshots and handles SOL moves',()=>{
 const s=new PaperSession()
 const observe=(at,units)=>watch(s,at,units,{depth:reservoir,buyQty:235})
 observe(100,4.6)
 const entry=observe(101,6.4)
 s.result(entry,{...proof,qty:235,depth:reservoir,solSpent:.501,extras:.1},101.1)
 const open=s.screen()
 assert(open.entry.change>0&&open.final.change<0&&open.mark<0)
 assert.equal(open.closed,0)
 assert.equal(s.wallet.sol,.499)
 const pay=observe(104,0)
 s.result(pay,{kind:'paid',amount:6.4,slot:104,at:104},104)
 const sellOrder=observe(106,0)
 s.result(sellOrder,{...exit,solUsd:49,depth:reservoir},106)
 const t=s.completed[0]
 near(t.spent,25.05)
 near(t.proceeds,.484*49-.1)
 near(t.net,t.proceeds+1.92-25.05)
 assert.equal(t.final.qty,235)
 assert(t.final.change<0)
 assert.notEqual(t.proceeds,t.final.value)
 assert.equal(s.screen().total,t.net)
 observe(109,0)
 assert.equal(s.screen().sold,true)
 assert.equal(s.screen().total,t.net)
 observe(115,4)
 assert.equal(s.screen().sold,false)
 assert.equal(s.screen().trades[0],t)
})

test('the walkthrough curve matches recorded pre/post reserves for all 22 observed LaunchLab fills',()=>{
 const read=name=>{
   const [header,...rows]=require('node:fs').readFileSync(__dirname+'/research/'+name+'.csv','utf8')
     .trim().split(/\r?\n/).map(line=>line.split(','))
   return rows.map(v=>Object.fromEntries(header.map((k,i)=>[k,v[i]])))
 }
 const markets=new Map(read('markets').map(m=>[m.mint,m]))
 const records=read('swap-reserves')
 assert.equal(records.length,22)
 for(const r of records){
   const m=markets.get(r.mint)
   const fx=m.fx/10**m.decimals,scale=10**r.baseDecimals
   const pool={kind:'curve',base:r.baseBeforeRaw/scale,usd:r.quoteBeforeRaw*fx,
     supply:r.supplyRaw/scale,fee:{30:.013,100:.0225}[m.feeTier]}
   const qty=Math.abs(r.baseAfterRaw-r.baseBeforeRaw)/scale
   const postCap=(r.supplyRaw/r.baseAfterRaw)*r.quoteAfterRaw*fx
   const buy=r.side==='buy'
   const quote=(Math.abs(r.quoteAfterRaw-r.quoteBeforeRaw)+(buy?+r.feeRaw:-r.feeRaw))*fx
   const fill=buy?impact.purchase(pool,quote):impact.sale(pool,qty)
   assert(Math.abs(fill.after/postCap-1)<1e-7)
   if(buy)assert(Math.abs(fill.qty/qty-1)<1e-6)
   else assert(Math.abs(fill.value-quote)<.00001)
 }
})
