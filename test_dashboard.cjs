'use strict'
const vm=require('node:vm')
const fs=require('node:fs')
const test=require('node:test')
const assert=require('node:assert/strict')
const page={ts:()=>400,finite:Number.isFinite,fresh:r=>r.live!==false}
vm.runInNewContext(fs.readFileSync(__dirname+'/decisions.js','utf8'),page)
const coin=(name,net,flags={})=>({name,created:0,pot:5,rank:{net,scanAt:398,quoteAt:399,...flags}})
test('real-money warnings keep Stop available during trades and on a lost connection',()=>{
 const warn=page.autoNotice
 assert.equal(warn({active:false}),null)
 for(const state of [{active:true},{active:true,holding:true},{active:true,phase:'delayed'},
   {active:true,pending:true},{active:true,phase:'selling'},{active:true,phase:'delivering'},
   {phase:'returning',busy:true}]){
   assert.equal(warn(state).stop,true)
 }
 assert.match(warn({active:true,holding:true}).detail,/no automatic sale/)
 assert.match(warn({active:true,holding:true,deadline:500000}).detail,/Timed exit/)
 assert.match(warn({active:true,phase:'exiting'}).title,/Timed sale/)
 assert.match(warn({active:false,timedOut:true}).title,/Auto off/)
 assert.match(warn({active:false,holding:true}).detail,/unsold/)
 assert.match(warn({active:false,rewardPending:true}).title,/Reward pending/)
 assert.match(warn({active:false,pending:true}).detail,/settle/)
 for(const active of [false,true]){
   assert.equal(warn({active},true).stop,true)
   assert.match(warn({active},true).title,/unknown/)
 }
})
test('the exit clock is only for the user-selected sale deadline',()=>{
 assert.equal(page.exitClock(null,1000),'')
 assert.equal(page.exitClock(121000,1000),'2:00')
 assert.equal(page.exitClock(60010,1000),'1:00')
 assert.equal(page.exitClock(121000,120999),'0:01')
 assert.equal(page.exitClock(121000,122000),'Due')
})
test('the $25 column sorts actual net estimates by dollar value, with upper bounds and missing data last',()=>{
 const rows=[coin('large loss',-2.32,{quoted:true,confirmed:true}),coin('missing',null),
  coin('bound',-.05),coin('pool',-.8,{modeled:true}),coin('stale',10,{quoted:true,quoteAt:352}),
  coin('tied pool',.25,{modeled:true}),coin('quoted',.25,{quoted:true,confirmed:true})]
 assert.deepEqual(rows.sort(page.byNet).map(r=>r.name),['quoted','tied pool','pool','large loss','bound','missing','stale'])
})
test('the USDC display uses payout-time pricing and never invents a missing exchange rate',()=>{
 const row={fx:3,usdcUsd:1.01}
 const paid=page.payoutValue(row,{paidFx:1.01,amount:2})
 assert.equal(page.inUSDC(paid,row),'2.00 USDC')
 assert.equal(page.inUSDC(paid,{}),'—')
 assert.equal(page.payoutValue({...row,live:false},{amount:1}),null)
})
test('a pending pot, a funded vault and an actual payout have distinct notices',()=>{
 assert.equal(page.eventNotice({pot:6,funded:4})[0],'Awaiting deposit')
 assert.match(page.eventNotice({kind:'funded',at:401,crossed:400})[1],/may follow/)
 assert.equal(page.eventNotice({kind:'paid'})[0],'Payout confirmed')
})
