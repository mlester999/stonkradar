'use strict'
// Public signal rules only. The real trader separately verifies the deposit,
// holdings, instruction allowlist, simulation and costs before it can sign.
const StonkStrategy=(()=>{
// A positive projection can still have too little headroom to cover even one
// missed reward. Apply the same ratio to the quick quote and final cost check.
const covers=(net,costs,policy)=>Number.isFinite(net)&&net>0&&Number.isFinite(costs)&&costs>0&&
 net>=((policy.minCover??1)-1)*costs
function skip(row,policy,now){
 const q=row?.rank
 if(!row||row.source!=='trading-fees'||row.unregistered||!row.vault||!row.registry)return 'vault'
 if(!(row.fx>0&&row.solUsd>0&&Math.abs(now-row.at)<=6))return 'stale'
 if(!(row.funded>=5))return 'waiting'
 if(q?.cap>policy.cap)return 'cap'
 if(q?.wallets===0||policy.holders!==null&&q?.wallets>policy.holders)return 'holders'
 if(!q?.quoted||!(Math.abs(now-q.quoteAt)<=20))return 'quote'
 if(!q.confirmed||!(q.cap>0&&q.cap<=policy.cap&&q.wallets>0&&Math.abs(now-q.scanAt)<=24))return 'scan'
 if(!q.eligible)return 'minimum'
 if(!covers(q.fundedNet,q.costs,policy))return 'costs'
 return null
}
const eligible=(row,policy,now)=>!skip(row,policy,now)
// Compare both amounts at the same price. A price tick or a pre-existing $5
// balance can never be a deposit. An on-chain instruction is still required.
function crossings(rows,seen,policy,now,observe){
 const passed=[]
 const active=new Set()
 for(const r of rows){
   if(!r.vault||!Number.isFinite(r.units)||!Number.isSafeInteger(r.slot)||Math.abs(now-r.at)>6)continue
   active.add(r.vault)
   const prior=seen.get(r.vault)
   if(prior&&r.slot<=prior.slot)continue
   seen.set(r.vault,{slot:r.slot,units:r.units,at:r.at})
   if(!prior||!(r.at-prior.at<=7&&r.at>=prior.at))continue
   if(prior.units*r.fx<5&&r.units>prior.units&&r.units*r.fx>=5){
     const why=skip(r,policy,now)
     observe?.(r,why)
     if(!why)passed.push({...r,prior:prior.slot})
   }
 }
 for(const k of seen.keys())if(!active.has(k))seen.delete(k)
 return passed.sort((a,b)=>b.rank.fundedNet-a.rank.fundedNet)
}
return Object.freeze({covers,eligible,skip,crossings})
})()
if(typeof module!=='undefined')module.exports=StonkStrategy
