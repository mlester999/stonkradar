'use strict'
const sdk=require('./solana.js')
const {check}=require('./budget.cjs')
const {TOKEN}=require('./chain.cjs')
const SCALE=1e9
const RESERVE=20000000
const compact=r=>Object.fromEntries(['mint','vault','registry','quoteMint','quoteSymbol','symbol','bps','source','status','pool','decimals','baseDecimals','solUsd','fx','slot','at'].map(k=>[k,r[k]]))
const initial=(usd)=>Math.floor(25*SCALE/usd)+RESERVE
const limitText='Keep at least $25 in SOL plus 0.02 SOL for fees and account deposits.'
const same=(a,b)=>['mint','quoteMint','vault','registry','bps','decimals'].every(k=>a?.[k]===b?.[k])
const publicError=e=>String(e?.message||'Could not complete a verified read.').slice(0,230)
const expired=(p,now)=>!!p&&!p.sold&&!p.receipt&&Number.isSafeInteger(p.deadline)&&now>=p.deadline
const {eligible,covers,crossings}=require('./strategy.js')
class Trader{
 constructor(vault,store,chain,update=()=>{},lib=sdk,clock=()=>Date.now()){
  this.v=vault;this.disk=store;this.chain=chain;this.update=update;this.sdk=lib;this.now=clock
  this.record=vault.record;this.owner=vault.wallet;this.policy=vault.policy
  this.rev=0;this.active=false;this.busy=false;this.amount=null;this.draft=null
  this.seen=new Map();this.rows=new Map();this.checked=new Set()
  this.lastTick=0;this.nextCheck=0;this.nextInventory=0;this.note='Check the balance before starting.'
  this.feed=this.chain.listen?.((...args)=>{
   this.observed(...args)?.catch(()=>this.stop('The live vault check failed. Review the budget.'))
  })
  this.phase='off';this.started=0;this.solUsd=null;this.watch=null;this.exitRetries=0
 }
 persist(){
  try{this.disk.write(this.v.save())}
  catch{
   this.stop('The encrypted record could not be saved. Trading has stopped.')
   throw Error('Check local storage and the last Solana transaction before resuming.')
  }
 }
 state(){
  const d=this.record,p=d.position
  return {exists:true,active:this.active,busy:this.busy,phase:this.phase,note:this.note,
    policy:this.policy,account:this.owner,amount:this.amount,cycles:d.cycles||0,started:this.started,
    current:p?{symbol:p.r.symbol,mint:p.r.mint,net:p.net,receipt:!!p.receipt,sold:!!p.sold,
      deadline:p.receipt||p.sold?null:p.deadline||null}:null,
    timeouts:d.timeouts||0,timedOut:!!d.last?.timedOut&&!d.last.failed&&!this.active,
    watch:this.watch,pending:d.pending?{signature:d.pending.signature,kind:d.pending.kind}:null,
    last:d.last||null,log:d.log||[],recovery:!!d.recovery,funded:!!d.funded,used:!!d.used,
    backed:!!d.backed,balanceAt:this.balanceAt||0,tokenCount:this.tokenCount??null,
    awaiting:!!this.draft}
 }
 show(phase,note){this.phase=phase;this.note=note;this.update(this.state())}
 stop(why){
  this.rev++;this.active=false;this.draft=null;this.seen.clear();this.feed?.close()
  this.show('off',why||(this.record.pending?'Stopped. The submitted transaction may still confirm.':'Stopped. Nothing else will be submitted. Your budget stays in the trading account.'))
 }
 checkRev(rev){check(this.rev===rev,'Stopped before submission.')}
 async exclusive(fn){
  check(!this.busy,'Finishing the previous check. Please wait.')
  this.busy=true;this.update(this.state())
  try{return await fn(this.rev)}finally{this.busy=false;this.update(this.state())}
 }
 async balance(slot){
  this.amount=await this.chain.balance(this.owner,slot)
  this.balanceAt=this.now();return this.amount
 }
 async refresh(solOnly=false){
  const d=this.record
  await this.chain.verify()
  if(d.pending){
   const status=await this.chain.status(d.pending.signature)
   if(status)this.settled(status)
   else if(await this.chain.height(true)>d.pending.height+32){
    // A dropped transaction cannot land after its last valid height. The public
    // RPC may also lack its history. Permit recovery only, never a new entry.
    d.unresolved=d.pending.signature;d.recovery=true;delete d.pending;this.persist()
   }else throw Error('Confirmation is still unknown. Check again shortly. No duplicate will be sent.')
  }
  if(solOnly){this.tokenCount=null;await this.balance(d.last?.slot);return []}
  const [,tokens]=await Promise.all([this.balance(d.last?.slot),this.chain.tokens(this.owner,d.last?.slot)])
  this.tokenCount=tokens.filter(a=>a.amount>0n).length
  return tokens
 }
 settled({failed,slot}){
  const d=this.record,p=d.pending
  check(p&&Number.isSafeInteger(slot),'No matching pending transaction.')
  const last={signature:p.signature,kind:p.kind,slot,failed,at:this.now()}
  const position=p.position||d.position
  if(position){
   last.symbol=position.r.symbol;last.mint=position.r.mint
   if(p.kind==='sell'&&p.timedOut)last.timedOut=true
   if(p.kind==='reward'&&position.receipt){
    last.token=position.r.quoteSymbol
    last.units=Number(position.receipt.credit)/10**position.r.decimals
    if(position.receipt.fx>0)last.value=last.units*position.receipt.fx
   }
  }
  if(!failed){
   if(p.kind==='fund')d.funded=true
   if(p.kind==='buy')d.position={...p.position,boughtAt:slot}
   if(p.kind==='sell'){
    if(p.timedOut){
     d.timeouts=(d.timeouts||0)+1
     delete d.position
    }else d.position.sold=true
   }
   if(p.kind==='reward'){d.cycles=(d.cycles||0)+1;delete d.position}
   if(p.kind==='return token'||p.kind==='return SOL')d.recovery=true
  }
  d.last=last;d.log=[last,...(d.log||[])].slice(0,10)
  delete d.pending;this.persist();this.update(this.state())
  return last
 }
 async send(kind,signed,height,rev,fields={}){
  this.checkRev(rev)
  const d=this.record
  check(!d.pending&&Number.isSafeInteger(height),'Check the pending transaction first.')
  if(kind==='fund')d.used=true
  d.pending={kind,signature:signed.signature,height,...fields}
  this.persist()
  this.checkRev(rev)
  this.show('confirming','Waiting for Solana to confirm the '+kind+'.')
  try{await this.chain.broadcast(signed)}catch{/* Resolve by the known local signature. */}
  const status=await this.chain.confirm(signed.signature)
  check(status,'Confirmation is unknown. Trading paused. Check the transaction before continuing.')
  const last=this.settled(status)
  check(!last.failed,'Solana reported a failed '+kind+'. Review the transaction before continuing.')
  return last
 }
 async sanity(){
  check(this.solUsd>0&&Number.isFinite(this.solUsd)&&this.now()-this.lastTick<7000,'Wait for a verified SOL price before starting.')
  check(!this.record.recovery&&!this.record.pending&&this.record.backed,'Verify the encrypted backup first.')
 }
 async prepareFunding(main){
  return this.exclusive(async rev=>{
    await this.sanity()
    check(!this.active&&main===this.policy.owner&&!this.record.used,'This budget has already been used or belongs to a different wallet.')
    const [tokens,h,history]=await Promise.all([this.refresh(),this.chain.recent(),this.chain.signatures(this.owner,null,1)])
    check(this.amount===0&&tokens.length===0&&history.length===0,'Funding is available only for an unused, empty trading account.')
    const {lamports}=this.policy
    check(lamports>=initial(this.solUsd),limitText)
    const tx=this.sdk.transferSol(main,this.owner,lamports,h.blockhash)
    const [fee,available]=await Promise.all([this.chain.fee(tx),this.chain.balance(main)])
    check(available>=lamports+fee,'The connected wallet needs more SOL to cover this budget and the network fee.')
    await this.chain.simulateTransfer(tx)
    this.checkRev(rev)
    this.draft={verify:this.sdk.signingRequest({owner:main,mode:'buy',buy:tx}).check,...h,at:this.now()}
    this.show('review','Verify the exact SOL transfer and recipient before approving in your wallet.')
    return {blockhash:h.blockhash,fee}
  })
 }
 async fund(main,wire){
  return this.exclusive(async rev=>{
   const draft=this.draft;this.draft=null
   check(!this.active&&main===this.policy.owner&&draft&&!this.record.used,'Funding cancelled. Review the amount again.')
   await this.sanity()
   check(this.now()-draft.at<82000&&draft.lastValidBlockHeight-await this.chain.height()>9,'The funding quote expired. Get a fresh one before approving.')
   check(typeof wire==='string'&&wire.length<2000,'Missing wallet approval.')
   const signed=draft.verify([Buffer.from(wire,'base64')]).buy
   const last=await this.send('fund',signed,draft.lastValidBlockHeight,rev)
   await this.balance(last.slot)
   this.checkRev(rev)
   await this.activate(rev)
  })
 }
 async activate(rev){
  await this.sanity()
  const d=this.record
  check(!this.active&&d.funded&&!d.recovery&&!d.pending,'Check your funded balance first.')
  check(d.position||this.amount>=initial(this.solUsd),limitText)
  this.checkRev(rev)
  this.started=this.now();this.rev++;this.active=true;this.watch=null;this.seen.clear();this.exitRetries=0
  this.checked.clear();this.nextCheck=0;this.nextInventory=0
  this.show(d.position?'holding':'watching',d.position?'Watching this position for its own reward.':'Watching for a fresh deposit across $5 with a positive net estimate.')
 }
 async resume(){
  return this.exclusive(async rev=>{
    check(!this.active,'Auto trading is already on.')
    // A timed sale must always pause for review, including when confirmation
    // was unknown at submission. Reconcile it separately before any restart.
    check(!this.record.pending?.timedOut,'Check the pending transaction and review its result before restarting.')
    const tokens=await this.refresh()
    if(this.record.position&&!this.record.position.sold){
     const p=this.record.position
     const balance=tokens.filter(a=>a.mint===p.r.mint).reduce((n,t)=>n+t.amount,0n)
     check(balance===BigInt(p.amount),'Position size changed. Return tokens to your main wallet for review.')
    }
    await this.activate(rev)
  })
 }
 async receipt(r,p,rpc){
  const to=this.sdk.tokenAddress(this.owner,r.quoteMint,p.ctx.quoteProgram)
  const list=await this.chain.signatures(to,null,20)
  for(const item of list){
   if(item.err||item.slot<=p.boughtAt||this.checked.has(item.signature))continue
   const tx=await this.chain.transaction(item.signature)
   if(!tx)continue
   this.checked.add(item.signature)
   const e=this.sdk.eventFor({owner:this.owner,ctx:p.ctx,r:p.r},tx,item.signature)
   if(e?.kind==='receipt'&&e.slot>p.boughtAt&&e.destination===to&&e.credit>0n)
    return {credit:e.credit.toString(),slot:e.slot,destination:to,signature:e.sig,
      fx:Math.abs(this.now()/1000-r.at)<8&&Math.abs(this.now()/1000-e.at)<30?r.fx:null}
  }
 }
 async deposit(r,market){
  // Failed instructions can fill the first page on a busy vault. Fetch just
  // headers here and keep the transaction reads bounded by the event window.
  const list=await this.chain.signatures(r.vault,null,128)
  let reads=0
  for(const item of list){
   if(item.err||item.slot<=r.prior||item.slot>r.slot||item.signature===this.record.deposit)continue
   if(Number.isFinite(item.blockTime)&&this.now()/1000-item.blockTime>7)continue
   if(++reads>5)break
   const tx=await this.chain.transaction(item.signature)
   const e=this.sdk.eventFor(market,tx,item.signature)
   if(e?.kind==='deposit'&&e.slot>r.prior&&e.slot<=r.slot&&e.post===market.ctx.vaultUnits&&
      e.at>=Math.floor(this.started/1000)&&this.now()/1000-e.at<=7)return e
  }
 }
 async enter(r,rev){
  const d=this.record
  check(!d.position&&!d.pending&&this.active,'Waiting for the current trade to finish.')
  this.show('checking','Checking the funded amount, entry, exit and reward costs for '+r.symbol+'.')
  const rpc=this.chain.market(this.owner,r)
  const market=await this.sdk.verifiedMarket(r,this.owner,rpc)
  const [event,delivery,amount]=await Promise.all([
   this.deposit(r,market),this.sdk.deliveryCost(r,market.ctx,this.policy.owner,rpc,this.policy.allowIssuer),this.balance()])
  this.checkRev(rev)
  check(event,'No fresh, verified Stonk.fun deposit matched the vault change.')
  if(amount<initial(r.solUsd)){this.stop(limitText);return}
  const plan=await this.sdk.prepare({r,owner:this.owner,mode:'pair',rpc,deposit:event,route:r.route,extra:r.extra})
  check(plan.holds.total===0n&&plan.lamports<=BigInt(this.policy.lamports)&&plan.amount>0n,'Only a new $25 position may be opened.')
  const [nowVault,holdings,height,holders]=await Promise.all([this.sdk.vaultRead(plan,rpc,event.slot),
   this.sdk.balances(r,this.owner,rpc,event.slot),this.chain.height(),this.sdk.recheckHolders(plan,rpc,event.slot)])
  check(holdings.total===0n&&nowVault.raw===event.post&&height+12<plan.lastValidBlockHeight,'Balance or vault changed before the buy.')
  const row=this.rows.get(r.mint)
  check(same(row,r)&&eligible(row,this.policy,this.now()/1000),'Eligibility, price or estimated profit changed.')
  check(holders.cap<=this.policy.cap&&(this.policy.holders==null||holders.wallets<=this.policy.holders),'The latest market cap or holder count is above your limit.')
  const checked={...row.rank,...holders}
  const test=this.sdk.entryTest(plan,event,row,checked,this.policy,this.now()/1000)
  check(test.ok,test.reason)
  const deliveryUsd=delivery/SCALE*row.solUsd,net=test.net-deliveryUsd
  check(covers(net,test.costs+deliveryUsd,this.policy),'The reward no longer covers your chosen cost buffer.')
  this.checkRev(rev)
  const position={r:compact(row),amount:String(plan.amount),net,
    ctx:{quoteProgram:plan.ctx.quoteProgram,vaultOwner:plan.ctx.vaultOwner},
    deposit:event.sig,entryLamports:Number(plan.lamports)}
  // Journal the deadline with the pending buy. An uncertain confirmation, a
  // restart or a stop cannot silently buy the position more time.
  if(this.policy.maxWaitSec)position.deadline=this.now()+this.policy.maxWaitSec*1000
  d.deposit=event.sig
  const last=await this.send('buy',this.v.sign(plan.buy),plan.lastValidBlockHeight,rev,{position})
  await this.balance(last.slot)
  this.checkRev(rev)
  this.checked.clear();this.nextCheck=0;this.nextInventory=0
  this.show('holding','Bought '+r.symbol+'. Waiting for a verified reward in the trading account.')
 }


 async handlePosition(rev){
  const p=this.record.position
  const r=this.rows.get(p.r.mint)
  const rpc=this.chain.market(this.owner,p.r)
  if(!p.receipt){
   if(this.now()>=this.nextInventory){
    const held=await this.sdk.balances(p.r,this.owner,rpc,p.boughtAt)
    this.checkRev(rev)
    if(held.total!==BigInt(p.amount)){
      this.stop('Coin balance changed. This could be a same-coin reward or another transfer. Return the tokens for review.')
      return
    }
    this.nextInventory=this.now()+12000
   }
   let receipt
   try{receipt=await this.receipt(r||p.r,p,rpc)}
   catch(e){
    // The timer authorizes a sale independently of the payout service. A
    // missing read never counts as a payment or authorizes reward forwarding.
    if(!expired(p,this.now()))throw e
   }
   this.checkRev(rev)
   if(!receipt&&!expired(p,this.now())){
    this.show('holding','Waiting for '+p.r.symbol+' to pay this budget. Until then the coin stays open and no other buy can start.')
    return
   }
   if(receipt){p.receipt=receipt;this.persist()}
  }
  if(!p.sold){
   const timedOut=expired(p,this.now())
   check(p.receipt||timedOut,'A verified payment or an approved time limit is required.')
   const fresh=coin=>same(coin,p.r)&&Math.abs(this.now()/1000-coin.at)<8&&coin.fx>0&&coin.solUsd>0
   check(fresh(r),'A current price and the original vault are required to sell.')
   this.show(timedOut?'exiting':'selling',(timedOut?'Time limit reached. ':'Reward verified. ')+'Checking a fresh SOL exit for just this position.')
   const plan=await this.sdk.prepare({r,owner:this.owner,mode:'sell',rpc})
   check(plan.holds.total===BigInt(p.amount)&&plan.sale.amount===BigInt(p.amount)&&plan.sale.minimum>0n&&
     plan.ctx.quoteProgram===p.ctx.quoteProgram&&plan.ctx.vaultOwner===p.ctx.vaultOwner,
     'Position or vault changed. Sale paused to protect other balances.')
   const [holdings,height]=await Promise.all([this.sdk.balances(r,this.owner,rpc,Math.max(p.receipt?.slot||p.boughtAt,r.slot)),this.chain.height()])
   check(this.sdk.matchesBalance(plan,holdings,'sell')&&height+12<plan.lastValidBlockHeight,'Tokens or quote changed before the sale.')
   check(fresh(this.rows.get(r.mint)),'A current price and the original vault are required to sell.')
   this.checkRev(rev)
   const last=await this.send('sell',this.v.sign(plan.sell),plan.lastValidBlockHeight,rev,{timedOut})
   this.exitRetries=0
   if(timedOut){
    if(this.rev===rev)this.stop('Timed sale confirmed. Auto paused after a missed reward. Check the sale before restarting. Any late reward stays in this account until you return funds.')
    await this.balance(last.slot)
    return
   }
   await this.balance(last.slot)
   this.checkRev(rev)
  }
  this.show('delivering','Returning the reward to your main wallet in its original token.')
  const [list,h]=await Promise.all([this.chain.tokens(this.owner,p.receipt.slot),this.chain.recent()])
  const source=list.find(x=>x.address===p.receipt.destination&&x.mint===p.r.quoteMint&&x.program===p.ctx.quoteProgram)
  check(source&&source.amount>=BigInt(p.receipt.credit),'Could not verify the reward balance. Review the trading account.')
  const tx=await this.sdk.returnToken(this.owner,this.policy.owner,source,BigInt(p.receipt.credit),h.blockhash,rpc,{minSlot:p.receipt.slot,emptyMint:p.r.mint})
  await this.chain.simulateTransfer(tx)
  this.checkRev(rev)
  const last=await this.send('reward',this.v.sign(tx),h.lastValidBlockHeight,rev)
  await this.balance(last.slot)
  this.checkRev(rev)
  this.checked.clear();this.seen.clear()
  if(!this.solUsd||this.amount<initial(this.solUsd)){this.stop('Reward sent. '+limitText);return}
  this.show('watching','Reward sent. Reusing only the remaining trading budget for a fresh opportunity.')
 }
 observed(address,slot,account){
  if(!this.active||this.busy||this.now()-this.lastTick>5000)return
  const p=this.record.position
  const rows=[...this.rows.values()]
  if(p){
   if(account.owner!==this.owner||slot<=p.boughtAt||p.receipt)return
   const base=account.mint===p.r.mint&&address===this.sdk.tokenAddress(this.owner,p.r.mint,TOKEN)
   const reward=account.mint===p.r.quoteMint&&address===this.sdk.tokenAddress(this.owner,p.r.quoteMint,p.ctx.quoteProgram)
   if(!base&&!reward)return
   if(base)this.nextInventory=0
   this.nextCheck=0
  }else{
   const i=rows.findIndex(r=>r.vault===address)
   const r=rows[i]
   if(!r||r.slot>=slot||account.mint!==r.quoteMint||account.tokenAmount.decimals!==r.decimals||
      !r.rank?.confirmed||Math.abs(this.now()/1000-r.at)>6)return
   const units=Number(account.tokenAmount.amount)/10**r.decimals, funded=units*r.fx
   if(!(units>=0&&Number.isFinite(funded)))return
   rows[i]={...r,slot,units,funded,pot:funded,rank:{...r.rank,fundedNet:funded*r.rank.gain-r.rank.costs}}
  }
  return this.tick(rows,this.solUsd,true)
 }
 tick(rows,price,notification=false){
  // A slower polling response cannot overwrite a newer confirmed notification.
  rows=rows.map(r=>{
   const old=this.rows.get(r.mint)
   return same(old,r)&&old.slot>r.slot&&Math.abs(this.now()/1000-old.at)<=6?old:r
  })
  this.rows=new Map(rows.map(r=>[r.mint,r]))
  if(!notification){this.solUsd=price;this.lastTick=this.now()}
  if(!this.active||this.busy)return
  const held=this.record.position
  if(!held){
    const now=this.now()/1000
    const current=rows.filter(r=>r.fx>0&&r.solUsd>0&&Math.abs(r.at-now)<=6)
    const filtered=current.filter(r=>r.pot>=4&&r.funded<5&&r.rank?.cap>0&&r.rank.cap<=this.policy.cap&&
     r.rank.wallets>0&&(this.policy.holders==null||r.rank.wallets<=this.policy.holders))
    const quoted=filtered.filter(r=>r.rank.confirmed&&r.rank.quoted&&Math.abs(r.rank.quoteAt-now)<=20&&Math.abs(r.rank.scanAt-now)<=24)
    const fast=quoted.sort((a,b)=>(b.rank.net||0)-(a.rank.net||0)).slice(0,6)
    this.feed?.update(price>0?fast.map(r=>r.vault):[])
    this.watch={markets:current.length,near:filtered.length,quoted:quoted.length,streaming:this.feed?.live.size||0,at:this.now()}
    if(!(price>0)||!current.length){
     this.seen.clear()
     if(this.phase!=='delayed')this.show('delayed','Waiting for fresh SOL and vault prices. Buys are on hold.')
     return
    }
    if(this.phase==='delayed')this.show('watching','Prices restored. Waiting for the next fresh deposit.')
  }
  if(held&&this.feed)this.feed.update(held.receipt?[]:[this.sdk.tokenAddress(this.owner,held.r.quoteMint,held.ctx.quoteProgram),
    this.sdk.tokenAddress(this.owner,held.r.mint,TOKEN)])
  if(held&&this.now()<this.nextCheck)return
  const next=held?null:crossings(rows,this.seen,this.policy,this.now()/1000)[0]
  if(!held&&!next)return
  this.nextCheck=this.now()+2500
  if(held?.deadline&&!held.receipt&&held.deadline>this.now())this.nextCheck=Math.min(this.nextCheck,held.deadline)
  return this.exclusive(async rev=>{
   try{
    if(held)await this.handlePosition(rev)
    else await this.enter(next,rev)
   }catch(e){
    if(this.rev!==rev)return
    const reason=publicError(e)
    const position=this.record.position,unpaidExit=expired(position,this.now())
    if(!this.record.pending&&(position?.receipt||unpaidExit)&&!this.record.last?.failed&&
          /cooldown|rate limiting|limit reached|A current price|Solana could not verify|current SOL route was unavailable|Jupiter could not build this route|simulation failed|timed out|fetch failed|quote unavailable/i.test(reason)&&this.exitRetries<2){
     // Only retry reads and unsigned preparations. Never retry an ambiguous
     // submission. Two retries keep unavailable routes from looping forever.
     this.exitRetries++
     this.nextCheck=this.now()+15000
     this.show('delayed',(unpaidExit?'Timed sale pending. ':'Reward verified. ')+'Retrying checks in 15 seconds ('+this.exitRetries+'/2). '+reason)
    }else if(this.record.pending||this.record.last?.failed||position?.receipt||unpaidExit){
     this.stop((unpaidExit?'Timed sale unconfirmed. Check this coin before resuming. ':'')+reason)
    }else if(this.record.position){
     this.nextCheck=Math.min(this.now()+5000,position.deadline||Infinity)
     this.show('holding','Waiting for the reward. '+reason)
    }else this.show('watching','Skipped '+next.symbol+'. '+reason)
   }
  })
 }
 async sweep(solOnly=false){
  return this.exclusive(async rev=>{
   check(!this.active,'Stop trading before returning the budget.')
   this.draft=null
   const main=this.policy.owner
   this.show('returning','Checking SOL and tokens in the separate trading account.')
   const list=await this.refresh(solOnly)
   this.checkRev(rev)
   this.record.recovery=true;this.persist()
   // Close zero balances first to free rent for any destination token accounts.
   list.sort((a,b)=>Number(a.amount>0n)-Number(b.amount>0n))
   for(const item of list){
     const h=await this.chain.recent()
     const rpc=this.chain.market(this.owner,{mint:item.mint})
     const tx=await this.sdk.returnToken(this.owner,main,item,item.amount,h.blockhash,rpc,{sweep:true})
     await this.chain.simulateTransfer(tx)
     this.checkRev(rev)
     await this.send('return token',this.v.sign(tx),h.lastValidBlockHeight,rev)
     this.checkRev(rev)
   }
   const after=await this.refresh(solOnly)
   check(!after.length,'New tokens arrived during the return. Check the budget again.')
   if(this.amount){
    const h=await this.chain.recent()
    const tx=value=>this.sdk.transferSol(this.owner,main,value,h.blockhash)
    const fee=await this.chain.fee(tx(1))
    check(this.amount>fee,'The remaining SOL is too small to cover a network fee. The account stays available for recovery.')
    const final=tx(this.amount-fee)
    await this.chain.simulateTransfer(final)
    this.checkRev(rev)
    await this.send('return SOL',this.v.sign(final),h.lastValidBlockHeight,rev)
    this.checkRev(rev)
   }
   const left=await this.refresh(solOnly)
   if(solOnly){
    this.show('off','SOL return checked. Tokens were left in the trading account. Keep your backup.')
    return
   }
   check(!this.amount&&!left.length,'Some funds remain. Check the budget again.')
   delete this.record.position;this.persist()
   this.show('empty','The trading account is empty. Keep your backup in case a late payment arrives.')
  })
 }
}
module.exports={Trader,crossings,eligible,initial,publicError,limitText}
