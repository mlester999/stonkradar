'use strict'
// Synthetic identities and an in-memory ledger only. No real funds, wallet or RPC.
const test=require('node:test')
const assert=require('node:assert/strict')
const crypto=require('node:crypto')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const sdk=require('./solana.js')
const budget=require('./budget.cjs')
const {Worker}=require('./worker.cjs')
const {transport}=require('./chain.cjs')
const accepted=account=>({account,acceptLoss:true,allowRecurring:true,maxWaitSec:0,minCover:1})
const wallet=()=>{
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
 return {id:sdk.address(Buffer.from(publicKey.export({format:'jwk'}).x,'base64url')),sign(tx){
  tx.addSignature(tx.message.staticAccountKeys[0],crypto.sign(null,tx.message.serialize(),privateKey))
  return Buffer.from(tx.serialize()).toString('base64')
 }}
}
const pass=()=>crypto.randomBytes(24).toString('hex')
const policy=owner=>({owner,lamports:700000000,cap:5000,holders:12,allowIssuer:false})
const hash=wallet().id
function store(){
 let saved
 return {write:data=>{saved=structuredClone(data)},exists:()=>!!saved,load:()=>structuredClone(saved),retire:()=>{saved=null}}
}
function localChain(main){
 const log=[]
 const sent=new Map()
 let balance=0
 let height=330
 const api={
  log,verify:async()=>{},balance:async who=>who===main?2000000000:balance,
  tokens:async()=>[],signatures:async()=>[],fee:async()=>5000,
  simulateTransfer:async()=>{},recent:async()=>({blockhash:hash,lastValidBlockHeight:height+150}),
  height:async()=>height,advance:n=>{height+=n},
  broadcast:async signed=>{
    const wire=Buffer.from(signed.wire)
    const n=Number(wire.readBigUInt64LE(wire.length-9)) // v0 lookup table count is the final byte
    const from=sdk.address(wire.subarray(70,102))
    const to=sdk.address(wire.subarray(102,134))
    assert.equal(wire[0],1)
    sent.set(signed.signature,{slot:10+log.length,failed:false})
    log.push({from,to,n})
    balance=from===main?balance+n:balance-n-5000
  },
  status:async sig=>sent.get(sig),
  confirm:async sig=>sent.get(sig)
 }
 return api
}
test('budget policy isolates keys, rejects invalid amounts, weak passwords and pasted seed phrases',()=>{
 const main=wallet(),p=policy(main.id)
 for(const value of [0,-1,1.2,Infinity,NaN,1e13])assert.throws(()=>budget.validPolicy({...p,lamports:value}))
 for(const value of ['','short','[1,2,3,4,5,6,7,8]',Array(12).fill('example').join(' ')])assert.throws(()=>budget.validPass(value))
 assert.throws(()=>sdk.transferSol(main.id,main.id,1,hash))
 assert.throws(()=>sdk.transferSol('not a wallet',main.id,1,hash))
 assert.throws(()=>budget.validPolicy({...p,holders:0}))
 assert.throws(()=>budget.validPolicy({...p,cap:Infinity}))
 assert.equal(budget.validPolicy(p).maxWaitSec,0)
 assert.equal(budget.validPolicy(p).minCover,1)
 for(const maxWaitSec of [-1,1,90,999,true,'120',null])assert.throws(()=>budget.validPolicy({...p,maxWaitSec}))
 for(const minCover of [0,1.2,6,'1',null])assert.throws(()=>budget.validPolicy({...p,minCover}))
})
test('encrypted file is private, authenticated, atomic and portable only in recovery mode',async t=>{
 const m=wallet(),p={...policy(m.id),maxWaitSec:120,minCover:2},password=pass()
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sr-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const d=budget.disk(dir)
 const original=await budget.create(password,p)
 assert.notEqual(original.wallet,m.id)
 original.record.pending={signature:'signed transaction marker'}
 d.write(original.save(),true)
 assert.throws(()=>d.write(original.save(),true))
 const first=d.load()
 assert(!JSON.stringify(first).includes(password))
 assert(!JSON.stringify(first).includes(original.wallet))
 assert(!JSON.stringify(first).includes(m.id))
 assert(!JSON.stringify(first).includes('marker'))
 assert.equal(fs.statSync(path.join(dir,'budget-v1.json')).mode&0o777,0o600)
 d.write(original.save());assert.notEqual(d.load().iv,first.iv)
 const restored=await budget.unlock(d.load(),password)
 assert.equal(restored.wallet,original.wallet)
 assert.deepEqual(restored.record,original.record)
 assert.deepEqual(restored.policy,p)
 assert.throws(()=>{restored.policy.owner=wallet().id})
 const backup=await budget.unlock(original.backup(),password)
 assert.deepEqual(backup.record,{recovery:true})
 assert.deepEqual(backup.policy,p)
 await assert.rejects(budget.unlock(first,pass()))
 const c=Buffer.from(first.payload,'base64');c[0]^=1
 await assert.rejects(budget.unlock({...first,payload:c.toString('base64')},password))
 const tx=sdk.transferSol(original.wallet,m.id,5,hash)
 const signed=restored.sign(tx)
 assert(signed.wire.length>135)
 const forged=sdk.transferSol(m.id,original.wallet,5,hash)
 assert.throws(()=>restored.sign(forged))
 d.retire();assert(!d.exists())
 original.destroy();restored.destroy();backup.destroy()
})
test('one fixed approved SOL transfer, no changed recipient, no repeated funding, and an exact return after fees',async()=>{
 const m=wallet(),p=policy(m.id),password=pass(),d=store(),chain=localChain(m.id)
 const worker=new Worker(d,chain)
 const call=(action,args={},token=worker.token,owner=m.id)=>worker.command({action,args,token,owner,solUsd:50})
 const created=await call('create',{...p,password})
 const s=created.state
 assert.equal(s.active,false);assert.equal(chain.log.length,0)
 await assert.rejects(call('draft'),/backup/)
 assert.equal((await call('status',{},'')).state,undefined)
 await assert.rejects(call('backup',{},'invalid'))
 const {file}=await call('backup')
 await call('verify',{file,password})
 await assert.rejects(call('draft',{},worker.token,wallet().id))
 const wire=(to=s.account,n=p.lamports)=>m.sign(sdk.transferSol(m.id,to,n,hash))
 const approve=wire=>call('fund',{wire,confirm:accepted(s.account)})
 await call('draft');await assert.rejects(approve(wire(wallet().id)))
 await call('draft');await assert.rejects(approve(wire(s.account,p.lamports+1)))
 await call('draft');chain.advance(150);await assert.rejects(approve(wire()),/expired/)
 await call('draft');await call('stop');await assert.rejects(approve(wire()))
 assert.equal(chain.log.length,0)
 await call('draft')
 const funding=await approve(wire())
 assert(funding.state.active)
 assert.deepEqual(chain.log,[{from:m.id,to:s.account,n:p.lamports}])
 await assert.rejects(approve(wire()))
 await assert.rejects(call('return',{confirm:s.account}))
 assert((await call('status')).status.active)
 await call('stop',{},'')
 await assert.rejects(call('draft'))
 await assert.rejects(call('start',{confirm:accepted(s.account)},''))
 await call('start',{confirm:accepted(s.account)})
 assert.equal(chain.log.length,1)
 await call('stop')
 await call('lock')
 assert.equal(worker.session,null)
 const unlocked=await call('unlock',{password})
 assert(!unlocked.state.active)
 assert.equal(unlocked.state.account,s.account)
 await assert.rejects(call('return',{confirm:wallet().id}))
 await call('return',{confirm:s.account})
 assert.deepEqual(chain.log[1],{from:s.account,to:m.id,n:p.lamports-5000})
 assert.equal((await call('status')).state.amount,0)
 await assert.rejects(call('start',{confirm:accepted(s.account)}))
 await call('archive')
 assert(!d.exists())
 await call('restore',{file,password})
 await assert.rejects(call('start',{confirm:accepted(s.account)}))
 await assert.rejects(call('draft'))
})
test('funding and every restart require explicit loss and recurring trade acknowledgements for this budget',async()=>{
 const m=wallet(),p=policy(m.id),password=pass(),chain=localChain(m.id)
 const worker=new Worker(store(),chain)
 const call=(action,args={})=>worker.command({action,args,token:worker.token,owner:m.id,solUsd:50})
 const {state:{account}}=await call('create',{...p,password})
 const {file}=await call('backup')
 await call('verify',{file,password})
 const wire=m.sign(sdk.transferSol(m.id,account,p.lamports,hash))
 const invalid=[account,null,{},accepted(m.id),{account,allowRecurring:true},{account,acceptLoss:true},
                {...accepted(account),acceptLoss:'true'},{...accepted(account),allowRecurring:1}]
 for(const confirm of invalid){
   await call('draft')
   await assert.rejects(call('fund',{confirm,wire}),/confirm recurring/)
   assert.equal(chain.log.length,0)
 }
 await call('draft')
 await call('fund',{confirm:accepted(account),wire})
 await call('stop')
 for(const confirm of invalid){
   await assert.rejects(call('start',{confirm}),/confirm recurring/)
   assert.equal((await call('status')).status.active,false)
 }
 assert.equal(chain.log.length,1)
 // Stopping and returning the budget remain independent of trading consent.
 await call('return',{confirm:account})
 assert.equal(chain.log[1].to,m.id)
})
test('a new timer or reward buffer cannot be substituted when funding or restarting',async()=>{
 const m=wallet(),p={...policy(m.id),maxWaitSec:180,minCover:2},password=pass(),chain=localChain(m.id)
 const worker=new Worker(store(),chain)
 const call=(action,args={})=>worker.command({action,args,token:worker.token,owner:m.id,solUsd:50})
 const {state:{account}}=await call('create',{...p,password})
 const {file}=await call('backup')
 await call('verify',{file,password})
 const wire=m.sign(sdk.transferSol(m.id,account,p.lamports,hash))
 const confirm={...accepted(account),maxWaitSec:180,minCover:2}
 for(const invalid of [accepted(account),{...confirm,minCover:1},{...confirm,maxWaitSec:120},{...confirm,maxWaitSec:undefined}]){
   await call('draft')
   await assert.rejects(call('fund',{confirm:invalid,wire}),/timed sale/)
   assert.equal(chain.log.length,0)
 }
 await call('draft')
 await call('fund',{confirm,wire})
 await call('stop')
 await assert.rejects(call('start',{confirm:accepted(account)}),/timed sale/)
 assert.equal((await call('status')).status.active,false)
 await call('start',{confirm})
 assert.equal((await call('status')).status.active,true)
 await call('stop')
})
test('transport checks full mainnet identifier, immutable cluster, slot bounds and preflight options',async()=>{
 const calls=[]
 const t=transport(async(m,...p)=>{
  calls.push([m,...p])
  if(m==='getGenesisHash')return '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
  if(m==='sendTransaction')return 'test-signature'
  if(m==='getSignatureStatuses')return {value:[{confirmationStatus:'processed',slot:43}]}
 })
 await t.verify()
 await assert.rejects(transport(async()=>'wrong network').verify())
 await t.broadcast({signature:'test-signature',wire:Uint8Array.from([1,2,3])})
 assert.deepEqual(calls[1][2],{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0})
 assert.equal(await t.status('test-signature'),null)
 const market=t.market('budget',{mint:'selected'})
 assert.throws(()=>market('sendTransaction','arbitrary'))
 await market('getTokenAccountsByOwner',23)
 assert.deepEqual(calls.at(-1).slice(1),['budget',{mint:'selected'},{commitment:'confirmed',minContextSlot:23,encoding:'base64'}])
})


test('a blocked token cannot prevent an explicit SOL-only return to the fixed original wallet',async()=>{
 const m=wallet(),p=policy(m.id),password=pass(),d=store(),chain=localChain(m.id)
 const worker=new Worker(d,chain)
 const call=(action,args={})=>worker.command({action,args,token:worker.token,owner:m.id,solUsd:50})
 const {state:s}=await call('create',{...p,password})
 const {file}=await call('backup')
 await call('verify',{file,password})
 await call('draft')
 const wire=m.sign(sdk.transferSol(m.id,s.account,p.lamports,hash))
 await call('fund',{confirm:accepted(s.account),wire})
 await call('stop')
 chain.tokens=async()=>{throw Error('Frozen token')}
 await assert.rejects(call('return',{confirm:s.account}),/Frozen token/)
 await call('returnSol',{confirm:s.account})
 assert.equal(worker.session.amount,0)
 assert.equal(worker.session.tokenCount,null)
 assert(worker.session.record.recovery)
 assert.deepEqual(chain.log[1],{from:s.account,to:m.id,n:p.lamports-5000})
 await assert.rejects(call('archive'))
})
