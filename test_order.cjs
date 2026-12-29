// Node 22+. No wallet, RPC or network access. All balances and instructions below are synthetic fixtures.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'), vm=require('node:vm')
const StonkRun=require('./order.js')
const sdk=vm.runInThisContext(fs.readFileSync(__dirname+'/solana.js','utf8')+'\nSRExecution;')
const now=1700000000
const user='my wallet'
const row={mint:'coin',vault:'vault',registry:'reg',quoteMint:'reward',symbol:'DEMO',decimals:6,at:now,assetPriceSlot:99,solPriceSlot:100,fx:1,solUsd:50,funded:4,rank:{
 confirmed:true,quoted:true,eligible:true,quoteAt:now,scanAt:now,price:1,total:48,gain:.325,costs:.80,wallets:2,cap:2300,reward:1.625}}
const ctx={baseDecimals:6,vaultOwner:'vault-owner',quoteProgram:'spl',pool:'pair',coin:'authority',cp:false}
const order={mode:'pair',r:row,ctx,owner:user,amount:24000000n,lamports:500000000n,holds:{items:[],total:0n},
 cost:1,setup:.001,exitReserve:0,extra:0,route:0,sale:{minimum:480000000n},born:now*1000,expires:now*1000+55000,lastValidBlockHeight:1150}
const crossing={kind:'deposit',pre:4000000n,post:5500000n,sig:'deposit1',slot:102,at:now+1}
const reward={kind:'receipt',credit:1000n,sig:'paid1',slot:106,at:now+4}
function sample(paid=false,cp=false){
 const k=Array(22).fill('none')
 if(paid)Object.assign(k,{2:'reg',3:'vault-owner',4:'vault',5:'reward',12:'user-token-account'})
 else if(cp)Object.assign(k,{2:'coin',3:'reg',4:'authority',6:'pair',13:'reward',18:'vault'})
 else Object.assign(k,{2:'coin',3:'reg',4:'authority',5:'pair',6:'reward',8:'vault'})
 const ix={programId:'H4WHypLXipT1SZYbfH7SsAwm4iS1khnUuaueWZGHc6tn',accounts:k,
  data:paid?'irSpLppJAAN':cp?'i2X526uDVzD':'hsdWFskxVTR'}
 const message={instructions:[ix],accountKeys:[{pubkey:'vault'},{pubkey:'user-token-account'}]}
 const val=(accountIndex,owner,amount)=>({accountIndex,owner,mint:'reward',uiTokenAmount:{amount:String(amount),decimals:6}})
 const transfer={authority:paid?'vault-owner':'authority',source:paid?'vault':'fees',destination:paid?'user-token-account':'vault',
  mint:'reward',tokenAmount:{amount:paid?'1000':'1500000',decimals:6}}
 const inner={index:0,instructions:[{programId:'spl',parsed:{type:'transferChecked',info:transfer}}]}
 const meta={err:null,logMessages:['Program log: Instruction: '+(paid?'PayHolders':cp?'ClaimCpmm':'ClaimCurve')],
  innerInstructions:[inner],preTokenBalances:[val(0,'vault-owner',paid?5500000:4000000),val(1,user,200)],
  postTokenBalances:[val(0,'vault-owner',paid?3000000:5500000),val(1,user,paid?1200:200)]}
 return {slot:101,blockTime:now,meta,transaction:{message,signatures:['sig']}}
}
test('both fee-collection instructions identify the precise registered pool',()=>{
 for(const cp of [true,false]){
   const t=sample(false,cp),p={...order,ctx:{...ctx,cp}}
   assert.equal(sdk.eventFor(p,t,'sig').kind,'deposit')
   t.transaction.message.instructions[0].accounts[cp?6:5]='different'
   assert.equal(sdk.eventFor(p,t,'sig'),undefined)
 }
})
test('only a payment from the registered vault to this wallet counts',()=>{
 const t=sample(true)
 assert.equal(sdk.eventFor(order,t,'sig').credit,1000n)
 for(const mutate of [
  t=>t.meta.postTokenBalances[1].owner='other wallet',
  t=>t.meta.postTokenBalances[1].uiTokenAmount.amount='200',
  t=>t.meta.postTokenBalances[1].mint='coin',
  t=>t.meta.innerInstructions[0].instructions[0].parsed.info.source='other',
  t=>t.meta.innerInstructions[0].instructions[0].parsed.info.destination='other',
  t=>t.meta.innerInstructions[0].instructions[0].parsed.info.tokenAmount.amount='999',
  t=>t.meta.err=true,t=>t.transaction.message.instructions[0].accounts[2]='other',
  t=>t.transaction.message.instructions[0].data='irSpLppJAAS',
  t=>t.transaction.message.instructions[0].programId='not the router'
 ]){
  const x=sample(true);mutate(x);assert.notEqual(sdk.eventFor(order,x,'sig')?.kind,'receipt')
 }
})
test('entry requires a fresh crossing and positive net after costs and additional account funding',()=>{
 const check=(p={},event={},r={},q={},l={})=>sdk.entryTest({...order,...p},{...crossing,...event},{...row,...r},{...row.rank,...q},l,now+2).ok
 assert(check())
 assert(!check({},{pre:5000000n}))
 assert(!check({},{post:4900000n}))
 assert(!check({},{kind:'otherPayout'}))
 assert(!check({},{at:now-30}))
 assert(!check({},{},{unregistered:true}))
 assert(!check({},{},{assetPriceSlot:2}))
 assert(!check({},{},{fx:.5}))
 assert(!check({},{},{solUsd:51}))
 assert(!check({},{},{},{costs:3}))
 assert(!check({},{},{},{quoteAt:now-24}))
 assert(!check({},{},{},{scanAt:now-25}))
 assert(!check({},{},{},{quoted:false}))
 assert(!check({},{},{},{wallets:0}))
 assert(!check({},{},{},{},{cap:2000}))
 assert(!check({},{},{},{},{holders:1}))
 assert(!check({setup:.1}))
 assert(!check({amount:19000000n}))
 assert(!check({sale:{minimum:10000n}}))
})
test('reserve USDC account funding only when the sale creates it',async()=>{
 const mint='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
 const use=[{address:'dest',program:'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',mint}]
 const via={mints:['reward',mint,'sol']},direct={mints:['sol','reward']}
 const accounts=new Map([['dest',null]])
 const calls=[]
 const rpc=async(...args)=>{calls.push(args);return 2039280}
 assert.equal(await sdk.exitFunding(direct,via,use,accounts,rpc),.00203928)
 assert.equal(await sdk.exitFunding(via,via,use,accounts,rpc),0)
 assert.equal(await sdk.exitFunding(direct,direct,use,accounts,rpc),0)
 assert.equal(await sdk.exitFunding(null,via,use,accounts,rpc),0)
 await assert.rejects(sdk.exitFunding(direct,via,use,new Map(),rpc))
 for(const amount of [undefined,0,-1,.5,Infinity,5e6])await assert.rejects(sdk.exitFunding(direct,via,use,accounts,async()=>amount))
 accounts.set('dest',{lamports:2039280})
 assert.equal(await sdk.exitFunding(direct,via,use,accounts,rpc),0)
 assert.deepEqual(calls,[['getMinimumBalanceForRentExemption',165]])
})
test('a marginal buy is blocked when exit funding would erase its gain',()=>{
 const check=extra=>sdk.entryTest({...order,cost:1.7,exitReserve:extra},crossing,row,row.rank,{},now+2)
 assert(check(0).ok)
 assert(!check(.00203928).ok)
 assert(!check(undefined).ok)
})
const turn=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))}
function setup(mode='pair'){
 const request={...order,mode},local=structuredClone(row)
 const c={sent:[],clock:now*1000,online:true,same:true,match:true,raw:4000000n,events:new Map(),phase:[],height:1010}
 const rpc=async(method,...args)=>{
   if(method==='getBlockHeight')return c.height
   if(method==='getSignaturesForAddress')return []
   if(method==='getTransaction')return c.events.get(args[0])
   if(method==='sendTransaction'){
     c.sent.push(args[0])
     if(c.fail)throw Error('Connection lost after submission')
     return args[0]
   }
   if(method==='getSignatureStatuses')return {value:[{err:c.txError,slot:c.sent.length===1?103:109,confirmationStatus:'confirmed'}]}
   throw Error('unexpected method')
 }
 const fake={
  signingRequest(){return {copies:[1,2],check(){return Object.fromEntries(['buy','sell'].map(side=>[side,{signature:side,wire:new Uint8Array(64)}]))}}},
  async vaultRead(){return {raw:c.raw,slot:100}},async balances(){return {slot:100}},
  matchesBalance(){return c.match},async simulate(p,side){if(c.rejectSim)throw Error('Failed simulation');return {setup:c.funding??(side==='sell'&&p.mode==='pair'?p.exitReserve:p.setup)}},
  entryTest:sdk.entryTest,eventFor:(_,v)=>v,encoded:x=>x.signature
 }
 const env={rpc,sdk:fake,now:()=>c.clock,online:()=>c.online,same:()=>c.same,row:()=>local,error:e=>e.message,notify:o=>c.phase.push(o.phase),
   sign:async()=>{if(c.rejectSign)throw Error('Declined');return []},listen:(_,cb)=>{c.send=cb;return {close(){}}}}
 c.run=new StonkRun(request,{},env)
 c.start=async()=>{await c.run.arm();await turn()}
 c.advance=async(ms=1000)=>{c.clock+=ms;c.run.tick();await turn()}
 c.event=async e=>{c.events.set(e.sig,e);if(e.kind==='deposit')c.raw=e.post;c.send(e.sig,e.slot);await turn()}
 return c
}
test('one buy, one verified credit, one full sell, no duplicate submissions',async()=>{
 const c=setup();await c.start()
 await c.event({...reward,slot:97})
 assert.equal(c.run.phase,'buy')
 await c.event(crossing)
 await c.event(crossing)
 assert.deepEqual(c.sent,['buy'])
 await c.advance()
 assert.equal(c.run.phase,'reward')
 await c.event({...reward,slot:103,sig:'old'})
 await c.event({...reward,kind:'otherPayout',sig:'other'})
 assert.deepEqual(c.sent,['buy'])
 await c.event(reward);await c.advance()
 await c.event(reward);await c.advance()
 assert.deepEqual(c.sent,['buy','sell'])
 assert.equal(c.run.signed,null)
 assert(c.run.sold)
})
test('buy only and sell only maintain separate authority',async()=>{
 for(const side of ['buy','sell']){
   const c=setup(side);await c.start()
   if(side==='buy')await c.event(crossing)
   else await c.event({...reward,kind:'otherPayout',sig:'other'})
   await c.advance();await c.event(reward);await c.advance()
   assert.deepEqual(c.sent,[side])
 }
})
test('expiry, disconnect, denial, missing data, fresh quote failure, balance change, cancellation',async()=>{
 for(const reason of ['expired','offline','changed','rejectSign','rejectSim','balance','cancel','late','blockheight']){
   const c=setup()
   if(reason==='rejectSign')c.rejectSign=true
   if(reason==='late')c.raw=5800000n
   await c.start()
   if(reason==='blockheight')c.height=1149
   if(reason==='expired')await c.advance(56000)
   if(reason==='offline')c.online=false
   if(reason==='changed')c.same=false
   if(reason==='rejectSim')c.rejectSim=true
   if(reason==='balance')c.match=false
   if(reason==='cancel')c.run.end('cancel')
   if(c.send)await c.event(crossing)
   assert.deepEqual(c.sent,[],reason)
   assert.equal(c.run.signed,null,reason)
 }
})
test('no repeat on unknown broadcast status and no sale on a failed buy',async()=>{
 for(const fail of ['fail','txError']){
   const c=setup();await c.start();c[fail]=true
   await c.event(crossing);await c.advance();await c.event(crossing);await c.event(reward)
   assert.deepEqual(c.sent,['buy']);assert(!c.run.live)
 }
})
test('exit stops if full approved balance changed or reward failed to arrive',async()=>{
 const c=setup();await c.start();await c.event(crossing);await c.advance()
 c.match=false;await c.event(reward);assert.deepEqual(c.sent,['buy']);assert(!c.run.live)
 const d=setup();await d.start();await d.event(crossing);await d.advance()
 await d.advance(57000);await d.event(reward);assert.deepEqual(d.sent,['buy']);assert(!d.run.live)
})
test('a change in account funding stops only the unsubmitted swap',async()=>{
 for(const mode of ['pair','buy','sell']){
   const c=setup(mode);await c.start()
   if(mode==='pair'){await c.event(crossing);await c.advance()}
   c.funding=mode==='pair' ? .000000001 : .001000001
   await c.event(mode==='buy'?crossing:reward)
   assert.equal(c.run.live,false)
   assert.match(c.run.message,/funding exceeded/)
   assert.deepEqual(c.sent,mode==='pair'?['buy']:[])
 }
})


test('near block expiry disarms idle approval without waiting for a vault transaction',async()=>{
 const c=setup();await c.start()
 assert.equal(c.run.phase,'buy')
 c.height=1145
 await c.advance(4000)
 assert.equal(c.run.phase,'ended')
 assert.match(c.run.message,/block expiry/)
 assert.equal(c.run.signed,null)
 assert.deepEqual(c.sent,[])
})
