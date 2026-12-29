'use strict'
// A virtual ledger. No wallets, browser events, signing, RPC or order transport.
// The UI supplies read-only observations. The examples have their own clock.
const StonkSimulation=(()=>{
 const rules=typeof module!=='undefined'?require('./strategy.js'):StonkStrategy
 const impact=typeof module!=='undefined'?require('./impact.js'):StonkImpact
 const defaults=Object.freeze({cap:5000,holders:null,minCover:2,maxWaitSec:120})
 const dollars=n=>'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
 const round=n=>Math.round(n*1e8)/1e8
 const signed=n=>(n<0?'−':n>0?'+':'')+dollars(Math.abs(n))
 const reasons={
   vault:'This vault is unverified.',stale:'The prices are too old.',waiting:'The vault is still below $5.',
   cap:'Market cap exceeds your limit.',holders:'Eligible holders are outside your limit.',
   quote:'No fresh two-way SOL quote.',scan:'Holder or price checks are incomplete.',
   minimum:'Under $20 after fees.',costs:'The projected reward does not cover your cost buffer.',
   price:'No current SOL price.',gap:'Gap in vault reads. No late entry.',late:'Deposit passed between checks. No late entry.',
   other:'Another coin ranked higher.',busy:'A test position was already open.',cooldown:'Previous trade just closed.',
   funds:'Test SOL is too low.',proof:'Deposit verification failed.',paused:'Paused during verification.'
 }
 const freshQuote=(q,now)=>!!(q?.confirmed&&q.quoted&&Math.abs(now-q.quoteAt)<=20&&Math.abs(now-q.scanAt)<=24)
 function explain(r,why,p){
   const q=r.rank
   if(why==='cap'&&q?.cap>p.cap)return dollars(q.cap)+' cap exceeds '+dollars(p.cap)+'.'
   if(why==='holders')return q?.wallets===0?'No eligible holders.':q?.wallets+' eligible holders. Limit '+p.holders+'.'
   if(why==='quote'&&q?.quoteState==='unavailable')return 'No verified buy and sell route.'
   if(why==='costs'&&Number.isFinite(q?.fundedNet)&&q.costs>0)
     return dollars(q.fundedNet+q.costs)+' reward vs '+dollars(p.minCover*q.costs)+' needed.'
   return reasons[why]
 }
 const names=Object.freeze({paid:'Reward arrives',miss:'Snapshot missed',late:'No payout',drop:'Price drops',blocked:'No sell route',skip:'Costs too high'})
 const minutes=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0')
 const ledger=(sol=1,solUsd=50)=>({sol,solUsd,qty:0,reward:0,forwarded:0,profit:null,paid:0,proceeds:null})
 function buy(w,qty,sol=25/w.solUsd){
   w.sol=round(w.sol-sol)
   w.qty=qty
 }
 function reward(w,amount){w.paid=amount;w.reward=amount}
 function sell(w,trade){
   w.sol=round(w.sol+trade.proceeds/w.solUsd)
   w.qty=0;w.proceeds=trade.proceeds;w.profit=trade.net
 }
 function deliver(w){w.forwarded+=w.reward;w.reward=0}
 function event(at,target,stage,title,description,label='',value='',tone='',time=at){
   return {at,target,stage,title,description,label,value,tone,time}
 }
 // Playback seconds and market seconds differ only during the labelled jumps.
 function script(name,movePct){
   if(!Object.hasOwn(names,name))throw Error('Unknown example')
   const miss=name==='miss',late=name==='late',skip=name==='skip'
   const timed=miss||late,blocked=name==='blocked'
   const model=impact.demo(name,movePct)
   const {trade,entry,final}=model
   const proceeds=dollars(trade.proceeds),net=signed(trade.net)
   const result=trade.net<0?'bad':trade.net>0?'good':''
   const impactNote='The sale moved the cap from '+dollars(final.before)+' to '+dollars(final.after)+'.'
   const movement=model.movePct===0?'No other trades moved the price.':'Other trades moved the price '+(model.movePct>0?'up ':'down ')+Math.abs(model.movePct)+'%.'
   const steps=[
     event(0,'coin',0,'Scanning for a fresh deposit',skip?'KITE has 24 eligible holders. A larger pool of holdings dilutes your share.':'KITE has two eligible holders. The bot checks how much they hold before estimating your share.','KITE spotted',skip?'24 holders':'2 holders'),
     event(2,'funded',0,'The pot is getting close','Only funds already in the reward vault count. Pending fees cannot trigger a buy.','Pot rising','$4.58'),
     event(4,'chart',0,'Waiting below $5','A price change alone won’t count. The bot needs to see a new deposit cross the line.','Almost funded','$4.87'),
     event(6,'estimate',0,'A deposit crossed $5',skip?'The projected reward is only $0.12 against $0.90 in costs. The trade fails the profit check.':'A $1.87 reward would cover $0.90 in costs twice. The snapshot time is still unknown.','Deposit confirmed','$6.40','good')
   ]
   if(skip){
     steps.push(event(8,'estimate',0,'Skipped this trade','The $25 stayed in test SOL. A funded pot alone is a poor reason to buy.','Buy skipped','−$0.78 est.','gold'))
     return {steps,model,length:10}
   }
   steps.push(
     event(7.3,'buy',1,'Checking both directions','The test buy clears the $20 minimum. The bot also checks that it could sell the resulting tokens.'),
     event(8,'buy',1,'Bought $25 of KITE','The buy raised the cap from $1,600 to '+dollars(entry.after)+'. Selling the full position would push it back down.','Bought 15.2M KITE','−$25.00'),
     event(10,'reward',2,'Waiting for our reward','The bot checks the trading account for a matching payment. The two-minute exit timer is running.','Watching for a receipt','2 min limit')
   )
   if(timed){
     steps.push(
       event(12,miss?'chart':'funded',2,miss?'The payout missed us':'The pot is still full',miss?'Other holders were paid. The bot sees no receipt in its account and keeps watching.':'There’s no payment yet. The bot won’t open another position while this one is waiting.',miss?'Other holders paid':'No distribution','$0 received','gold'),
       event(15,'reward',2,'Jumping ahead one minute','Still no reward. This example speeds through the wait so you can see the exit rule.','Waiting for reward','1 min left','',68),
       event(18,'sell',3,'Two minutes passed',movement+' The exit timer ran out. The bot checks a quote for all its KITE.','Timed sale requested','No reward','gold',128),
       event(20,'sell',3,'Sold without a reward',impactNote+' The sale returned '+proceeds+'.','Sold all KITE','+'+proceeds,'',130),
       event(22,'estimate',4,trade.net<0?'Trade closed at a loss':'Timed sale complete','The timed exit returned '+proceeds+' with no reward. The bot stays paused for review.','Net after costs',net,result,132)
     )
     return {steps,model,length:24}
   }
   steps.push(
     event(12,'reward',2,'Reward received','In this example, the payout came four seconds after the buy. Your share reached the test account.','Reward credited','+$1.87','good'),
     event(14,'sell',3,blocked?'Checking the sell route':'Checking the sell price',blocked?'The coin has little liquidity. The bot needs a valid route before selling.':movement+' Selling all 15.2M tokens now would return '+proceeds+' after costs.')
   )
   if(blocked){
     steps.push(
       event(16,'sell',3,'No safe exit quote','The bot couldn’t get a sell route. It will retry the quote twice, 15 seconds apart.','Sale blocked','No quote','gold'),
       event(18,'sell',3,'Retrying after 15 seconds','The first retry failed. No sell transaction was sent.','First retry','No quote','gold',31),
       event(20,'sell',3,'KITE is still unsold','The second retry failed. Auto pauses. The reward and KITE remain in the test account. There is no closed profit.','Second retry','Still open','bad',46)
     )
     return {steps,model,length:22}
   }
   steps.push(
     event(16,'sell',3,'Sold the full position',impactNote+' The sale returned '+proceeds+' after costs.','Sold all KITE','+'+proceeds),
     event(18,'reward',4,'Reward sent to the test wallet','The reward is kept in its original token. Only the remaining trading SOL can be reused.','Reward sent','$1.87 value','iris'),
     event(20,'estimate',4,trade.net<0?'The reward didn’t cover the loss':trade.net>0?'Trade closed in profit':'Trade broke even',proceeds+' from the sale plus $1.87 in rewards, less the $25 buy. Net after costs came to '+net+'.','Net after costs',net,result)
   )
   return {steps,model,length:22}
 }
 function example(name,elapsed,movePct){
   const {steps,length,model}=script(name,movePct)
   const at=Math.min(Math.max(elapsed,0),length)
   const seen=steps.filter(e=>e.at<=at)
   const step=seen.at(-1)
   const skip=name==='skip',timed=name==='miss'||name==='late',blocked=name==='blocked'
   const bought=!skip&&at>=8,received=bought&&!timed&&at>=12
   const sold=bought&&!blocked&&at>=(timed?20:16)
   const paid=at>=12&&name!=='late'
   const wallet=ledger()
   if(bought)buy(wallet,model.qty)
   if(received)reward(wallet,model.reward)
   if(sold)sell(wallet,model.trade)
   if(received&&sold&&at>=18)deliver(wallet)
   const timeline=[[-14,.54],[-12,1.67],[-10,1.86],[-8,2.95],[-6,3.15],[-4,3.86],[-2,4.10],[0,4.34],[2,4.58],[4,4.87],[6,6.40]]
   if(paid)timeline.push([12,.00])
   const points=timeline.filter(p=>p[0]<=at)
   const funded=points.at(-1)[1]
   points.push([at,funded])
   const estimated=at<6?Math.round(funded*model.share*100)/100:model.reward
   const time=Math.floor(step.time+at-step.at)
   const remaining=bought&&!received&&!sold?Math.max(0,128-time):null
   const moved=at>=(timed?18:14)
   const entry=model.entry,final=moved?model.final:model.flat
   const cap=sold?final.after:bought?final.before:entry.before
   const trades=sold?[model.trade]:[]
   const mark=bought&&!sold&&!(blocked&&at>=14)?round(Math.round(final.value*100)/100-model.extras+wallet.paid-25):null
   return {wallet,at,length,step,steps,time,remaining,points,funded,sold,bought,received,paid,
     name,model,entry,final:blocked||skip?null:final,mark,trades,...impact.totals(trades),
     done:at>=length,log:seen.filter(e=>e.label).reverse(),live:false,coin:{symbol:'KITE',quoteSymbol:'LUMA',cap},
     holders:skip?24:2,estimated,costs:model.costs,estimate:round(estimated-model.costs)}
 }

 function displayRow(rows,policy,now){
   // Prefer near, low cap coins. An existing funded pot is context only.
   const weight=r=>((r.rank?.cap||r.cap||Infinity)<=policy.cap?20:0)+
    (r.funded<5?10:0)+(r.funded>=4?5:0)+(rules.eligible(r,policy,now)?2:0)-Math.abs(r.funded-5)/5
   return rows.filter(r=>r.funded>=0&&Number.isFinite(r.funded)&&Math.abs(now-r.at)<=6)
     .sort((a,b)=>weight(b)-weight(a))[0]
 }
 function opportunities(rows,policy,now){
   return rows.filter(r=>r.funded>=0&&Number.isFinite(r.funded)&&Math.abs(now-r.at)<=6)
    .sort((a,b)=>Math.abs(5-a.funded)-Math.abs(5-b.funded)).slice(0,6)
    .map(r=>{
      const q=r.rank
      const exceeds=(q?.cap||r.cap)>policy.cap
      const tooMany=policy.holders&&q?.wallets>policy.holders
      const fresh=freshQuote(q,now)
      const valid=fresh&&Number.isFinite(q.fundedNet)
      const status=exceeds?'Over cap':tooMany?'Too many holders':
        !valid?'Need fresh quote':q.wallets===0?'No eligible holders':!q.eligible?'Below $20':
        r.funded>=5?'Already funded':!rules.covers(q.fundedNet,q.costs,policy)?'Needs more reward':'Watching deposit'
      return {row:r,status,net:valid?q.fundedNet:null}
    })
 }

 // Live positions are hypotheses. Public payouts prove nothing about the
 // eligibility of a virtual address. Retain the missed-payment comparison.
 class PaperSession{
   constructor(policy=defaults,assume=true){
     this.policy={...defaults,...policy};this.assume=assume
     this.wallet=ledger(1,0);this.seen=new Map();this.log=[];this.completed=[]
     this.watchCount=0;this.crossed=0;this.skipped=0
     this.started=0;this.buys=0;this.gaps=0;this.nearCount=0;this.quotedCount=0
     this.skips={};this.lastDeposit=null
     this.step=event(0,'coin',0,'Reading public vaults','Waiting for fresh SOL and reward prices.')
     this.points=[];this.at=0;this.retries=0;this.paused=false
   }
   note(...args){
     this.step=event(this.at,...args)
     if(this.step.label){this.log.unshift(this.step);this.log.length=Math.min(100,this.log.length)}
   }
   select(r){
     if(r?.mint!==this.coin?.mint)this.points=[]
     this.coin=r
     if(r&&Number.isFinite(r.funded)&&r.at!==this.points.at(-1)?.[0]){
       this.points.push([r.at,r.funded]);if(this.points.length>120)this.points.shift()
     }
   }
   clearBaseline(){this.seen.clear()}
   skip(r,code,why=explain(r,code,this.policy),stamp=this.at){
     this.skipped++;this.skips[code]=(this.skips[code]||0)+1
     const item=event(stamp,'estimate',0,'Skipped '+r.symbol,why,r.symbol+' · Skipped',why,'gold')
     Object.assign(item,{mint:r.mint,symbol:r.symbol,funded:r.funded,code})
     this.log.unshift(item);this.log.length=Math.min(100,this.log.length)
     return item
   }
   // Scanner observations cover short-lived moves between reads. Count them
   // for diagnostics only. The regular strategy and proof still gate every buy.
   missed(deposits,matched,reason){
     const last=this.lastDeposit
     this.lastDeposit=deposits.at(-1)?.id??last??0
     if(last==null)return
     for(const d of deposits){
       if(d.id<=last||matched.some(r=>r.vault===d.vault&&r.slot>=d.slot&&r.units===d.units))continue
       this.crossed++
       this.skip(d,reason||(d.gap>7||d.gap<0?'gap':'late'),undefined,d.at)
     }
   }
   inspect(mint){
     const choice=this.near?.find(item=>item.row.mint===mint)
     if(!choice||this.position||this.paused||this.at<this.cooldown)return
     this.select(choice.row)
     this.note('coin',0,'Inspecting '+choice.row.symbol,choice.status+'. The test bot is still watching every vault.')
     this.highlight=this.at+10
   }
   observe(data){
     const {rows,at,solUsd}=data
     if(!Number.isFinite(at)||this.at>at)return
     if(!this.started)this.started=at
     if(this.at&&at-this.at>7){this.gaps++;this.clearBaseline()}
     this.at=at
     this.havePrice=solUsd>0
     if(solUsd>0)this.wallet.solUsd=solUsd
     const current=rows.filter(r=>Math.abs(at-r.at)<=6&&Number.isFinite(r.units))
     this.watchCount=current.length
     this.lastRead=current.length?Math.max(...current.map(r=>r.at)):null
     const near=current.filter(r=>r.funded>=4&&r.funded<5)
     this.nearCount=near.length
     this.quotedCount=near.filter(r=>this.havePrice&&freshQuote(r.rank,at)).length
     this.near=opportunities(rows,this.policy,at)
     if(this.paused)return
     if(this.position||at<this.cooldown)
       this.missed(data.deposits||[],[],this.position&&!this.position.sold?'busy':'cooldown')
     if(this.position){
       const p=this.position,r=rows.find(r=>r.mint===p.row.mint&&r.vault===p.row.vault)
       if(r)this.select(r)
       if(p.sold){
         if(at<p.deliverAt)return
         const amount=this.wallet.reward
         deliver(this.wallet)
         this.note('reward',4,'Modeled reward forwarded','Only remaining test SOL can be reused. Scanning will resume in a few seconds.',p.row.symbol+' · Test reward sent',dollars(amount),'iris')
         this.cooldown=at+5;this.justClosed=p;this.position=null;this.clearBaseline()
         return
       }
       if(p.exit){
         if(at>=p.retryAt){
           this.note('sell',3,'Checking the exit price','Requesting a new SOL quote for all tokens in this test position.')
           return {action:'exit',ref:p.row.ref}
         }
         return
       }
       const elapsed=at-p.at
       if(elapsed>=this.policy.maxWaitSec&&this.policy.maxWaitSec){
         p.exit='timer';p.retryAt=at
         this.note('sell',3,'No reward by the time limit','Requesting a sell quote for the virtual position.',p.row.symbol+' · Time limit reached','No reward','gold')
         return {action:'exit',ref:p.row.ref}
       }
       if(!p.paid&&r&&at>=p.next&&r.slot>p.slot&&(r.units<p.row.units||r.payoutAt>p.at)){
         p.next=at+5
         return {action:'payout',ref:p.row.ref}
       }
       return
     }
     if(at<this.cooldown)return
     const crossing=[],matched=[]
     const rowsPassed=rules.crossings(rows,this.seen,this.policy,at,(r,why)=>{
       matched.push(r);this.crossed++
       if(!this.havePrice)why='price'
       if(why)crossing.push([r,this.skip(r,why)])
     })
     this.missed(data.deposits||[],matched,this.havePrice?null:'price')
     if(!(solUsd>0)){
       this.clearBaseline()
       this.select(displayRow(rows,this.policy,at))
       this.note('funded',0,'Waiting for a SOL price','Vault checks continue. Test buys need a current SOL price and a new deposit.')
       return
     }
     for(const other of rowsPassed.slice(1))this.skip(other,'other')
     const candidate=rowsPassed[0]
     if(candidate){
       this.select(candidate)
       if(!(this.wallet.sol*solUsd>=25+.02*solUsd)){
         this.skip(candidate,'funds')
         this.paused=true
         this.note('buy',0,'Test SOL is too low','Reset the virtual balance to try again. A $25 trade needs an additional 0.02 SOL reserve.','No test funds','Paused','gold')
         return
       }
       if(!candidate.ref){this.reject('No current quote for this deposit.');return}
       this.note('chart',0,'Checking a new deposit','Reading its Solana instruction before modeling a buy.',candidate.symbol+' · Crossed $5',dollars(candidate.funded))
       return {action:'entry',ref:candidate.ref,row:candidate}
     }
     if(crossing.length){
       const [r,step]=crossing.at(-1)
       this.select(r);this.step=step;this.highlight=at+7
       return
     }
     if(at<this.highlight){
       const latest=rows.find(r=>r.mint===this.coin?.mint&&Math.abs(at-r.at)<=6)
       if(latest){this.select(latest);return}
     }
     const coin=displayRow(rows,this.policy,at)
     this.select(coin)
     if(!coin){this.note('funded',0,'Waiting for vault data','No current balances to check. Virtual buys are on hold.');return}
     const gap=5-coin.funded
     const progress=gap>0?coin.symbol+' needs '+(gap<.01?'less than $0.01':dollars(gap))+' more to reach $5.':
       coin.symbol+' was already funded. Waiting for a new crossing.'
     this.note('funded',0,'Scanning '+this.watchCount+(this.watchCount===1?' vault':' vaults'),progress+
       (gap>0?' A new deposit starts the checks.':''))
   }
   reject(why){
     this.highlight=this.at+7
     this.step=this.skip(this.coin,'proof',why)
   }
   result(req,res,now){
     this.at=Math.max(this.at,now)
     const {action,ref}=req,w=this.wallet
     if(action==='entry'){
       const r=req.row
       if(this.position||this.paused||this.coin?.ref!==ref)return
       if(res.error||!res.sig||!(res.qty>0&&Number.isFinite(res.qty)&&res.slot>=r.slot&&res.depositSlot>r.prior&&res.depositSlot<=r.slot)
         ||!rules.eligible(r,this.policy,now))return this.reject('The deposit or price couldn’t be verified in time.')
       const solIn=res.solSpent??25/r.solUsd,spent=round(solIn*r.solUsd)
       if(!(solIn>0&&solIn<=w.sol&&Math.abs(spent-25)<=.51))return this.reject('The cost changed before the virtual buy.')
       const pool=Object.hasOwn(res,'depth')?res.depth:r.depth
       const entry=impact.purchase(pool,spent,res.qty)
       this.position={at:now,row:r,slot:res.slot,next:now+1,entry,spent,solIn,
         extras:res.extras??0,pool:pool?.pool,qty:res.qty}
       this.buys++
       this.clearBaseline()
       w.profit=null;w.paid=0;w.proceeds=null
       w.solUsd=r.solUsd;buy(w,res.qty,solIn)
       this.note('buy',1,'Virtual buy at the quoted price','Waiting for a public holder payout. There is no real receipt in a virtual account.',r.symbol+' · Test buy',signed(-spent))
       return
     }
     const p=this.position
     if(!p||p.row.ref!==ref||p.sold||this.paused)return
     if(action==='payout'){
       if(p.exit||p.paid||res.kind!=='paid'||!(res.slot>p.slot&&res.at>=p.at&&res.amount>0&&now-p.at<this.policy.maxWaitSec))return
       p.paid=true
       if(!this.assume){
         this.note('reward',2,'Payout seen, assuming a miss','The simulated wallet receives nothing. The time limit still applies.',p.row.symbol+' · Public payout','$0 assumed','gold')
         return
       }
       const fx=this.coin?.fx>0&&Math.abs(this.coin.at-now)<=6?this.coin.fx:p.row.fx
       const amount=Math.min(p.row.units,res.amount)*p.row.rank.gain*fx
       if(!(Number.isFinite(amount)&&amount>0))return
       reward(w,amount)
       p.exit='paid';p.retryAt=now+1
       this.note('reward',2,'Public payout confirmed','Estimated share of one payout transfer, assuming eligibility. Checking the sell route.',p.row.symbol+' · Assumed share',signed(amount),'iris')
       return
     }
     if(action!=='exit'||!p.exit)return
     if(res.error||!(res.sol>0&&res.solUsd>0&&res.extras>=0&&Number.isFinite(res.sol*res.solUsd-res.extras)&&Math.abs(now-res.at)<=9)){
       p.retryAt=now+15
       this.paused=++this.retries>=3
       this.note('sell',3,this.paused?'Position still open':'Sell quote unavailable',this.paused?
        'Three checks failed. Test trading paused with unsold tokens. No final profit can be calculated.':
        'The bot will retry in 15 seconds. Tokens remain in the virtual account.',p.row.symbol+' · No exit quote',this.paused?'Paused':'Retrying','gold')
       return
     }
     this.retries=0
     w.solUsd=res.solUsd
     // A paper buy never changed on-chain reserves. Quote the complete
     // position on the observed market. Never credit a fictitious price lift.
     const depth=Object.hasOwn(res,'depth')?res.depth:
       Math.abs(now-this.coin?.at)<=6?this.coin?.depth:null
     const final=depth&&(!p.pool||p.pool===depth.pool)?impact.sale(depth,w.qty):null
     const trade=impact.close({symbol:p.row.symbol,mint:p.row.mint,qty:w.qty,spent:p.spent,
       solIn:p.solIn,solOut:res.sol,buyAt:p.at,soldAt:now,gross:res.sol*res.solUsd,extras:res.extras,
       paid:w.paid,exit:p.exit,entry:p.entry,final})
     if(!trade)return
     sell(w,trade)
     p.final=final
     p.sold=true;p.deliverAt=now+2
     this.completed.push(trade)
     const timed=p.exit==='timer'
     if(timed)this.paused=true
     this.note('sell',timed?4:3,timed?'Timed sale modeled':'Virtual position sold',timed?
       'Test trading paused for review. The modeled exit used a fresh SOL quote without a reward.':
       'The virtual sale uses the full token quantity. The simulated reward stays separate.',p.row.symbol+' · Net after sale',signed(w.profit),w.profit>=0?'good':'bad')
   }
   screen(){
     const r=this.coin,p=this.position||(this.at<this.cooldown?this.justClosed:null),q=(p?.row||r)?.rank
     const ready=p||this.havePrice&&freshQuote(q,this.at)
     const depth=r&&Math.abs(this.at-r.at)<=6?r.depth:null
     // A pool-only estimate gives context during a quote refresh. It can
     // never replace the confirmed round trip that the entry filter requires.
     const modeled=!!(!ready&&depth&&q?.modeled&&q.wallets>0&&Number.isFinite(q.fundedNet)&&
       Number.isFinite(q.costs)&&Math.abs(this.at-q.scanAt)<=24)
     const estimated=(ready||modeled)&&Number.isFinite(q?.fundedNet)?q.fundedNet+q.costs:null
     const entry=p?p.entry:impact.purchase(depth,25,ready?r?.buyQty:null)
     const final=p?.sold?p.final:p&&(!p.pool||p.pool===depth?.pool)?impact.sale(depth,p.qty):null
     const mark=p&&!p.sold&&final&&!this.retries?round(final.value-p.extras+this.wallet.paid-p.spent):null
     let step=this.step
     if(p&&!p.exit&&!p.paid&&this.at-p.at>2)step=event(p.at,'reward',2,'Watching for a holder payout','The bot checks for a verified distribution. An actual wallet might miss the snapshot.')
     return {live:true,wallet:this.wallet,coin:r,step,log:this.log,time:this.at,points:this.points,funded:r?.funded,
       holders:q?.wallets,estimated,modeled,costs:ready||modeled?q?.costs:null,estimate:ready||modeled?q?.fundedNet:null,remaining:p&&!p.sold&&!this.wallet.reward?
       Math.max(0,Math.ceil(p.at+this.policy.maxWaitSec-this.at)):null,bought:!!p,sold:!!p?.sold,paid:!!p?.paid,received:!!p&&!!this.wallet.paid,
       entry,final,mark,spent:p?.spent,trades:this.completed,...impact.totals(this.completed),crossed:this.crossed,skipped:this.skipped,
       paused:this.paused}
   }
 }
 return Object.freeze({example,script,defaults,names,minutes,PaperSession})
})()
if(typeof module!=='undefined')module.exports=StonkSimulation
