'use strict'
function openAlert(mint){
 if(view==='simulation'){history.replaceState(null,'','#radar');tab()}
 for(const card of Array.from($('flashStack').children))if(card.dataset.coin===mint)card.remove()
 selectMint(mint,true)
}
function coinAlert(event,test=false){
 const r=index.get(event.mint)||event,container=$('flashStack')
 for(const n of Array.from(container.children))if(n.dataset.coin===r.mint)n.remove()
 const card=document.createElement('div')
 const first=test?'Test alert':eventNotice(event)[0]
 card.className='notice'
 card.dataset.coin=r.mint
 card.innerHTML=`<button class="openAlert" data-go="${r.mint}" aria-label="Open ${esc(r.symbol)} · ${short(r.mint)}">${picture(r)}
 <span class="coin"><span class="sym"><b class="trunc">${esc(r.symbol)}</b><small>${first}</small></span><span class="alertInfo">${short(r.mint)}${['launch','paid'].includes(event.kind)?'':` · ${dollars(event.pot)} ${event.early?'fees only':event.kind==='funded'?'total pot':'pot'}`}</span>
 <span class="noticeFacts" hidden></span><span class="whyNotice"></span>${!test&&event.kind!=='launch'?`<span class="noticeWhen">${esc(eventNotice(event)[1])}</span>`: ''}</span>${icon('right')}</button><button class="icon removeFlash" aria-label="Dismiss ${esc(r.symbol)} alert">${icon('x')}</button>`
 card.querySelector('.removeFlash').onclick=()=>card.remove()
 card.findNet=()=>{
    const row=index.get(event.mint),s=row?currentRank(row):null
    const [tone,reason]=row?signalFor(row,s):['','']
    if(row&&row.payoutAt>=event.at&&card.querySelector('.noticeWhen'))card.querySelector('.noticeWhen').textContent=timingState(row)[1]
    const facts=card.querySelector('.noticeFacts')
    const cap=row?capOf(row):null
    facts.textContent=[cap>0?compact(cap)+' cap':'',finite(s?.wallets)?s.wallets+' eligible':''].filter(Boolean).join(' · ')
    facts.hidden=!facts.textContent||event.kind==='paid'
    const caption=card.querySelector('.whyNotice')
    caption.className='whyNotice '+(s?.quoted||s?.modeled?tone:'lime')
    caption.textContent=event.kind==='paid'?'View payout →':s?.quoted?`${signed(s.net)} net on $25 · ${reason}`:s?.modeled?`≈ ${signed(s.net)} on $25 · Pool est.`:event.kind==='launch'?'Open launch':'Check $25 net →'
 }
 card.findNet()
 let timer
 function clear(){clearTimeout(timer)}
 function hide(){clear();timer=setTimeout(()=>card.remove(),14000)}
 for(const name of ['pointerenter','focusin'])card.addEventListener(name,clear)
 for(const name of ['pointerleave','focusout'])card.addEventListener(name,hide)
 container.prepend(card)
 while(container.children.length>3)container.lastElementChild.remove()
 hide()
}
setInterval(()=>{for(const n of $('flashStack').children)n.findNet?.()},800)
document.addEventListener('click',e=>{if(e.target.closest('[data-reset-list]'))jumpToPots('all')})
// The guide reads the selected market. It never inserts synthetic prices or triggers an order.
;(()=>{
 const dialog=$('welcome')
 const topics=[
   ['radar','Find a coin','Low cap starts at $5K or less. Choose Awaiting deposit for a pot near $5. Check the mint because tickers repeat.'],
   ['target','Watch the funded amount','Yellow is in the vault. Purple is pending. A fresh deposit past $5 can precede a payout. The snapshot may already have happened.'],
   ['people','Read your share','Holders with $20 or more may qualify. Your share depends on how much they own. A small market can still be costly to exit.'],
   ['flask','Watch a test trade','Open Simulation for a moving walkthrough or try live market data with virtual SOL. No wallet is needed.'],
   ['warning','Auto trades real money','Funding Auto allows repeated $25 trades. A timer can request a sale if the reward never arrives. You can lose the whole budget. Use Stop even if you disconnect your wallet.']
 ]
 function drawGuide(){
   if(!dialog.open)return
   const r=index.get(data.active),q=r&&fee(r)&&currentRank(r)
   const active=r&&fresh(r)
   const shown=active&&q&&finite(q.net)
   const tone=shown?(q.net<0?'bad':q.covered?'good':'gold'):''
   const share=shown?(q.quoted?'':q.modeled?'≈ ':'≤ ')+signed(q.net):'—'
   const math=shown?(q.quoted||q.modeled?dollars(q.reward)+' extra reward − '+dollars(q.costs)+' estimated costs':'No verified route. This number is a ceiling.'):r&&fee(r)?'Checking this market’s vault, holders and price.':'Choose a trading-fee coin to see an estimate.'
   batch('guideMarket',r?`<div class="between"><div class="row">${picture(r,'tiny')}<span class="coin"><b class="trunc">${esc(r.symbol)}</b><small>${short(r.mint)}</small></span></div>
   <span class="guideNet ${tone}"><strong>${share}</strong><small>${shown&&q.modeled?'Pool estimate':'Est. net on $25'}</small></span></div>
   <p>${esc(math)}</p>
   ${active?`<div class="rail"><span style="width:${portion(r.funded)}%"></span><em style="width:${Math.max(0,portion(r.pot)-portion(r.funded))}%"></em></div><div class="guideLegend"><span>${r.unregistered?'Vault unverified':dollars(r.funded)+' funded'}</span><span>${finite(r.fees)?dollars(r.fees)+' pending':'Funded only'}</span></div>`:''}`:'Waiting for live markets…')
 }
 window.drawGuide=drawGuide
 $('guide').onclick=()=>{
   const demo='<a href="#simulation" class="link" id="guideSim">Watch the simulation '+icon('right')+'</a>'
   batch('walk',`<div class="guideIntro"><div class="guideLabel">Selected coin</div><div id="guideMarket"></div></div>
   <div class="guideRows">${topics.map(([i,t,s])=>`<div class="guideRow"><div class="guideIcon">${icon(i)}</div><div><h3>${t}</h3><p>${s}</p>${i==='flask'?demo:''}</div></div>`).join('')}</div>`)
   $('guideSim').onclick=()=>dialog.close()
   dialog.showModal();drawGuide();$('walk').scrollTop=0
 }
 $('openLow').onclick=()=>{dialog.close();jumpToPots('small');document.querySelector('[data-small="early"]').click()}
 $('aboutGuide').onclick=()=>{dialog.close();$('about').showModal()}
})()
