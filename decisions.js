'use strict'
// Only the user's exit timer is predictable. Never use it as payout timing.
function exitClock(deadline,now=Date.now()){
 if(!Number.isSafeInteger(deadline)||deadline<=0)return ''
 const seconds=Math.max(0,Math.ceil((deadline-now)/1000))
 return seconds?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Due'
}
// Keep the trading warning separate from market notices. A delayed browser
// feed says nothing about whether the local worker is still trading.
function autoNotice(s,unknown=false){
 const notice=(title,detail,stop=false)=>({title,detail,stop})
 if(unknown)return notice('Real Auto status unknown','Trading may still be running. Reconnect to verify.',true)
 if(s.active){
   if(s.pending)return notice('Real Auto on · Transaction sent','Stop blocks new orders. This one can still settle.',true)
   if(s.phase==='delayed')return notice('Real Auto on · Checks delayed','Trading can resume without approval.',true)
   if(s.phase==='exiting')return notice('Real Auto on · Timed sale','Checking the exit. This sale can lose money.',true)
   if(s.phase==='selling')return notice('Real Auto on · Selling','The exit price can change. A loss is possible.',true)
   if(s.phase==='delivering'||s.rewardPending)return notice('Real Auto on · Sending reward','The remaining SOL can fund another buy.',true)
   if(s.holding&&s.received)return notice('Real Auto on · Reward received','Checking the sale of the trading account’s position.',true)
   if(s.holding&&s.deadline)return notice('Real Auto on · Coin held','Timed exit if unpaid',true)
   if(s.holding)return notice('Real Auto on · Coin held','No verified reward means no automatic sale.',true)
   return notice('Real trading on','Repeated $25 buys can use up the budget.',true)
 }
 if(s.pending)return notice('Real transaction pending','It could still settle. Check Auto before retrying.',s.busy)
 if(s.phase==='returning'&&s.busy)return notice('Returning real funds','Sent transfers can still settle after Stop.',true)
 if(s.rewardPending)return notice('Real Auto off · Reward pending','Check the trading account for your reward.')
 if(s.timedOut)return notice('Timed sale confirmed · Auto off','Check the sale and any late reward before restarting.')
 if(s.holding)return notice('Real Auto off · Check holdings','Stop leaves the coin unsold. Review your budget.')
 return null
}
function validAges(s){
 return !!s&&finite(s.scanAt)&&Math.abs(ts()-s.scanAt)<55&&
   (!(s.quoted||s.calc?.quoted)||finite(s.quoteAt)&&Math.abs(ts()-s.quoteAt)<42)
}
function currentRank(r){return fresh(r)&&validAges(r.rank)?r.rank:null}
function capOf(r){return currentRank(r)?.cap??r.cap}
function fundedTarget(r){return fresh(r)&&!r.unregistered&&r.funded>=5}
function profitable(r){
 const s=currentRank(r)
 return fundedTarget(r)&&s?.covered&&s.quoted&&s.confirmed&&s.eligible&&s.fundedNet>0
}
function rankKey(r){
 const s=currentRank(r)
 return [!!s,s?.net?.toFixed(4),s?.fundedNet?.toFixed(4),s?.reward?.toFixed(3),s?.costs?.toFixed(3),s?.owners,s?.wallets,s?.cap?.toFixed(0),s?.covered,s?.confirmed,s?.quoted,s?.modeled,r.rank?.reason,seg].join(',')
}
function dollars(n){return finite(n)?usd(n,n!==0&&Math.abs(n)<.01?4:2):'—'}
function signed(n){return !finite(n)?'—':(n<0?'−':n>0?'+':'')+dollars(Math.abs(n))}
function percent(x){return !finite(x)?'—':x>0&&x<.0001?'<0.01%':(100*x).toFixed(2)+'%'}
function shortReason(r){
 const h=r.rank?.reason||''
 if(!fresh(r))return r.at?'Delayed':'Checking'
 if(h.includes('SOL price')||h.includes('and price'))return 'No price'
 if(h.includes('delayed')||data.live?.quotePaused)return 'No quote'
 if(h.includes('sell route'))return 'No exit quote'
 if(h.includes('buy route'))return 'No buy quote'
 if(h.includes('graduation'))return 'Near migration'
 if(h.includes('Supply')||h.includes('changed'))return 'Repricing'
 if(data.elsewhere)return 'Other tab'
 if(r.pot<3.75&&!r.rank)return 'Below watch'
 return 'Checking'
}
function signalFor(r,s){
 if(s?.modeled&&finite(s.net))return [s.net<0?'bad':'gold','Pool est.']
 if(!s||!finite(s.net)||!s.quoted)return ['gold',shortReason(r)]
 if(!s.eligible)return ['bad','Under $20']
 if(s.net<=0)return ['bad',s.net===0?'Break-even':'Est. loss']
 if(r.unregistered||!s.confirmed)return ['gold',r.unregistered?'Fees only':'Uncertain']
 if(s.fundedNet<=0)return ['gold','Needs fees']
 if(!fundedTarget(r))return ['gold','Below $5']
 if(!s.covered)return ['gold','Check costs']
 return ['good','Est. gain']
}
function byNet(a,b){
 // Pool estimates and two-way quotes have comparable dollar amounts. A ceiling
 // on a missing route is only a bound and goes below actual estimates.
 const x=currentRank(a),y=currentRank(b)
 const tier=q=>!finite(q?.net)?3:q.quoted||q.modeled?0:q.net<0?1:2
 return tier(x)-tier(y)||((y?.net??-Infinity)-(x?.net??-Infinity))||
   Number(!!y?.confirmed)-Number(!!x?.confirmed)||b.pot-a.pot||b.created-a.created
}
function rankedCoin(r){
 const s=currentRank(r),ok=fresh(r),has=finite(s?.net),price=has&&s.quoted
 const [tone,reason]=fee(r)?signalFor(r,s):['',r.pending?'Indexing':'Other rules']
 const amt=has&&(price||s.modeled||s.net<0)?(price?'':s.modeled?'≈':'≤')+signed(s.net):'—'
 const mc=capOf(r),cap=compact(mc)
 const tip=`${r.name} · ${r.mint}\n${usd(mc,0)} market cap · ${s?.wallets??'—'} eligible of ${s?.owners??'—'} holders\n${r.unregistered?'Fees only':usd(r.funded)+' funded'} · ${dollars(r.fees)} uncollected\n${price?dollars(s.reward)+' extra reward minus '+dollars(s.costs)+' in fees and price impact':s?.modeled?'Estimate from current pool reserves. SOL routing and exit not verified.':r.rank?.reason||'No confirmed round trip'}`
 const pot=ok?`<span class="potCol"><strong>${dollars(r.pot)}</strong><span class="rail"><span style="width:${portion(r.funded)}%"></span><em style="width:${Math.max(0,portion(r.pot)-portion(r.funded))}%"></em></span><small>${fundedTarget(r)?'Funded':r.unregistered?'Fees only':r.pot>=5?'Pending':'Pot'}</small></span>`:'<span class="potCol"><strong>—</strong><small>Pot</small></span>'
 return `<button class="go" data-go="${r.mint}" title="${esc(tip)}">${picture(r)}
 <span class="coin"><span class="sym"><span class="trunc">${esc(r.symbol)}</span></span>
 <span class="radMeta"><span title="Market cap">${cap} MC</span><span title="Holders with at least $20">${icon('people')}${s?.wallets??'—'}<span class="eligibleText"> eligible</span></span></span>
 <span class="rankMint"><span>${short(r.mint)}</span><span class="trunc">${esc(r.quoteSymbol)}</span></span></span>
 ${pot}<span class="netCol ${tone}"><strong>${amt}</strong><small>${esc(reason)}</small></span></button>${star(r.mint)}`
}
function renderRanking(pots){
 const edge=pots.filter(profitable)
 batch('edgeNum',`<b>${edge.length}</b> positive`)
 $('edgeNum').classList.toggle('good',edge.length>0)
 const filterOn=!!Object.keys(filters).length,limit=+filters.maxCap||5000
 $('filter').classList.toggle('on',filterOn)
 $('lowCap').title=`Market cap up to ${usd(limit,0)} · funded or awaiting deposit`
 const eligible=pots.filter(r=>{
   const s=currentRank(r)
   if(filters.bps&&r.bps!==+filters.bps||filters.stage&&(filters.stage==='new'?(r.status==='graduated'):(r.status!=='graduated'))||filters.age&&ts()-r.created>=+filters.age)return false
   if(filters.maxCap&&!(capOf(r)>0&&capOf(r)<=limit))return false
   if(filters.maxHolders&&!(finite(s?.wallets)&&s.wallets<=+filters.maxHolders))return false
   return !filters.quality||(filters.quality==='quoted'?!!s?.quoted:filters.quality==='positive'?profitable(r):r.pot>=4&&r.pot<5)
 })
 const hit=eligible.filter(fundedTarget)
 const low=eligible.filter(r=>capOf(r)>0&&capOf(r)<=limit)
 const early=low.filter(r=>r.pot>=4&&!fundedTarget(r))
 $('smallMode').hidden=seg!=='small'
 const smallFunded=low.filter(fundedTarget)
 text('qtyEarly',early.length)
 text('qtyFundedSmall',smallFunded.length)
 const groups={profit:eligible.filter(r=>r.pot>=4),hit,small:smallMode==='early'?early:smallFunded,all:eligible}
 for(let [key,id] of Object.entries({profit:'qtyProfit',hit:'qtyHit',small:'qtySmall',all:'qtyAll'}))text(id,key==='small'?smallFunded.length+early.length:groups[key].length)
 const rank=groups[seg],sort=$('sort').value
 rank.sort((a,b)=>sort==='cap'?((capOf(a)||Infinity)-(capOf(b)||Infinity)||byNet(a,b)):sort==='pot'?(b.pot-a.pot||byNet(a,b)):sort==='holders'?((currentRank(a)?.wallets??Infinity)-(currentRank(b)?.wallets??Infinity)||byNet(a,b)):byNet(a,b))
 if(hoverOrder?.length){
   const seen=new Map(hoverOrder.map((m,i)=>[m,i]))
   rank.sort((a,b)=>(seen.get(a.mint)??999)-(seen.get(b.mint)??999))
 }
 const nav=filters.quality==='positive'?'Positive only':filters.quality==='near'?'$4 to under $5':seg==='small'?'Market cap ≤ '+compact(limit):filterOn?'Filters active':'Cap · eligible holders'
 text('filterInfo',nav)
 $('filterInfo').classList.toggle('lime',filterOn||seg==='small')
 const active=pots.length>0
 const empty=!active?'Checking reward vaults':filters.quality==='positive'?'No funded gains right now':seg==='small'?(smallMode==='early'?'No small caps near $5':'No small caps with $5 funded'):seg==='hit'?'No vaults with $5 funded':'No pots match'
 const hint=!active?'Waiting for current balances and prices.':filters.quality==='positive'?'Only fresh round trips with a positive funded net qualify.':seg==='small'?(smallMode==='early'?'Watching for $4 or more in the pot and under $5 funded.':'Try Awaiting deposit to watch for the next crossing.'):'Try another filter or the All view.'
 rows('pots',rank,loading(empty,hint,'target')+(active?'<button class="plain resetList" data-reset-list>See all pots</button>':''))
}
function drawVerdict(r,a){
 const ok=fresh(r),sym=esc(r.quoteSymbol||'Quote')
 const stamp=r.lastPayout?`Paid ${age(r.lastPayout)} ago`:r.status==='graduated'?'Graduated':'On the curve'
 const status=r.unregistered?'Fees only':fundedTarget(r)?'$5 funded':r.pot>=5?'Awaiting deposit':usd(5-r.pot)+' to $5'
 const pot=ok?`<div class="between"><span class="trunc" title="${sym} reward pot">${sym} pot</span><b>${dollars(r.pot)}</b></div>
 <div class="rail"><span style="width:${portion(r.funded)}%"></span><em style="width:${Math.max(0,portion(r.pot)-portion(r.funded))}%"></em></div>
 <div class="legend"><span><i></i>Funded <b>${r.unregistered?'—':dollars(r.funded)}</b></span>${finite(r.fees)?`<span><i></i>Pending <b>${dollars(r.fees)}</b></span>`:'<span>Funded only</span>'}</div>
 <div class="between potFoot"><span>${status}</span><span>${stamp}</span></div>`:''
 const why=r.source==='transfer-tax'?'This coin uses a transfer tax. Its rules differ from fee rewards.':!fee(r)?r.pending?'Waiting for launch details.':'No trading-fee rewards on this launch.':!ok?r.at?'Waiting for a fresh vault and price.':'Looking for a registered reward vault.':''
 batch('potVis',pot?pot+timingBanner(r):`<div class="minor">${sym} · ${esc(r.name)}</div><div class="potValue">${compact(r.cap)}</div><div class="minor">Market cap · ${compact(r.volume)} traded in 24h</div><p class="resultNote">${why}</p>`)
 $('verdict').hidden=!fee(r)
 if(!fee(r))return batch('verdict','')
 const size=usd(cfg.buy,cfg.buy%1?2:0)
 const [tone,tag]=signalFor(r,a)
 const eligible=a?state.wallets:currentRank(r)?.wallets
 const cap=a?state.marketCap:capOf(r)
 const totalOwners=a?state.owners:currentRank(r)?.owners
 const share=a?.share
 const compare=a?.net<=0?'Costs exceed the extra reward.':a?.fundedNet<=0?'Only the uncollected fees could cover costs.':!fundedTarget(r)?'The vault is still below $5.':'Your funded share could cover costs.'
 const reason=!a?(dirty?'Updating amounts…':data.elsewhere?'Wallet active in another tab.':!ok?'Waiting for a verified pot.':!validAges(state)&&state.calc?'Refreshing balances and quotes…':state.reason||'Checking balances and quotes…'):
 a.modeled?'Based on this pool’s prices and fees. A SOL exit hasn’t been verified. Auto-buy requires both quotes.':
 !a.quoted?(state.reason||'Checking both SOL routes')+'. '+(a.net<=0?'Already below the fee floor.':'Net unavailable until both routes are quoted.'):
 !a.eligible?'Your estimated balance is under the $20 minimum.':
 !state.total?'No eligible balance to compare against. Share is uncertain.':
 state.reason==='Price refresh due'?'Waiting for a recent price. This estimate cannot trigger an auto-buy.':
 r.unregistered?'Only fees are visible. The vault has not been verified.':
 a.net<0&&finite(a.required)?`Needs a ${dollars(a.required)} pot to break even at your current share.`:compare
 const amt=!a||!a.quoted&&!a.modeled&&a.net>=0?'—':(a.quoted?'':a.modeled?'≈ ':'≤ ')+signed(a.net)
 const verdict=dirty?'Updating':!a?shortReason(r):tag
 const title=`<div class="between vtop"><span>${size} in SOL · ${a&&!a.quoted&&!a.modeled?'net ceiling':'est. net'}</span><b>${esc(verdict)}</b></div>`
 const calculation=a?`<div class="comparison"><span><b>${dollars(a.added)}</b> reward</span><span class="minus">−</span><span><b>${dollars(a.costs)}</b> ${a.quoted||a.modeled?'costs':'min. costs'}</span></div>`:''
 batch('verdict',`<div class="judgment ${tone}">${title}<div class="bottomLine"><strong>${amt}</strong>${calculation}</div><p>${esc(reason)}</p></div>
 <div class="figures"><div><small>Market cap</small><b title="${usd(cap,0)}">${compact(cap)}</b></div><div><small>Eligible holders</small><b title="Eligible owners out of all nonzero holders">${eligible??'—'} <em>/ ${totalOwners??'—'}</em></b></div><div><small>Your share</small><b>${percent(share)}</b></div></div>`)
}
function drawSimulator(r,a){
 if(!a){batch('result','');return}
 const row=(label,val,cls='')=>`<div class="line"><span>${label}</span><strong class="${cls}">${val}</strong></div>`
 const eligible=a.eligible?'At least $20':'Under $20'
 const stress=a.net-.05*Math.max(0,cfg.buy-a.costs+a.extras)
 const note=a.modeled?'Pool estimates use both sides of the same pool at current reserves. They omit SOL conversion, account rent and actual exit liquidity.':!a.quoted?'Minimum costs only. Net and sell proceeds require a verified two-way SOL quote.':`SOL quote ${age(state.quoteAt)} ago · holders ${age(state.scanAt)} ago. Extra reward uses the full pot. The snapshot time is unknown. Costs exclude new account rent and converting the reward.`
 const weight=state.topShare>=.5?`The largest wallet holds ${percent(state.topShare)} of the current eligible value. `:''
 const next=a.gain>0?dollars(a.required):'No extra share'
 batch('result',`${row('After buy · '+eligible,dollars(a.after),a.eligible?'':'gold')}
 ${row('Break-even pot',next)}
 ${row('Extra reward · funded only',r.unregistered?'—':dollars(a.settled))}
 ${row('Net · funded only',a.quoted&&!r.unregistered?signed(a.fundedNet):'—',a.covered&&a.confirmed?'good':a.fundedNet<0?'bad':'')}
 ${row('If you miss the payout',a.quoted?signed(-a.costs):'—','bad')}
 ${row('If paid, but exit falls 5%',a.quoted?signed(stress):'—',stress<0?'bad':'')}
 ${row('Eligible holdings',dollars(state.total))}
 ${finite(state.topShare)?row('Largest eligible share',percent(state.topShare)):''}
 <p class="resultNote">${esc(weight)}${esc(note)} Small caps can be expensive to exit. More qualifying balances dilute the reward.</p>`)
}

function inUSDC(value,r) {
 const px=r?.usdcUsd
 if(!finite(value)||!finite(px)||px<=0)return '—'
 const n=Math.abs(value/px)
 if(n>0&&n<.0001)return '<0.0001 USDC'
 return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:n>0&&n<.01?4:2})+' USDC'
}
function payoutValue(r,e,field='amount') {
 const px=e.paidFx>0?e.paidFx:fresh(r)?r.fx:null
 return finite(px)&&finite(e[field])?px*e[field]:null
}
function showHistory(r){
 const es=data.events,quote=esc(r.quoteSymbol)
 const hist=es.slice().reverse(),v=hist.map(x=>payoutValue(r,x,'post')/r.usdcUsd)
 const live=hist.every(e=>finite(payoutValue(r,e,'post')))&&r.usdcUsd>0&&fresh(r)
 const anchor=r.unregistered&&r.feeVault?`<a href="https://solscan.io/account/${r.feeVault}" target="_blank" rel="noreferrer" class="link">Fee account ${icon('out')}</a>`:r.vault?`<a href="https://solscan.io/account/${r.vault}" target="_blank" rel="noreferrer" class="link">View vault ${icon('out')}</a>`:''
 let graph=''
 if(live&&v.length>=2){
  const max=Math.max(...v,1e-12),x=i=>4+i*312/(v.length-1),y=i=>104-97*v[i]/max
  const path='M4 '+y(0)+v.slice(1).map((_,i)=>`H${x(i+1)}V${y(i+1)}`).join('')
  graph=`<svg class="chart" viewBox="0 0 320 133" preserveAspectRatio="none" aria-label="Estimated vault balance in USDC after each transfer"><defs><linearGradient id="grad" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--accent)" stop-opacity=".21"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
  ${[6,55,105].map(y=>`<path d="M0 ${y}H320" stroke="var(--edge)" stroke-dasharray="3 4"/>`).join('')}<path d="${path} V106 H4 Z" fill="url(#grad)"/><path d="${path}" stroke="var(--accent)" stroke-width="1.7" fill="none"/>
  ${hist.map((e,i)=>`<circle cx="${x(i)}" cy="${y(i)}" r="3" fill="${e.kind==='paid'?'var(--iris)':'var(--accent)'}"><title>${local(e.at)} · ${esc(inUSDC(payoutValue(r,e,'post'),r))} · ${qty(e.post)} ${quote}</title></circle>`).join('')}
  <text x="3" y="124">${local(hist[0].at)}</text><text x="315" y="124" text-anchor="end">${local(hist.at(-1).at)}</text></svg>`
 }
 const first=es.findIndex(e=>e.kind==='paid'),group=[]
 if(first>=0)for(const e of es.slice(first)){
   if(e.kind!=='paid'||es[first].at-e.at>5)break
   group.push(e)
 }
 const last=group.reduce((s,e)=>s+e.amount,0)
 const gross=group.reduce((s,e)=>s+payoutValue(r,e),0)
 const note=group.length?`<div class="lastRound"><div class="between"><span>Latest payout${group.length>1?'s':''} · ${group.length} tx</span><b>${live?'≈ '+esc(inUSDC(gross,r)):'Price unavailable'}</b></div><div class="between"><span>${qty(last)} ${quote}</span><span>All holders</span></div></div>`:''
 batch('graph',`<div class="graphhead">Vault · est. USDC ${anchor}</div>${graph}${note}${pastTimings(es)}`)
 batch('trail',es.length?`<h3>Confirmed transfers</h3><p class="trailHint">USDC equivalents · paid in ${quote}</p>`+es.map(e=>{
   const paid=e.kind==='paid',c=paid?'iris':'good',how=e.paidFx>0?'Reported payout price':'Current market price'
   const value=inUSDC(payoutValue(r,e),r),left=inUSDC(payoutValue(r,e,'post'),r)
   return `<div class="trace"><span class="badge ${c}">${icon(e.kind)}</span><div class="coin"><span class="sym">${paid?'Holder payout':'Fees collected'}</span><span class="meta" title="${new Date(1000*e.at).toLocaleString()}">${local(e.at)} · ${age(e.at)} ago</span><span class="trunc txUnits">${qty(e.amount)} ${quote}</span></div>
   <div class="rightnums ${c}" title="${how} · ${qty(e.post)} ${quote} left"><b>${live?'≈ '+esc(value):'No price'}</b><small>${live?'Left '+esc(left):'Refreshing…'}</small><small>${e.paidFx>0?'Payout price':'Current price'}</small></div>${tx(e.sig)}</div>`
 }).join('')+`<p class="resultNote">These are gross vault movements across all recipients, including operating costs. Transfers up to 5 seconds apart are grouped in the summary. USDC estimates use the listed reward price or the current price and the latest USDC rate. You keep the actual ${quote} reward.</p>`:loading('No verified transfers yet',r.unregistered?'Watching the fee account while we look for a registered vault.':fee(r)?'Records appear as Solana confirms them.':'Vault tracking supports trading-fee rewards.','pulse'))
}


// Timing describes observed events and never extrapolates a snapshot countdown.
function timingState(r){
 if(!fresh(r))return ['gold','Timing unavailable','Waiting for a fresh reading']
 if(r.payoutAt&&ts()-r.payoutAt<30&&(!r.fundedSince||r.payoutAt>=r.fundedSince)){
    return ['iris',r.payoutStart?'Payout started '+age(r.payoutStart)+' ago':'Payout confirmed '+age(r.payoutAt)+' ago','A holder transfer is visible on Solana. Check your own balance.']
 }
 if(r.lastDrop&&ts()-r.lastDrop<10&&(!r.fundedSince||r.lastDrop>r.fundedSince))return ['gold','Vault balance fell','Checking for a holder payment']
 if(fundedTarget(r)&&r.fundedSince&&ts()-r.fundedSince<25)return ['lime','$5 funded '+age(r.fundedSince)+' ago','Payout may follow shortly. The snapshot may already have happened.']
 if(fundedTarget(r))return ['','Vault funded','No confirmed payout time. A previous snapshot may already exclude a new buy.']
 if(r.unregistered)return ['gold','Fees only','Waiting for the reward vault to be verified']
 if(r.pot>=5)return ['iris','Waiting for a deposit',usd(5-r.funded)+' more must reach the vault to hit $5']
 if(r.pot>=4)return ['','Near $5','Still collecting fees. No confirmed payout time.']
 return ['','Collecting fees','']
}
function pastTimings(events){
 const lags=events.filter(e=>e.kind==='paid'&&finite(e.delay)&&e.delay>=0).map(e=>e.delay)
 if(lags.length<2)return ''
 const fmt=s=>s<60?s+'s':s<3600?duration(s):Math.floor(s/3600)+'h '+Math.floor(s/60)%60+'m'
 const range=Math.min(...lags)===Math.max(...lags)?fmt(lags[0]):fmt(Math.min(...lags))+'–'+fmt(Math.max(...lags))
 return `<div class="lagLine" title="Measured from the last fee collection to the next confirmed payout. This is past timing, not a countdown.">${icon('clock')}<span>Last deposit to first payout · <b>${range}</b> in ${lags.length} past rounds</span></div>`
}
function timingBanner(r){
 const [tone,title,desc]=timingState(r)
 if(!fresh(r))return ''
 return `${desc?`<div class="timing ${tone}"><b>${icon('pulse')}${esc(title)}</b><span>${esc(desc)}</span></div>`:''}${pastTimings(data.events)}`
}
function eventNotice(e){
 if(e.kind==='launch')return ['New launch','']
 if(e.kind==='paid')return ['Payout confirmed','Check Vault history for holders paid.']
 if(e.kind==='funded'){
  if(e.crossed&&Math.abs(e.at-e.crossed)<10)return ['$5 just funded','Payout may follow shortly. Cutoff unknown.']
  return ['$5 funded','Payout time unknown.']
 }
 if(e.early)return ['Fees only','Deposit still unconfirmed.']
 if(e.pot>=5&&e.funded<5)return ['Awaiting deposit','Total fees reached $5. Vault still below $5.']
 return ['Watch level reached','Collecting fees. Payout time unknown.']
}
