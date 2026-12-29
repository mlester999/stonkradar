'use strict';
const $=id=>document.getElementById(id), all=sel=>[...document.querySelectorAll(sel)], text=(id,value)=>{const el=$(id);if(el.textContent!==String(value))el.textContent=value}
const paths={
 flask:'M9 3h6m-5 0v6l-6 9a2 2 0 0 0 1.7 3h12.6a2 2 0 0 0 1.7-3l-6-9V3m-7 11h10',
 next:'M5 5v14l11-7zM19 5v14',
 warning:'M10.36 4.3a1.9 1.9 0 0 1 3.28 0l8.02 14.05A1.8 1.8 0 0 1 20.1 21H3.9a1.8 1.8 0 0 1-1.56-2.65ZM12 9v5m0 3.25v.1',
 help:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 9a3 3 0 0 1 6 0c0 2-3 2.2-3 4.2M12 17v-.25',
 bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
 people:'M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M13.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a4 4 0 0 1 0 7.6M18 15.3a4 4 0 0 1 3.5 4V21',
 check:'M4 12l5 5L20 6',
 wallet:'M19 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6 M21 12h-4a2 2 0 0 0 0 4h4',
 moon:'M20.7 13.7A9 9 0 0 1 10.3 3.3 9 9 0 1 0 20.7 13.7Z',
 sun:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 sliders:'M4 7h12m4 0h1M3 17h4m4 0h10M19 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 bell:'M18 9c0-4-2.5-6-6-6S6 5 6 9c0 5-3 6-3 8h18c0-2-3-3-3-8M10 20a2.4 2.4 0 0 0 4 0',
 copy:'M9 9h11v12H9zM15 5V3H3v12h2',
 out:'M14 4h6v6m0-6L10 14m0-9H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11.5V16M12 8v.1',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6.5V12l3.5 2',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 right:'M4 12h15m-6-6 6 6-6 6',edit:'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',x:'M6 6l12 12M6 18 18 6',
 shield:'M12 2c3 2 5 3 9 3v6c0 5-4 9-9 11-5-2-9-6-9-11V5c4 0 6-1 9-3ZM8 12l3 3 5-6',
 refresh:'M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6m-6 5a9 9 0 0 0 16 4l2-3m0 6v-6h-6',
 paid:'M5 19 19 5M7 5h12v12',claim:'M19 5 5 19M5 7v12h12'
}
Object.assign(paths,{
 radar:'M20.9 11a9 9 0 1 1-7.8-8M17 11a5 5 0 1 1-4-4M12 12l8.5-8.5M13 12a1 1 0 1 1-1-1',
 star:'M12 3l2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9L12 3Z',
 pulse:'M2 12h5l3-9 4 18 3-9h5',search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15 15l5.5 5.5',
 chev:'M7 10l5 5 5-5',rocket:'M8 11C12 4 15 3 21 3c0 6-1 9-8 13l-5-5ZM8 11l-5-1 4-4 5 .2M13 16l1 5 4-4-.2-5M5 15c-2 1-2 4-2 6 2 0 5-1 6-3M17 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
 target:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 1v5m0 12v5M1 12h5m12 0h5M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
 filter:'M3 6h18M6 12h12M9 18h6',pause:'M8 5v14M16 5v14',play:'M6 4v16l13-8Z'
})
const icon=n=>'<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[n]+'"/></svg>'
all('[data-i]').forEach(n=>n.outerHTML=icon(n.dataset.i))
const usd=(x,d=2)=>Number.isFinite(x)?'$'+x.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—'
const money=x=>usd(x,x>0&&x<.1?4:2)
const duration=x=>Number.isFinite(x)&&x>=0?Math.floor(x/60)+'m '+String(Math.floor(x%60)).padStart(2,'0')+'s':'—'
const defaults={buy:25,held:0,extra:0,route:0,launch:false,arm:0,threshold:4,mode:'all',second:true,sound:true}
function toast(title,detail='',secs=5,kind=''){clearTimeout(toastTimer);text('toastTitle',title);text('toastDetail',detail);$('toast').dataset.kind=kind;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,secs*1000)}
$('dismiss').onclick=()=>$('toast').hidden=true
async function copyValue(val){try{await navigator.clipboard.writeText(val);toast('Address copied')}catch{toast('Copy address',val)}}
async function post(path,body){
 const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Client':client},body:JSON.stringify(body)})
 const d=await res.json();if(!res.ok)throw new Error(d.error||'Could not update settings.');return d
}
all('.close').forEach(n=>n.onclick=()=>n.closest('dialog').close())
all('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){let r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}}))
all('[data-about]').forEach(n=>n.onclick=()=>$('about').showModal())
function showRules(c){for(const n of ['arm','threshold','route','extra','mode'])$(n).value=c[n];for(const n of ['sound','second','launch'])$(n).checked=c[n]}
function permissions(){
 const p='Notification' in window?Notification.permission:'unavailable'
 $('desktop').hidden=p!=='default'
 text('permission',{granted:'Browser notifications are enabled.',denied:'Browser notifications are blocked. Allow them in site settings or use in-page alerts.',default:'In-page alerts work without browser permission.',unavailable:'This browser supports in-page alerts only.'}[p])
}
function enableAudio(){try{player??=new AudioContext();if(player.state==='suspended')player.resume().catch(()=>{})}catch{}}
document.addEventListener('pointerdown',enableAudio,{once:true})
function deliver(title,body,test=false,event=null){
 if(event)coinAlert(event,test)
 else toast(title,body,10)
 if(cfg.sound){try{enableAudio();const o=player.createOscillator(),g=player.createGain(),t=player.currentTime;o.frequency.value=780;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.09,t+.025);g.gain.exponentialRampToValueAtTime(.0001,t+.45);o.connect(g);g.connect(player.destination);o.start();o.stop(t+.5)}catch{}}
 if('Notification' in window&&Notification.permission==='granted'&&(test||document.hidden)){try{const n=new Notification(event?event.symbol+' · '+title:title,{body,tag:'radar-'+(event?.mint||'test'),icon:event?.image||'/stonkradar.png',silent:true});n.onclick=()=>{window.focus();n.close();if(event)openAlert(event.mint)};setTimeout(()=>n.close(),12000)}catch{}}
}
$('desktop').onclick=async()=>{try{await Notification.requestPermission()}catch{}permissions()}
$('settings').onclick=$('editCosts').onclick=e=>{showRules(cfg);permissions();$('prefs').showModal();if(e.currentTarget.id==='editCosts')$('route').focus()}
$('defaults').onclick=()=>showRules(defaults)
$('rules').onsubmit=async e=>{
 e.preventDefault();const vals={};for(const n of ['arm','threshold','extra','route'])vals[n]=Number($(n).value)
 vals.launch=$('launch').checked;vals.mode=$('mode').value;vals.second=$('second').checked;vals.sound=$('sound').checked
 try{cfg=await post('settings',vals);$('prefs').close();toast('Alert settings saved','Changes apply while this server runs.')}catch(err){$('prefs').close();toast('Settings unchanged',err.message)}
}
const client=crypto.randomUUID(), short=s=>s?s.slice(0,5)+'…'+s.slice(-4):'—', finite=Number.isFinite
const esc=x=>String(x??'').replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';')
const ts=()=>Date.now()/1000, local=t=>new Date(t*1000).toLocaleTimeString('en-GB',{hour12:false}), net=x=>!finite(x)?'—':(x>=0?'+':'−')+usd(Math.abs(x))
const age=t=>{if(!t)return '—';let s=Math.max(0,Math.floor(ts()-t));return s<60?s+'s':s<3600?Math.floor(s/60)+'m':s<86400?Math.floor(s/3600)+'h':Math.floor(s/86400)+'d'}
const compact=x=>!finite(x)?'—':x>999999?'$'+(x/1e6).toFixed(2)+'M':x>=1e3?'$'+(x/1e3).toFixed(x>=1e5?0:1)+'K':usd(x,0)
const qty=x=>finite(x)?x.toLocaleString('en-US',{maximumFractionDigits:6}):'—'
const batch=(id,html)=>{let n=$(id);if(n.rendered!==html){n.innerHTML=html;n.rendered=html}}
let state={},cfg={...defaults},data={alerts:[],events:[],moves:[],pins:[],newest:[],section:[],rows:[],live:{}},stream,lastMsg=0,lastAlert=null,alertKey='',toastTimer,player
let lastTop='', unseen=0
let index=new Map(),mode='all',smallMode='hit',seg='profit',activity='flow',view='radar',detail='calc',mobile='pots',filters={},priorMint='',frozen=null,hoverOrder=null,editTimer,dirty=false,highlight=0
const loading=(t,msg='',ic='radar')=>`<div class="blank">${icon(ic)}<b>${esc(t)}</b>${esc(msg)}</div>`
function fresh(r){return r&&finite(r.pot)&&Math.abs(ts()-r.at)<12&&ts()-lastMsg<10&&data.section.includes(r.mint)}
const over=r=>fresh(r)&&r.pot>=5,portion=v=>Math.min(100,Math.max(0,v*20)),fee=r=>r.source==='trading-fees'&&[30,100].includes(r.bps)
const picture=(r,size='')=>{
 let hue=Array.from(r.mint).reduce((v,x)=>(v*5+x.charCodeAt(0))%360,0)
 return `<span class="pic ${size}" data-src="${esc(r.image||'')}" style="background:hsl(${hue} 25% 22%);color:hsl(${hue} 70% 80%)">${esc(r.symbol.slice(0,2).toUpperCase())}${r.image?`<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="${esc(r.image)}">`:''}</span>`
}
document.addEventListener('error',e=>{if(e.target.matches?.('.pic img'))e.target.remove()},true)
function tier(r){
 if(fee(r))return `<span class="tier ${r.bps===100?'purple':'fee'}">${r.bps/100}% reward</span>`
 if(r.source==='transfer-tax')return `<span class="tier tax">${r.bps?r.bps/100+'% ':''}tax</span>`
 return `<span class="tier normal">${r.pending?'Indexing':r.source==='standard'?'Standard':'Other'}</span>`
}
function star(m){
 const on=data.pins.includes(m),t=on?'Remove from watchlist':'Add to watchlist'
 return `<button class="star ${on?'on':''}" aria-label="${t}" title="${t}" aria-pressed="${on}" data-pin="${m}">${icon('star')}</button>`
}
function meter(r){
 if(!fresh(r))return `<span class="rightnums"><b>${compact(r.cap)}</b><small>${fee(r)?r.at?'Delayed':'Checking':esc(r.quoteSymbol)}</small></span>`
 const a=portion(r.funded),b=portion(r.pot)-a
 return `<span class="meterBlock" title="${r.unregistered?'Vault unconfirmed':'Funded '+usd(r.funded)} · ${finite(r.fees)?'uncollected '+usd(r.fees):'funded only'}"><span class="amount"><strong>${usd(r.pot)}</strong><span class="${over(r)?'good':r.pot>=cfg.threshold?'lime':''}">${Math.floor(r.pot*20)}%</span></span><span class="rail ${over(r)?'reached':''}"><span style="width:${a.toFixed(2)}%"></span><em style="width:${b.toFixed(2)}%"></em></span></span>`
}
function listing(r,isLaunch){
 if(!isLaunch)return rankedCoin(r)
 let meta=isLaunch?`${tier(r)}<i></i><span class="trunc">${esc(r.quoteSymbol||short(r.mint))}</span>`:`<span class="trunc">${esc(r.quoteSymbol||'Indexing')}</span><i></i><span>${short(r.mint)}</span>`
 let young=!isLaunch&&ts()-r.created<3600
 let lead=isLaunch?`<span class="age ${ts()-r.created<300?'fast':''}" data-time="${r.created}">${age(r.created)}</span>`:`<span class="tier ${r.bps===100?'purple':'fee'}">${fee(r)?r.bps/100+'%':''}</span>${young?`<span class="age newAge" data-time="${r.created}">${age(r.created)}</span>`:''}`
 let end=isLaunch?`<span class="rightnums"><b><span class="mc">MC</span>${compact(r.cap)}</b><small>${fresh(r)?`${r.unregistered?'Fees':'Pot'} <em class="${r.pot>=4?'lime':''}">${usd(r.pot)}</em>`:r.pending?'Indexing':'Vol '+compact(r.volume)}</small></span>`:meter(r)
 return `<button class="go" data-go="${r.mint}" title="${esc(r.name)} · ${r.mint}">${picture(r)}<span class="coin"><span class="sym"><span class="trunc">${esc(r.symbol)}</span>${lead}</span><span class="meta">${meta}</span></span>${end}</button>${star(r.mint)}`
}
function rows(id,items,empty){
 const el=$(id)
 if(!items.length){if(el.innerHTML!==empty)el.innerHTML=empty;return}
 let keep=new Set(items.map(r=>r.mint))
 for(let e of Array.from(el.children))if(!keep.has(e.dataset.key))e.remove()
 let nodes=new Map(Array.from(el.children).map(e=>[e.dataset.key,e]))
 for(let [i,r] of items.entries()){
   let n=nodes.get(r.mint)
   if(!n){n=document.createElement('div');n.dataset.key=r.mint;n.className='listing';if(ts()-r.noted<3)n.classList.add('newRow')}
   if(el.children[i]!==n)el.insertBefore(n,el.children[i]||null)
   n.classList.toggle('chosen',data.active===r.mint)
   const key=[r.symbol,r.pending,r.quoteSymbol,r.cap,r.volume,r.image,r.source,r.bps,fresh(r),r.pot?.toFixed(3),r.funded?.toFixed(3),data.pins.includes(r.mint),r.created,ts()-r.created<3600,r.unregistered,cfg.threshold,id==="launches"?"":rankKey(r)].join('|')
   n.classList.toggle('warm',id==='launches'&&fresh(r)&&r.pot>=4&&r.pot<5)
   if(n.drawKey!==key){
     const f=n.contains(document.activeElement)?document.activeElement.className:''
     const tmp=document.createElement('template')
     tmp.innerHTML=listing(r,id==='launches')
     if(n.firstElementChild?.matches('button.go')&&tmp.content.firstElementChild?.matches('button.go')){
       const go=n.firstElementChild,src=tmp.content.firstElementChild
       go.title=src.title
       if(go.firstElementChild?.classList.contains('pic')&&go.firstElementChild.dataset.src===src.firstElementChild.dataset.src&&go.firstElementChild.textContent===src.firstElementChild.textContent)src.firstElementChild.replaceWith(go.firstElementChild)
       go.replaceChildren(...src.childNodes)
       if(n.lastElementChild.getAttribute('aria-pressed')!==tmp.content.lastElementChild.getAttribute('aria-pressed'))n.lastElementChild.replaceWith(tmp.content.lastElementChild)
     }else n.replaceChildren(tmp.content)
     n.drawKey=key
     if(f)n.querySelector(f==='go'?'.go':'.star')?.focus({preventScroll:true})
   }
 }
}
// Keep a row under the pointer during a click. Idle hovering must never stop live re-ranking.
function freezePots(){hoverOrder=Array.from($('pots').children,n=>n.dataset.key)}
$('pots').onpointerdown=freezePots
for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,()=>{hoverOrder=null})
function jumpToPots(filter){
 if(filter==='small'){smallMode='hit';all('[data-small]').forEach(b=>b.classList.toggle('on',b.dataset.small==='hit'))}
 if(view!=='radar'||location.hash==='#new'){history.replaceState(null,'','#radar');tab()}
 column('pots');filters={};$('filter').classList.remove('on')
 document.querySelector('[data-seg="'+filter+'"]').click()
}
$('nearNum').onclick=()=>{jumpToPots('profit');filters.quality='near';drawLists()}
$('nearNum').title='View pots approaching $5 from $4'
$('hitNum').onclick=()=>jumpToPots('hit')
$('edgeNum').onclick=()=>{jumpToPots('profit');filters.quality='positive';drawLists()}
$('filterInfo').onclick=()=>$('filter').click()
$('sort').onchange=()=>{hoverOrder=null;$('pots').scrollTop=0;drawLists()}
function drawLists(){
 const newest=(frozen||data.newest).map(m=>index.get(m)).filter(Boolean)
 const launches=newest.filter(r=>mode==='all'||(mode==='close'?fresh(r)&&r.pot>=4&&r.pot<5:mode==='rewards'?[ 'transfer-tax','trading-fees'].includes(r.source):!['transfer-tax','trading-fees'].includes(r.source)))
 const top=launches[0]
 const scrolled=$('launches').scrollTop>60
 if(!frozen&&top&&lastTop&&top.mint!==lastTop&&top.noted>=highlight&&scrolled)unseen++
 if(!scrolled)unseen=0
 if(top)lastTop=top.mint
 $('backTop').hidden=!unseen
 if(unseen)text('backTop','↑ '+unseen+' new')
 rows('launches',launches,loading(data.newest.length?'No launches match':'Listening for launches',mode==='close'?'Recent launches appear here from $4 to just under $5.':'Stonk.fun · Solana','rocket'))
 let pots=data.section.map(m=>index.get(m)).filter(r=>r&&fresh(r))
 const active=pots.length,nearCount=pots.filter(r=>r.pot>=4&&r.pot<5).length,hitCount=pots.filter(fundedTarget).length
 renderRanking(pots)
 const ok=data.stream||ts()-(data.live.recent||0)<10
 const live=ok&&ts()-lastMsg<10
 $('status').classList.toggle('wait',!live||!active)
 text('connection',live?active?'Live':'Syncing':lastMsg?'Delayed':'Connecting')
 batch('scope',`<b>${active}</b> pots`)
 batch('nearNum',`<b class="lime">${nearCount}</b> near $5`);batch('hitNum',`<b>${hitCount}</b> funded`)
 text('freshness',active?'Last read '+local(Math.max(...data.rows.map(r=>r.at||0))):'Waiting for vaults')
 text('wire',live?data.stream?'Solana stream':'Stonk.fun polling':'Launch feed delayed')
 text('feeds',`${active} fresh pots out of ${data.section.length} trading-fee candidates. We prioritize new launches, pins and recent volume. Other tokens may require a mint search. Launch detection uses ${data.stream?'a Solana stream plus Stonk.fun polling':'Stonk.fun polling while the stream reconnects'}.`)
 const warning=data.elsewhere?'Another tab is using a wallet. Manage the selection there.':!lastMsg?'':!live?'Launch feed delayed. Only fresh vault data is ranked.':!active&&ts()-lastMsg<10&&ts()-highlight>16?'Waiting for fresh balance data. Pot alerts are paused.':data.live?.quotePaused?'SOL quotes delayed. Pool estimates only. Auto-buy is paused.':''
 text('warning',warning);$('warning').hidden=!warning
 text('trigger',cfg.mode==='off'?'Alerts off':cfg.mode==='positive'?'Net positive':'Alert at $'+cfg.threshold)
 $('pinNum').hidden=!data.pins.length;text('pinNum',data.pins.length)
 if(view==='stars')rows('wideRows',data.pins.map(m=>index.get(m)).filter(Boolean),loading('Your watchlist is empty','Star a launch or reward pot to prioritize it here.','star'))
 if(view==='activity')showActivity()
}
function drawDetail(){
 let r=index.get(data.active)
 $('noFocus').hidden=!!r;$('detail').hidden=!r
 if(!r)return
 if(priorMint!==r.mint){dirty=false;clearTimeout(editTimer);$('focus').querySelector('.scrollbox').scrollTop=0;priorMint=r.mint}
 let ok=fresh(r),sym=esc(r.quoteSymbol||'Quote'),name=esc(r.symbol)
 const outs=`<a class="icon" href="https://stonkfun.xyz/token/${r.mint}" title="View on Stonk.fun" aria-label="View on Stonk.fun" target="_blank" rel="noreferrer">${icon('out')}</a>`
 batch('tokenBar',`${picture(r,'big')}<div class="coin"><div class="sym"><span class="trunc" title="${esc(r.name)}">${name}</span></div><div class="meta"><button class="copy" data-copy="${r.mint}">${short(r.mint)} ${icon('copy')}</button><i></i>${tier(r)}</div></div><div class="row">${star(r.mint)}${outs}</div>`)
 $('stonk').href='https://stonkfun.xyz/token/'+r.mint
 text('myLabel',r.symbol+' balance')
 $('calculator').hidden=!fee(r)
 $('manual').href=$('stonk').href
 $('orderActions').hidden=!fee(r)
 const a=ok&&!dirty&&ts()-state.asOf<12&&validAges(state)?state.calc:null
 drawVerdict(r,a)
 $('held').disabled=!!(data.connected||data.elsewhere)
 text('heldLabel',data.connected?'Wallet balance':'Already held')
 if(!dirty){
   if(document.activeElement!==$('buy'))$('buy').value=cfg.buy
   if(document.activeElement!==$('held')||data.connected)$('held').value=data.connected?finite(state.connectedUsd)?state.connectedUsd.toFixed(2):'':cfg.held
   $('held').placeholder=data.connected?'Reading…':'0'
 }
 for(let n of all('[data-buy]'))n.classList.toggle('on',+n.dataset.buy===+ $('buy').value)
 drawSimulator(r,a)
 if(detail==='flow')showHistory(r)
}

const tx=(sig,link='')=>sig?`<a href="https://solscan.io/tx/${esc(sig)}" target="_blank" rel="noreferrer" aria-label="View transaction on Solscan" title="View transaction on Solscan">${link}${icon('out')}</a>`:''
function showActivity(){
 let items=data.moves.filter(e=>activity==='flow'?['in','out'].includes(e.kind):e.kind===activity)
 if(activity==='launch')items=data.newest.map(m=>index.get(m)).filter(Boolean).map(r=>({...r,kind:'launch',sig:r.signature,at:r.created}))
 if(activity==='paid')items=data.rows.filter(r=>r.lastPayout).sort((a,b)=>b.lastPayout-a.lastPayout).map(r=>({...r,kind:'paid',sig:r.payoutSig,at:r.lastPayout}))
 const desc={in:'Vault inflow',out:'Vault outflow',paid:'Last holder payout',launch:'New launch'}
 batch('wideRows',items.map(e=>{
   let r=index.get(e.mint)||e,inc=e.kind==='in',out=e.kind==='out'
   return `<div class="trace"><button class="grow" data-go="${r.mint}">${picture(r,'tiny')}<span class="coin"><span class="sym"><span class="trunc">${esc(e.symbol)}</span><span class="age">${short(r.mint)}</span></span><span class="meta">${activity==='flow'?desc[e.kind]:activity==='paid'?'Paid':'Launched'} · ${age(e.at)} ago</span></span></button><div class="rightnums ${inc?'good':out?'iris':''}"><b>${inc||out?(inc?'+':'−')+esc(inUSDC(e.usd,r)):activity==='paid'?(e.payoutUsd&&r.usdcUsd>0?'≈ '+esc(inUSDC(e.payoutUsd,r)):'View history →'):local(e.at)}</b><small>${inc||out?qty(e.amount)+' ':activity==='paid'?local(e.at)+' · ':''}${esc(e.quoteSymbol)}</small></div>${tx(e.sig)}</div>`
 }).join('')||loading('Listening for vault changes','Balance changes appear here from the moment the scanner starts.','pulse'))
}
function render(){
 if(view==='simulation')return
 drawLists();drawDetail();window.drawGuide?.()
 if($('log').open)showLog()
}
let detailFrom='pots'
function tab(){
 const hash=location.hash.slice(1)
 view=['stars','activity','simulation'].includes(hash)?hash:'radar'
 const virtual=view==='simulation'
 document.body.classList.toggle('inSim',virtual)
 if(virtual&&$('toast').dataset.kind==='restored')$('toast').hidden=true
 $('board').hidden=virtual;$('simulation').hidden=!virtual
 document.title=virtual?'Simulation · StonkRadar':'StonkRadar · Reward scanner'
 window.srSimulator?.setActive(virtual)
 $('board').dataset.view=view
 for(let a of all('[data-tab]'))a.setAttribute('aria-current',a.dataset.tab===view?'page':'false')
 $('activityFilter').hidden=view!=='activity';text('wideTitle',view==='stars'?'Watchlist':'Activity')
 text('wideAction',view==='stars'?'Find token':'Alert history')
 column(hash==='new'?'new':'pots');$('wideRows').scrollTop=0;render()
}
function column(which){
 if(which!=='focus')detailFrom=which
 if(which==='focus'&&mobile!=='focus')detailFrom=mobile
 if(view!=='radar')detailFrom='pots'
 mobile=which
 const col=which==='focus'?detailFrom:which
 const board=$('board')
 board.dataset.mobile=which;board.dataset.list=col
 const section=view==='radar'&&col==='new'?'new':view
 text('backLabel',({radar:'Reward radar',new:'New launches',stars:'Watchlist',activity:'Activity'})[section])
 for(const n of all('[data-column]')){
   n.classList.toggle('on',n.dataset.column===col)
   n.setAttribute('aria-pressed',String(n.dataset.column===col))
 }
 for(const n of all('[data-jump]'))n.setAttribute('aria-current',n.dataset.jump===section?'page':'false')
}
$('goBack').onclick=()=>column(detailFrom)
for(const n of all('[data-jump],[data-tab],.logo'))n.addEventListener('click',()=>{if(location.hash===n.hash)tab()})
function subtab(which){
 detail=which;$('reward').hidden=which!=='calc';$('history').hidden=which!=='flow'
 all('[data-detail]').forEach(n=>n.classList.toggle('on',n.dataset.detail===which));drawDetail()
}
function choose(sel,key,fn){
 for(let n of all(sel))n.onclick=()=>{all(sel).forEach(x=>x.classList.toggle('on',x===n));fn(n.dataset[key])}
}
choose('[data-small]','small',s=>{smallMode=s;hoverOrder=null;$('pots').scrollTop=0;drawLists()})
choose('[data-seg]','seg',s=>{
 if(s==='small'&&seg!==s){
   smallMode=+$('qtyEarly').textContent&&!+$('qtyFundedSmall').textContent?'early':'hit'
   all('[data-small]').forEach(n=>n.classList.toggle('on',n.dataset.small===smallMode))
 }
 if(seg!==s&&filters.quality==='near')delete filters.quality;seg=s;hoverOrder=null;$('pots').scrollTop=0;drawLists()})
choose('[data-mode]','mode',s=>{mode=s;$('launches').scrollTop=0;drawLists()})
choose('[data-act]','act',s=>{activity=s;$('wideRows').scrollTop=0;showActivity()})
choose('[data-detail]','detail',subtab);choose('[data-column]','column',c=>{history.replaceState(null,'',c==='new'?'#new':'#radar');column(c)})
$('backTop').onclick=()=>{$('launches').scrollTop=0;unseen=0;$('backTop').hidden=true}
$('launches').addEventListener('scroll',()=>{if($('launches').scrollTop<12){unseen=0;$('backTop').hidden=true}},{passive:true})
$('pause').onclick=()=>{
 frozen=frozen?null:[...data.newest]
 $('pause').classList.toggle('on',!!frozen)
 $('pause').innerHTML=icon(frozen?'play':'pause')
 $('pause').title=frozen?'Resume launch list':'Pause launch list'
 $('pause').setAttribute('aria-label',$('pause').title)
 toast(frozen?'Launch list paused':'Launch list resumed','Vault monitoring stays on.');drawLists()
}
$('status').onclick=$('wire').onclick=()=>$('about').showModal()
$('theme').onclick=()=>{let light=document.documentElement.classList.toggle('light');$('theme').innerHTML=icon(light?'moon':'sun')}
$('filter').onclick=()=>{for(let id of ['bps','stage','age','maxCap','maxHolders','quality'])$(id).value=filters[id]||'';$('filters').showModal()}
$('filterForm').onsubmit=e=>{e.preventDefault();let f={};for(let id of ['bps','stage','age','maxCap','maxHolders','quality'])if($(id).value)f[id]=$(id).value
 filters=f;$('filters').close();$('filter').classList.toggle('on',!!Object.keys(f).length);hoverOrder=null;$('pots').scrollTop=0;drawLists()}
$('resetFilters').onclick=()=>{$('filterForm').reset();$('filterForm').requestSubmit()}
function hits(){
 const raw=$('query').value.trim(),q=raw.toLowerCase()
 let matches=data.rows.filter(r=>[r.symbol,r.name,r.mint].some(s=>s?.toLowerCase().includes(q)))
 matches.sort((a,b)=>Number(b.symbol.toLowerCase()===q)-Number(a.symbol.toLowerCase()===q))
 const mint=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw)
 batch('matches',matches.slice(0,30).map(r=>`<button class="hit" data-go="${r.mint}">${picture(r,'tiny')}<span class="coin"><span class="sym trunc">${esc(r.symbol)} ${tier(r)}</span><span class="meta">${esc(r.quoteSymbol)} · ${short(r.mint)}</span></span><b>${fresh(r)?usd(r.pot):compact(r.cap)}</b></button>`).join('')||(mint?`<button class="hit" data-go="${raw}">Look up ${short(raw)} on Stonk.fun ${icon('right')}</button>`:loading('No matching tokens','Paste a full mint to look up an older launch.','search')))
}
$('search').onclick=()=>{$('query').value='';hits();$('finder').showModal();$('query').focus()}
$('query').oninput=hits
$('searchForm').onsubmit=e=>{e.preventDefault();$('matches').querySelector('[data-go]')?.click()}
document.addEventListener('keydown',e=>{if(view!=='simulation'&&!document.querySelector('dialog[open]')&&!e.target.matches('input,select')&&e.key==='/'){e.preventDefault();$('search').click()}})
async function selectMint(m,fromAlert=false){

 try{
  clearTimeout(editTimer);dirty=false
  if(!index.has(m))toast('Looking up mint…',short(m))
  await post('select',{mint:m})
  for(let d of all('dialog[open]'))d.close()
  if(!fromAlert&&view==='activity'&&activity!=='launch')subtab('flow');else subtab('calc')
  column('focus');$('focus').querySelector('.scrollbox').scrollTop=0
 }catch(e){$('finder').close();toast('Could not open this token',e.message)}
}
document.addEventListener('click',async e=>{
 const t=e.target.closest('[data-go],[data-pin],[data-copy]')
 if(!t)return
 if(t.dataset.copy)return copyValue(t.dataset.copy)
 if(t.dataset.go)return t.closest('#alertRows,#flashStack')?openAlert(t.dataset.go):selectMint(t.dataset.go)
 try{let res=await post('pin',{mint:t.dataset.pin});data.pins=res.pins;render()}catch(err){toast('Watchlist unchanged',err.message)}
})
function showLog(){
 let html=data.alerts.map(e=>`<button class="hit" data-go="${e.mint}">${picture(index.get(e.mint)||e,'tiny')}<span class="coin"><span class="sym trunc">${esc(e.symbol)} · ${esc(alertText(e)[0])}</span><span class="meta">${local(e.at)} · ${short(e.mint)}</span></span><b class="lime">${e.kind==='launch'?'New':e.kind==='paid'?'Paid':usd(e.pot)}</b></button>`).join('')
 batch('alertRows',html||loading('No alerts yet','New crossings and enabled launch alerts appear here.','bell'))
}
function alertText(e){
 const [title,meaning]=eventNotice(e)
 return [title,`${e.symbol} · ${short(e.mint)}${e.kind==='launch'||e.kind==='paid'?'':' · '+usd(e.pot)+' pot'} · ${meaning}${finite(e.net)?' '+signed(e.net)+' net':''}`]
}
$('alerts').onclick=()=>{showLog();$('alertDot').hidden=true;$('log').showModal()}
$('adjust').onclick=()=>{$('log').close();$('settings').click()}
$('wideAction').onclick=()=>$(view==='stars'?'search':'alerts').click()
$('test').onclick=$('alertTest').onclick=e=>{
 const d=e.currentTarget.closest('dialog');d.close()
 const r=index.get(data.active)
 if(r)deliver('Test alert · '+r.symbol,'Opens the selected token · '+short(r.mint),true,{...r,at:ts(),kind:'near'})
 else deliver('StonkRadar · Test alert','Select any token to try a clickable alert.',true)
}
async function applyAmounts(){
 clearTimeout(editTimer)
 if(!$('amountForm').checkValidity())return
 const fields={buy:Number($('buy').value)}
 if(!$('held').disabled)fields.held=Number($('held').value)
 try{cfg=await post('settings',fields);state={};dirty=false;render()}catch(e){dirty=false;toast('Could not update amounts',e.message)}
}
$('amountForm').onsubmit=e=>{e.preventDefault();applyAmounts()}
$('amountForm').oninput=()=>{dirty=true;clearTimeout(editTimer);editTimer=setTimeout(applyAmounts,380);drawDetail()}
for(let b of all('[data-buy]'))b.onclick=()=>{$('buy').value=b.dataset.buy;dirty=true;applyAmounts()}
function openFeed(){
 stream=new EventSource('/api/live?'+client)
 stream.onmessage=e=>{
   const d=JSON.parse(e.data)
   if(!lastMsg)highlight=Math.floor(ts())
   data=d;lastMsg=ts();state=d.state;cfg=d.settings
   index=new Map(d.rows.map(r=>[r.mint,r]))
   const a=d.alerts[0]
   if(a&&lastAlert!==null&&a.id>lastAlert&&ts()-a.at<12){
     let batch=d.alerts.filter(x=>x.id>lastAlert&&ts()-x.at<12)
     if(view!=='simulation')for(let item of batch.slice(0,3).reverse())deliver(...alertText(item),false,item)
     if(!document.getElementById('log').open)$('alertDot').hidden=false
   }
   lastAlert=a?.id||0
   window.renderWallet?.(d);render();window.botPanel?.tick(d.bot)
 }
 stream.onerror=()=>{text('connection','Reconnecting');$('status').classList.add('wait');window.botPanel?.lostFeed()}
}
window.addEventListener('pagehide',()=>{stream.close();lastMsg=0})
window.addEventListener('pageshow',e=>{if(e.persisted)openFeed()})
window.addEventListener('hashchange',tab)
setInterval(()=>{
 for(let e of all('[data-time]')){let v=age(+e.dataset.time);if(v!==e.textContent)e.textContent=v;e.classList.toggle('fast',ts()-e.dataset.time<300)}
 if(ts()-lastMsg>2)render()
},1000)
tab();openFeed()
