'use strict'
// Private stdin / stdout protocol. Only bot_service.py may pass verified market
// rows, SOL prices and a connected owner. Browser messages are allowlisted there.
const readline=require('node:readline')
const crypto=require('node:crypto')
const budget=require('./budget.cjs')
const {transport}=require('./chain.cjs')
const {Trader,initial,limitText,publicError}=require('./trader.cjs')
const {check}=budget
class Worker{
 constructor(store=budget.disk(),chain=transport(),emit=()=>{}){
   this.store=store;this.chain=chain;this.emit=emit
   this.session=null;this.locked=false;this.activeAt=Date.now()
   this.seq=0;this.token='';this.epoch=0
 }
 valid(token){return this.session&&typeof token==='string'&&token.length===64&&this.token===token}
 publicState(){
   const s=this.session?.state()
   return {exists:this.store.exists(),active:!!s?.active,phase:s?.phase||(this.store.exists()?'locked':'off'),
     pending:!!s?.pending,busy:!!s?.busy,version:this.seq,holding:!!s?.current&&!s.current.sold,rewardPending:!!s?.current?.sold,
     received:!!s?.current?.receipt,deadline:s?.current?.deadline||null,timedOut:!!s?.timedOut}
 }
 publish(){this.seq++;this.emit(this.publicState(),this.session?.record.position?.r.mint||'',
    this.session?.active?{cap:this.session.policy.cap,holders:this.session.policy.holders}:null)}
 forget(){
   this.session?.v.destroy()
   this.session=null;this.token='';this.publish()
 }
 expire(){
   if(this.session&&!this.locked&&!this.session.active&&!this.session.busy&&Date.now()-this.activeAt>600000)this.forget()
 }
 async install(v,mode){
   if(mode)this.store.write(v.save(),true)
   this.session=new Trader(v,this.store,this.chain,()=>this.publish())
   this.token=crypto.randomBytes(32).toString('hex')
   this.publish()
 }
 tick(rows,price){
  const session=this.session
  if(session)session.tick(rows,price)?.catch(()=>session.stop('The market task stopped unexpectedly. Check the last transaction.'))
 }
 async command(m){
  const {action,token,owner,args={},solUsd}=m
  this.expire()
  const auth=this.valid(token)
  const result=(extra={})=>({status:this.publicState(),state:this.session?.state(),...extra})
  if(action==='status')return auth?result():{status:this.publicState()}
  if(action==='stop'){
   this.activeAt=Date.now();this.epoch++;this.session?.stop()
   return auth?result():{status:this.publicState()}
  }
  check(!this.locked,'A budget request is already in progress.')
  this.locked=true
  const epoch=this.epoch
  try{
    if(['create','unlock','restore'].includes(action)){
     check(!this.session?.busy,'Wait for the submitted transaction to settle.')
     if(action==='create'){
       check(!this.store.exists()&&!this.session,'Unlock the existing budget first.')
       const policy=budget.validPolicy({...args,owner})
       check(solUsd>0&&policy.lamports>=initial(solUsd),limitText)
       const v=await budget.create(args.password,policy)
       await this.install(v,true)
     }else{
       const importing=action==='restore'
       check(importing?!this.store.exists():this.store.exists(),importing?'An existing budget is already on this device.':'No saved budget was found.')
       const v=await budget.unlock(importing?args.file:this.store.load(),args.password)
       if(this.session){
         check(this.session.owner===v.wallet,'Budget mismatch.')
         v.destroy()
         this.token=crypto.randomBytes(32).toString('hex')
       }else{
         if(importing)v.record={recovery:true,backed:true}
         await this.install(v,importing)
       }
     }
     this.activeAt=Date.now()
     return result({token:this.token})
    }
    check(auth,'Unlock the budget to manage it in this tab.')
    const t=this.session
    this.activeAt=Date.now()
    if(action==='backup')return result({file:t.v.backup()})
    if(action==='verify'){
      const copy=await budget.unlock(args.file,args.password)
      try{
       check(copy.wallet===t.owner&&JSON.stringify(copy.policy)===JSON.stringify(t.policy)&&copy.record.recovery,
        'Select the backup for this trading account.')
       t.record.backed=true;t.persist()
      }finally{copy.destroy()}
      return result()
    }
    if(action==='lock'){
      check(!t.busy&&!t.active,'Stop trading before locking.')
      this.forget();return {status:this.publicState()}
    }
    if(action==='refresh'){
      check(!t.active&&!t.busy,'The trading account is in use.')
      await t.exclusive(()=>t.refresh())
      if(t.phase!=='empty')t.show('off',t.record.pending?'Check the pending transaction.':t.record.recovery?'Return mode. This backup cannot open new positions.':'Balance checked. Auto trading is off.')
    }else if(action==='archive'){
      check(!t.active&&!t.busy&&!t.record.pending,'Stop trading and resolve pending transactions first.')
      if(t.record.used||t.record.recovery||t.record.funded){
       const list=await t.exclusive(()=>t.refresh())
       check(t.amount===0&&!list.length,'Return the budget to the original wallet first.')
      }else{
       check(!t.draft,'Cancel the funding review before closing this account.')
      }
      this.store.retire();this.forget()
      return {status:this.publicState()}
    }else if(action==='return'||action==='returnSol'){
      check(args.confirm===t.owner,'Confirm the trading account first.')
      check(t.record.used||t.record.recovery,'This budget has not been funded.')
      await t.sweep(action==='returnSol')
    }else{
      check(solUsd>0&&Number.isFinite(solUsd),'Wait for the SOL price feed.')
      t.solUsd=solUsd;t.lastTick=Date.now()
      check(epoch===this.epoch&&!t.active,'Stop the previous session first.')
      if(action==='draft')return result({draft:await t.prepareFunding(owner)})
      if(action==='fund'||action==='start'){
       const review=args.confirm
       check(review?.account===t.owner&&review.acceptLoss===true&&review.allowRecurring===true,
         'Review the risk of losing the entire budget and confirm recurring trades first.')
       check(review.maxWaitSec===t.policy.maxWaitSec&&review.minCover===t.policy.minCover,
         'Confirm the reward buffer and timed sale settings for this budget.')
      }
      if(action==='fund'){
       await t.fund(owner,args.wire)
      }else if(action==='start'){
       check(t.record.funded,'Confirm the funded budget first.')
       await t.resume()
      }else throw Error('Unknown budget action.')
    }
    return result()
  }catch(e){
    if(this.session&&['fund','start','return','returnSol'].includes(action)&&auth&&!this.session.active)this.session.stop(publicError(e))
    if(e?.code)throw Error('Could not complete the local budget operation. Check free space and permissions.')
    throw e
  }finally{this.locked=false}
 }
}
if(require.main===module){
 const write=packet=>process.stdout.write(JSON.stringify(packet)+'\n')
 const worker=new Worker(undefined,undefined,(status,mint,limits)=>write({status,mint,limits}))
 const lines=readline.createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false})
 lines.on('line',line=>{
   let m
   try{m=JSON.parse(line)}catch{return}
   if(m.action==='market'){worker.tick(m.rows,m.solUsd);return}
   worker.command(m).then(data=>write({id:m.id,data})).catch(e=>write({id:m.id,error:publicError(e)}))
 })
 lines.on('close',()=>{worker.session?.stop();process.exit(0)})
 setInterval(()=>worker.expire(),10000).unref()
}
module.exports={Worker}
