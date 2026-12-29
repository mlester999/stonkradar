// Node 22+. No wallet, RPC or network access. All balances and instructions below are synthetic fixtures.
const test=require('node:test')
const assert=require('node:assert/strict')
const sdk=require('./solana.js')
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
