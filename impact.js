'use strict'
// Isolated virtual pool math. All quantities are human units and the effective
// quote reserve is marked in USD. A quote and a cap projection are different:
// use a live route's full-size output as-is. Never subtract price impact twice.
const StonkImpact=(()=>{
 const finite=Number.isFinite
 const positive=v=>finite(v)&&v>0
 const round=v=>Math.round(v*1e8)/1e8
 const cents=v=>Math.round(v*100)/100
 const cap=p=>valid(p)?p.supply*(p.usd/p.base):null
 function valid(p){
   return !!p&&['curve','cpmm'].includes(p.kind)&&[p.base,p.usd,p.supply].every(positive)&&
     finite(p.fee)&&p.fee>=0&&p.fee<.2&&positive(p.usd/p.base*p.supply)
 }
 function move(p,next,qty){
   const before=cap(p),after=cap(next)
   return positive(before)&&positive(after)?{before,after,change:after/before-1,qty,next}:null
 }
 // Override the calculated quantity with the acquired quantity when there
 // is a route. This makes both impact estimates refer to the same tokens.
 function purchase(p,spend,actual=null){
   if(!valid(p)||!positive(spend))return null
   const effective=spend*(1-p.fee)
   const qty=actual??p.base*effective/(p.usd+effective)
   if(!positive(qty)||qty>=p.base||qty>p.supply||(finite(p.remaining)&&qty>=p.remaining))return null
   const usdIn=p.usd*qty/(p.base-qty)
   if(!positive(usdIn)||(finite(p.raiseLeft)&&usdIn>=p.raiseLeft))return null
   const next={...p,base:p.base-qty,usd:p.usd+usdIn}
   if(finite(p.cash))next.cash=p.cash+usdIn
   if(finite(p.remaining))next.remaining=p.remaining-qty
   if(finite(p.raiseLeft))next.raiseLeft=p.raiseLeft-usdIn
   return move(p,next,qty)
 }
 // LaunchLab sell fees are in the quote asset. For a CPMM use an
 // effective input fee, ignoring fee retention and integer rounding.
 function sale(p,qty){
   if(!valid(p)||!positive(qty)||qty>p.supply)return null
   const input=qty*(p.kind==='cpmm'?1-p.fee:1)
   const gross=p.usd*input/(p.base+input)
   if(!positive(gross)||(finite(p.cash)&&gross>p.cash+1e-8))return null
   const next={...p,base:p.base+input,usd:p.usd-gross}
   if(finite(p.cash))next.cash=Math.max(0,p.cash-gross)
   if(finite(p.remaining))next.remaining=p.remaining+input
   if(finite(p.raiseLeft))next.raiseLeft=p.raiseLeft+gross
   const effect=move(p,next,qty)
   if(!effect)return null
   const spot=qty*p.usd/p.base
   const value=gross*(p.kind==='curve'?1-p.fee:1)
   return {...effect,spot,value,impact:spot*(1-p.fee)-value}
 }
 // Other traders move the price between the two fills while keeping xy
 // constant. This is only for the fictional walkthrough.
 function shift(p,change){
   if(!valid(p)||!finite(change)||change<=-1)return null
   const factor=Math.sqrt(1+change)
   const next={...p,base:p.base/factor,usd:p.usd*factor}
   if(finite(p.cash))next.cash=p.cash+next.usd-p.usd
   if(finite(p.raiseLeft))next.raiseLeft=p.raiseLeft-next.usd+p.usd
   if(finite(p.remaining))next.remaining=p.remaining+next.base-p.base
   if(next.cash<0||next.raiseLeft<=0||next.remaining<=0||!valid(next))return null
   return next
 }
 // Net P&L includes the reward once, even if it is sent out separately.
 // Split coin P&L from reward value and count only completed sales.
 function close({symbol,mint,buyAt,soldAt,qty,spent=25,solIn,solOut,gross,extras,paid,exit,entry,final}){
   if(!positive(spent)||!positive(gross)||!finite(extras)||extras<0||!finite(paid)||paid<0)return null
   const proceeds=round(gross-extras),missed=round(proceeds-spent),net=round(missed+paid)
   return {symbol,mint,buyAt,soldAt,qty,spent,solIn,solOut,gross,extras,proceeds,reward:paid,exit,
     missed,net,roi:net/spent,entry,final}
 }
 function totals(trades){
   let gains=0,losses=0,wins=0,lost=0,rewards=0,spent=0
   for(const t of trades){
     if(!finite(t.net))continue
     if(t.net>0){wins++;gains+=t.net}
     if(t.net<0){lost++;losses+=t.net}
     rewards+=t.reward;spent+=t.spent
   }
   const total=round(gains+losses)
   return {closed:trades.length,wins,lost,gains:round(gains),losses:round(losses),
     total,rewards:round(rewards),roi:spent?total/spent:null}
 }
 // Fictional KITE. The initial effective reserves imply a $1,600 cap.
 // Their ratio and the $25 input give 15.2M tokens. All fills are derived.
 const demoPool=Object.freeze({kind:'curve',base:15200000*24.675/(24.675-24.32),supply:1e9,
   get usd(){return this.base*1600/this.supply},fee:.013})
 const defaultMove=name=>name==='drop'?-19.45:['late','miss'].includes(name)?-1.25:0
 function demo(name,movePct=defaultMove(name)){
   if(!finite(movePct)||movePct< -80||movePct>50)throw RangeError('Invalid example price move')
   const extras=.25
   const entry=purchase(demoPool,25)
   const qty=Math.round(entry.qty)
   const share=qty/(qty+(name==='skip'?775200000:35500000))*.975
   const flat=sale(entry.next,qty)
   const shifted=shift(entry.next,movePct/100)
   const final=sale(shifted,qty)
   const costs=cents(25-flat.value+extras)
   const reward=cents(6.4*share)
   const timed=name==='miss'||name==='late'
   const trade=close({symbol:'KITE',buyAt:8,soldAt:timed?130:16,qty,solIn:.5,solOut:cents(final.value)/50,
     gross:cents(final.value),extras,paid:timed?0:reward,exit:timed?'timer':'paid',entry,final})
   return {entry,flat,final,movePct,costs,share,reward,trade,qty,extras}
 }
 return Object.freeze({cap,purchase,sale,shift,close,totals,demo,defaultMove})
})()
if(typeof module!=='undefined')module.exports=StonkImpact
