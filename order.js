'use strict'
// One explicit wallet approval, one mint and no automatic retries or renewal.
// The environment supplies public reads, the local wallet adapter and status rendering.
class StonkRun {
 constructor(plan,limits,env){
  this.plan=plan;this.env=env;this.limits={...limits};this.nextHeight=0
  this.phase='review';this.message='';this.symbol=plan.r.symbol;this.mint=plan.r.mint
  this.history=[];this.used=new Set();this.seen=new Set();this.queue=new Map()
  this.signed=null;this.socket=null;this.nextPoll=0;this.delay=0;this.working=false
  this.pending=null;this.locked=false;this.bought=false;this.watching=false
 }
 get current(){return this.env.now?.()??Date.now()}
 get left(){return Math.max(0,Math.ceil((this.plan.expires-this.current)/1000))}
 get live(){return this.phase!=='ended'}
 get stale(){return this.current>=this.plan.expires||this.current<this.plan.born-1000}
 setPhase(phase,message){
  this.phase=phase;this.message=message
  this.env.notify(this)
 }
 check(exempt=false){
  if(!this.live)throw Error('Order already closed.')
  if(!this.env.same(this.plan))throw Error('The wallet, mint, costs or server session changed.')
  if(!exempt&&this.stale)throw Error('Approval expired. A fresh review and signature are required.')
  if(!exempt&&!this.env.online())throw Error('The data feed is delayed. Order stopped.')
 }
 wipe(){
  if(this.signed)for(const sig of Object.values(this.signed))sig?.wire.fill(0)
  this.signed=null;this.queue.clear();this.watching=false
  try{this.socket?.close()}catch{}
  this.socket=null
 }
 end(message){
   if(!this.live)return
   this.wipe()
   if(this.pending)message+=' A submitted transaction may still settle. Check your wallet before another order.'
   else if(this.bought&&!this.sold)message+=' Your coin balance may still need a manual sale.'
   this.setPhase('ended',message)
 }
 verifyHeight(height){
   if(!Number.isSafeInteger(height)||height<=0||!Number.isSafeInteger(this.plan.lastValidBlockHeight)||height+6>=this.plan.lastValidBlockHeight){
     throw Error('Solana block expiry is too close. Review a new order.')
   }
   this.nextHeight=this.current+Math.min(3600,Math.max(640,(this.plan.lastValidBlockHeight-height-6)*90))
 }
 async arm(){
   if(this.phase!=='review'||this.locked)return
   this.locked=true
   try{
     this.check()
     const p=this.plan,req=this.env.sdk.signingRequest(p)
     this.setPhase('signing','Check the mint and amounts in your wallet. No transaction will be submitted on approval alone.')
     const response=await this.env.sign(p.owner,req.copies,()=>this.live&&!this.stale&&this.phase==='signing')
     this.check()
     this.signed=req.check(response)
     this.setPhase('verifying','Checking the starting balance and approval window…')
     const [initial,height,balance]=await Promise.all([this.env.sdk.vaultRead(p,this.env.rpc),this.env.rpc('getBlockHeight'),this.env.sdk.balances(p.r,p.owner,this.env.rpc)])
     this.check()
     this.verifyHeight(height)
     if(!this.env.sdk.matchesBalance(p,balance,'buy'))throw Error('Coin balance changed before approval.')
     const r=this.env.row()
     if(p.mode!=='sell'&&(!(r.fx>0)||r.funded>=5||Number(initial.raw)/10**p.r.decimals*r.fx>=5))throw Error('The vault was already funded when approval completed. No late buy.')
     this.boundary=Math.max(initial.slot,balance.slot);this.before=initial.raw;this.armTime=this.current
     this.watching=true
     this.setPhase(p.mode==='sell'?'reward':'buy',p.mode==='sell'?'Waiting for a verified payment into your wallet.':'Watching for a new deposit that takes the vault from below $5 to $5 or more.')
     this.listen()
     this.tick()
   }catch(e){this.end(this.env.error(e))}
 }
 listen(){
   try{
     this.socket=this.env.listen(this.plan.r.vault,(sig,slot)=>{
       if(this.watching&&slot>this.boundary&&typeof sig==='string'&&!this.seen.has(sig)){
         this.queue.set(sig,slot);this.tick()
       }
     })
   }catch{this.socket=null}
 }
 tick(){
   if(!this.live)return
   try{this.check(!!this.pending)}catch(e){this.end(this.env.error(e));return}
   if(this.pending&&this.current-this.pending.started>35000){
     this.end('Confirmation timed out.');return
   }
   if(this.working||!this.watching||this.current<this.delay)return
   if(this.pending||this.queue.size||this.current>=this.nextPoll||this.current>=this.nextHeight){
      this.working=true
      this.poll().catch(e=>this.end(this.env.error(e))).finally(()=>{this.working=false})
   }
 }
 async poll(){
   const {rpc,sdk}=this.env
   if(this.pending){
     const pending=this.pending
     this.delay=this.current+780
     const res=await rpc('getSignatureStatuses',pending.sig)
     this.check(true)
     const ok=res.value?.[0]
     if(!ok)return
     if(ok.err){this.pending=null;this.end('The '+pending.side+' failed on Solana. It will not be retried.');return}
     if(!['confirmed','finalized'].includes(ok.confirmationStatus)||!Number.isSafeInteger(ok.slot))return
     this.pending=null
     this.history.at(-1).confirmed=true
     if(pending.side==='sell'){this.sold=true;this.end('Sale confirmed. The approved coin balance was sold. Your separate reward was kept.');return}
     this.bought=true
     if(this.plan.mode!=='pair'){this.end('Buy confirmed. No automatic sale was approved.');return}
     this.check()
     this.boundary=ok.slot;this.nextPoll=0;this.delay=0
     this.setPhase('reward','Buy confirmed. Waiting for a reward credited to your wallet before selling.')
     return
   }
   this.check()
   if(!['buy','reward'].includes(this.phase))return
   if(!this.queue.size&&this.current>=this.nextHeight){
     const height=await rpc('getBlockHeight')
     this.check()
     this.verifyHeight(height)
     if(this.current<this.nextPoll&&!this.queue.size)return
   }
   if(!this.queue.size){
     this.nextPoll=this.current+1900
     const items=await rpc('getSignaturesForAddress')
     this.check()
     if(!Array.isArray(items))throw Error('Could not verify recent vault activity.')
     for(const h of items)if(!h.err&&h.slot>this.boundary&&!this.seen.has(h.signature))this.queue.set(h.signature,h.slot)
   }
   const events=Array.from(this.queue.entries()).sort((a,b)=>a[1]-b[1])
   // Process in slot order. A payout cannot precede the confirmed buy.
   for(const [signature,slot] of events){
     if(this.pending||!this.live)return
     if(slot<=this.boundary||this.seen.has(signature)){this.queue.delete(signature);continue}
     const tx=await rpc('getTransaction',signature)
     this.check()
     if(!tx){this.delay=this.current+330;return}
     this.queue.delete(signature);this.seen.add(signature)
     const e=sdk.eventFor(this.plan,tx,signature)
     if(!e||e.slot!==slot||e.slot<=this.boundary)continue
     if(this.phase==='buy'){
       if(e.kind!=='deposit'){
         this.end('A payout was detected before entry. The next round needs a new approval.');return
       }
       const r=this.env.row(),factor=r.fx/10**r.decimals
       if(e.post<e.pre||e.pre!==this.before){this.end('Vault history changed before entry. No order submitted.');return}
       this.before=e.post
       if(!(factor>0)||Number(e.pre)*factor>=5){this.end('No fresh deposit crossing from below $5.');return}
       if(Number(e.post)*factor<5)continue
       await this.submit('buy',e);return
     }
     if(this.phase==='reward'&&e.kind==='receipt'&&e.credit>0n){
       await this.submit('sell',e);return
     }
   }
 }
 verdict(e){
   const row=this.env.row()
   const result=this.env.sdk.entryTest(this.plan,e,row,row?.rank,this.limits,this.current/1000)
   if(!result.ok)throw Error(result.reason)
   return result
 }
 async submit(side,event){
   if(this.used.has(side)||this.pending||!this.live)return
   if(side==='buy'&&this.phase!=='buy'||side==='sell'&&this.phase!=='reward')return
   this.used.add(side)
   this.check()
   const {sdk,rpc}=this.env,p=this.plan
   if(side==='buy')this.verdict(event)
   else if(!(event.kind==='receipt'&&event.credit>0n&&event.slot>this.boundary))throw Error('No matching reward credit.')
   this.setPhase('checking',side==='buy'?'Deposit verified. Rechecking costs and vault balance…':'Reward received. Rechecking your approved balance and sell minimum…')
   const [v,h,b,sim]=await Promise.all([side==='buy'?sdk.vaultRead(p,rpc,event.slot):null,rpc('getBlockHeight'),
    sdk.balances(p.r,p.owner,rpc,event.slot),sdk.simulate(p,side,rpc,event.slot)])
   this.check()
   this.verifyHeight(h)
   if(!sdk.matchesBalance(p,b,side))throw Error('The coin balance changed. A full sale requires a new approval.')
   const allowance=side==='sell'&&p.mode==='pair'?p.exitReserve:p.setup
   if(!(Number.isFinite(allowance)&&sim.setup>=0&&sim.setup<=allowance))throw Error('Account funding exceeded the amount in your review. No new swap was sent.')
   if(side==='buy'){
     if(v.raw!==event.post)throw Error('The vault balance changed before entry.')
     this.verdict(event)
   }
   const auth=this.signed?.[side]
   if(!auth)throw Error('The wallet has not approved this transaction.')
   const sig=auth.signature
   this.check()
   this.pending={side,sig,started:this.current}
   this.history.push({side,sig,confirmed:false,ref:event.sig})
   this.setPhase('sent','Submitting the approved '+side+'. Waiting for Solana confirmation…')
   // The only broadcast path. One invocation per side, with provider retries disabled.
   this.check()
   const data=sdk.encoded(auth)
   auth.wire.fill(0);delete this.signed[side]
   const submitted=await rpc('sendTransaction',data)
   if(submitted!==sig)throw Error('Solana returned an unexpected confirmation reference.')
   this.delay=this.current+450
 }
}
if(typeof module!=='undefined'&&module.exports)module.exports=StonkRun
