'use strict'
function openAlert(mint){
 if(window.orders?.locked(mint))return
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
// A self-contained practice round. This tour never invokes a wallet, trade or network method.
const walkthrough=[
 {
  title:'Who gets a reward?',
  body:'Some Stonk.fun coins put a share of trading fees into a pot. Wallets holding at least $20 of the coin can qualify. Larger balances get a larger share.',
  tip:'A snapshot is the moment Stonk.fun checks balances. It can happen before you see a payment. The exact time is unknown.',
  button:'Check the math'
 },
 {
  title:'Would $25 earn anything?',
  body:'We estimate your extra reward and subtract the cost to buy and sell. In this example your buy adds $24 of holdings. Each other eligible wallet holds $48.',
  tip:'Try fewer holders. The pot stays the same. A small market cap alone can’t guarantee a profit or a cheap exit.',
  button:'Try an alert'
 },
 {
  title:'What does an alert mean?',
  body:'Tap the practice alert to open its coin. Live alerts work the same way. Check the short address under the name, since different coins can have the same name.',
  tip:'You can watch from $4. A fresh $5 deposit gets a separate alert. Your place in the snapshot is never guaranteed.',
  button:'Choose a view'
 },
 {
  title:'Where do you want to start?',
  body:'Pick a starting view. The scanner ranks a $25 buy in SOL by estimated net. The best quote can still be a loss. You can change the view anytime.',
  tip:'The bell reopens alerts. The sliders set your cap and holder limits. Choose How to use to practice again.',
  button:'Open scanner'
 }
]
let step=0,practiceFunded=false,practiceHolders=42,practiceAlert=false,firstView='profit'
function exercise(i){
 const demo=`<div class="practiceLabel"><span>${icon('shield')}Practice only</span><span>No wallet needed</span></div>`
 if(i===0)return demo+`<div class="tourPreview"><div class="between"><strong>Example reward pot</strong><b>$5.75</b></div>
 <div class="rail"><span style="width:${practiceFunded?100:74}%"></span><em style="width:${practiceFunded?0:26}%"></em></div>
 <div class="legend"><span><i></i>Funded <b>${practiceFunded?'$5.75':'$4.25'}</b></span><span><i></i>Pending <b>${practiceFunded?'$0.00':'$1.50'}</b></span></div>
 <div class="learnText">${practiceFunded?'The vault now holds $5.75. A payout may follow shortly. Only a confirmed payment means rewards actually went out.':'Only $4.25 is in the vault. The other $1.50 is still waiting to be collected.'}</div>
 <button class="trial" id="tryDeposit">${practiceFunded?icon('refresh')+' Replay deposit':'Simulate a $1.50 deposit '+icon('right')}</button></div>`
 if(i===1){
  const share=24/(practiceHolders*48+24)
  const gain=5.75*.975*share,margin=gain-1.18
  return demo+`<div class="tourPreview"><div class="between"><strong>$5.75 funded</strong><span>Your share · ${percent(share)}</span></div>
  <div class="practiceChips">${[42,2,1].map(x=>`<button aria-pressed="${practiceHolders===x}" data-split="${x}">${x} holder${x===1?'':'s'}</button>`).join('')}</div>
  <div class="demoPrices"><span><b>${dollars(gain)}</b>Reward</span><em>−</em><span><b>$1.18</b>Costs</span><em>=</em><span class="${margin>0?'good':'bad'}"><b>${signed(margin)}</b>Est. ${margin>0?'gain':'loss'}</span></div>
  <div class="learnText">${margin>0?'Costs are covered only if the payout comes through and prices hold.':practiceHolders===42?'Even with $5.75 funded, the reward would cover only a few cents of your costs.':'Even with just two other holders, the reward falls short.'}</div></div>`
 }
 if(i===2)return demo+(practiceAlert?`<div class="tourPreview demoOpened"><div class="between"><strong>DEMO · Demo…1234</strong><button id="tryAlert" class="link">Replay</button></div>
 <div class="demoStatus">${icon('pulse')} Payout started 3s ago</div>
 <div class="between"><span>All holders · one transfer</span><b>≈ 5.75 USDC</b></div>
 <div class="learnText">This example shows the total sent from the vault. Your own reward can be much smaller. Live transfers appear in Vault history.</div></div>`:`<button class="demoAlert tourPreview" id="tryAlert"><span class="demoToken"><img width="32" height="32" alt="" src="/stonkradar.png"></span><span class="coin"><span class="sym">DEMO <small>Demo…1234</small></span><b>$5 just funded</b><span>Payout may follow shortly</span></span>${icon('right')}</button>`)
 return `<div class="sampleViews">${[['profit','$4+','Near the target and above'],['hit','$5 funded','Only money already in the vault'],['small','Low cap','$5 funded and a cap up to $5,000']].map(([k,title,sub])=>`<button data-first="${k}" aria-pressed="${firstView===k}"><b>${title}</b><span>${sub}</span>${icon('check')}</button>`).join('')}</div><div class="safetyArt">${icon('lock')}<span><strong>Trading starts off</strong>Manual trade opens Stonk.fun. Connecting is read-only. Each auto order needs separate wallet approval. A sell includes all approved holdings of the coin. The reward stays in your wallet.</span></div>`
}
function repaintExercise(){
 const id=document.activeElement?.id,split=document.activeElement?.dataset.split,first=document.activeElement?.dataset.first
 batch('exercise',exercise(step))
 const target=id?$(id):split?document.querySelector(`[data-split="${split}"]`):first?document.querySelector(`[data-first="${first}"]`):null
 target?.focus({preventScroll:true})
}
function tour(page=0){
 if(!$('welcome').open){practiceFunded=false;practiceHolders=42;practiceAlert=false;firstView=['profit','hit','small'].includes(seg)?seg:'profit'}
 step=page
 const item=walkthrough[page]
 text('chapter',`${page+1} / ${walkthrough.length}`)
 batch('walk',`<h2 id="guideTitle">${item.title}</h2><p>${item.body}</p><div id="exercise" aria-live="polite"></div><p class="guideTip">${item.tip}</p>`)
 repaintExercise()
 batch('dots',walkthrough.map((x,i)=>`<button aria-label="Step ${i+1}" data-walk="${i}" class="${i===page?'on':''}"></button>`).join(''))
 text('tourBack',page===0?'Skip tour':'Back')
 batch('tourNext',item.button+icon('right'))
 if(!$('welcome').open)$('welcome').showModal()
 $('welcome').scrollTop=0
 $('tourNext').focus({preventScroll:true})
}
$('walk').onclick=e=>{
 const button=e.target.closest('button')
 if(!button)return
 if(button.id==='tryDeposit')practiceFunded=!practiceFunded
 if(button.id==='tryAlert')practiceAlert=!practiceAlert
 if(button.dataset.split)practiceHolders=+button.dataset.split
 if(button.dataset.first)firstView=button.dataset.first
 repaintExercise()
}
$('tourBack').onclick=()=>step?tour(step-1):$('welcome').close()
$('tourNext').onclick=()=>{
 if(step+1<walkthrough.length)return tour(step+1)
 $('welcome').close()
 $('sort').value='profit'
 jumpToPots(firstView)
 $('hintStart').hidden=false
}
$('dots').onclick=e=>{if(e.target.hasAttribute('data-walk'))tour(+e.target.dataset.walk)}
$('welcome').onclose=()=>{try{localStorage.setItem('sr.guide.v2','seen')}catch{}}
$('guide').onclick=()=>tour()
$('hideHint').onclick=()=>$('hintStart').hidden=true
try{if(!localStorage.getItem('sr.guide.v2'))tour()}catch{tour()}
