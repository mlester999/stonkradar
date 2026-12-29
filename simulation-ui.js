'use strict'
;(()=>{
 const {script,example,names,minutes,PaperSession}=StonkSimulation
 const page=$('simulation'),paper=$('simSettings'),arena=$('simArena')
 const kite=`<svg class="kite" viewBox="0 0 48 48" aria-hidden="true">
   <rect width="48" height="48" rx="13" fill="#30284d"/>
   <path d="M9 16 31 6l7 17-21 10Z" fill="#b9a4ff"/>
   <path d="m31 6-14 27-8-17Z" fill="#e2fc6c"/><path d="m9 16 29 7-21 10Z" fill="#7466ef"/>
   <path d="m9 16 15 3.7L17 33Z" fill="#fbffea"/><path d="M17 33c-1 7 8 0 9 5 .5 3-2 3-4 4" fill="none" stroke="#e2fc6c" stroke-linecap="round" stroke-width="1.75"/>
 </svg>`
 let movePct,active=false,live=false,historical=false,playing=true,name='paid',elapsed=0,speed=1,last=0,raf=0,rendered=-1
 let session=new PaperSession(),cycle=0,poll=0,request=null,unavailable=false,paused=false,focus='',frame=null,phase=''
 const money=n=>finite(n)?dollars(n):'—'
 const balance=n=>finite(n)?n.toLocaleString('en-US',{maximumFractionDigits:5}):'—'
 const tokens=n=>n>=1e6?(n/1e6).toFixed(2).replace(/\.?0+$/,'')+'M':n>=1e3?(n/1e3).toFixed(2)+'K':qty(n)
 const tone=(id,n)=>{const el=$(id);el.classList.toggle('good',n>0);el.classList.toggle('bad',n<0)}
 function clock(t){return new Date(t*1000).toLocaleTimeString('en-GB',{hour12:false})}
 function plot(f){
   const samples=f.points
   const width=Math.max(120,$('simPlot').clientWidth),height=Math.max(48,$('simPlot').clientHeight)
   if(!samples.length){batch('simPlot','<div class="simEmpty">Waiting for a fresh price</div>');return}
   const max=Math.max(7.5,...samples.map(v=>v[1]*1.16))
   const end=samples.at(-1)[0],start=live?Math.min(end-20,samples[0][0]):-14
   const x=t=>Math.round(3+(t-start)/(end-start)*(width-43))
   const y=v=>Math.round(height-9-v/max*(height-17))
   const line=samples.map(([t,v],i)=>(i?'H'+x(t)+'V':'M'+x(t)+' ')+y(v)).join('')
   const lastX=x(end),lastY=y(samples.at(-1)[1]),threshold=y(5)
   const color=f.paid?'var(--iris)':f.funded>=5?'var(--good)':'var(--accent)'
   batch('simPlot',`<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" fill="none">
     <defs><linearGradient id="potFill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${color}" stop-opacity=".19"/><stop offset="1" stop-color="${color}" stop-opacity=".005"/></linearGradient></defs>
     ${[.23,.48,.73,.98].map(k=>'<path d="M2 '+Math.round(k*(height-8))+'H'+(width-31)+'" stroke="var(--line)" stroke-dasharray="2 5"/>').join('')}
     <path d="${line} V${height} H${x(samples[0][0])} Z" fill="url(#potFill)"/>
     <path d="M1 ${threshold} H${width-29}" stroke="var(--sub)" stroke-dasharray="4 5"/>
     <text x="${width-1}" y="${threshold+4}" text-anchor="end" fill="var(--muted)">$5</text>
     <path d="${line}" stroke="${color}" stroke-width="2.4" stroke-linejoin="round"/>
     <circle cx="${lastX}" cy="${lastY}" r="8" fill="${color}" opacity=".18"/><circle cx="${lastX}" cy="${lastY}" r="4" fill="${color}"/>
   </svg>`)
 }
 // Pointer movement is visual only. It never dispatches a browser input event.
 function aim(f,force=false){
   const cursor=$('simCursor'),key=live&&f.step.stage===0&&!f.step.label?
     ['coin','funded','chart','estimate'][Math.floor(f.time/3)%4]:f.step.target
   cursor.hidden=live&&!f.coin
   if(cursor.hidden||(!force&&focus===key))return
   focus=key
   const a=arena.getBoundingClientRect(),b=arena.querySelector('[data-aim="'+key+'"]').getBoundingClientRect()
   const [u,v]=({coin:[.77,.72],funded:[.95,.75],chart:[.61,.36],estimate:[.78,.72],
     buy:[.81,.76],reward:[.81,.76],sell:[.71,.76]})[key]
   let x=Math.round(b.left-a.left+b.width*u),y=Math.round(b.top-a.top+b.height*v)
   const flip=x>a.width-81,up=y>a.height-48
   cursor.classList.toggle('flip',flip)
   cursor.classList.toggle('above',up)
   cursor.style.transform='translate3d('+x+'px,'+y+'px,0)'
   if(!force&&!matchMedia('(prefers-reduced-motion:reduce)').matches)
     cursor.firstElementChild.animate([{scale:1},{scale:.65},{scale:1}],{duration:340,delay:400})
 }
 function writeLog(f){
   const entries=f.log.slice(0,6)
   const rows=entries.map(e=>{
     const when=live?clock(e.at):minutes(e.time)
     const tag=live?'div':'button'
     return `<${tag} class="simEntry" ${live?'':'data-seek="'+e.at+'" title="Jump to this step"'}>
       <time>${when}</time><span>${esc(e.label)}</span><b class="${e.tone}">${esc(e.value)}</b></${tag}>`
   })
   batch('simLog',rows.join('')||'<p class="paperQuiet">New $5 deposits will appear here, including those the bot skips.</p>')
 }
 function boardRows(){
   const nearby=session.near||[]
   text('testCount',session.watchCount+(session.watchCount===1?' vault':' vaults'))
   const locked=paused||unavailable||session.paused||session.position||session.checking||session.at<session.cooldown
   batch('watchRows',nearby.map(({row:r,status,net})=>{
     const cap=r.rank?.cap||r.cap
     return `<button type="button" data-inspect="${esc(r.mint)}" ${locked?'disabled':''} aria-pressed="${session.coin?.mint===r.mint}">
       ${picture(index.get(r.mint)||r,'tiny')}
       <span class="deskName"><strong>${esc(r.symbol)}</strong><small>${esc(short(r.mint))}</small></span>
       <span class="deskFacts"><strong>${compact(cap)} cap</strong><small>${finite(r.rank?.wallets)?r.rank.wallets+' eligible':'Checking holders'}</small></span>
       <span class="deskValue"><strong>${money(r.funded)}</strong><small>${status}</small></span>
       <span class="deskNet"><strong class="${net>0?'good':net<0?'bad':''}">${signed(net)}</strong><small>$25 net</small></span>
     </button>`
   }).join('')||'<p>Waiting for public vault balances…</p>')
 }
 function draw(f){
   frame=f
   const {wallet:w,coin:r,step:e}=f
   const offline=unavailable&&live&&!f.paused
   const title=paused&&live?'Test session paused':offline?'Market data interrupted':e.title
   const desc=paused&&live?'Market checks are paused. If a position is open, elapsed time still counts when you resume.':offline?'Retrying public reads. No new test trades until the data is current.':e.description
   const key=title+'|'+desc
   if(phase!==key){
     phase=key;text('botAction',title);text('botSays',desc)
     if(!matchMedia('(prefers-reduced-motion:reduce)').matches)page.querySelector('.simBot').animate(
       [{transform:'translateY(0)'},{transform:'translateY(-4px)'},{transform:'translateY(0)'}],{duration:380})
   }
   batch('testCoin',!live?kite:r?picture(index.get(r.mint)||r):icon('radar'))
   text('simCoin',!live?'KITE':r?.symbol||'Searching')
   const cap=live?StonkImpact.cap(r?.depth)??r?.rank?.cap??r?.cap:r?.cap
   text('simMeta',[live?(r?short(r.mint):'Public data'):'Example',finite(cap)?(live?compact(cap):usd(cap,0))+' cap':'',finite(f.holders)?f.holders+' eligible':''].filter(Boolean).join(' · '))
   text('simClock',f.remaining!=null?minutes(f.remaining):live?(f.time?clock(f.time):'—'):minutes(f.time))
   text('simClockLabel',f.remaining!=null?'Exit if unpaid':live?'Local time':'Example time')
   $('simClock').classList.toggle('gold',f.remaining!=null)
   text('simFunded',money(f.funded))
   text('simPhase',f.paid?'Payout seen':f.funded>=5?'$5 crossed':f.funded>=0?'Below $5':'Syncing')
   $('simPhase').className=f.paid?'iris':f.funded>=5?'good':''
   if(live&&f.funded>=5&&!f.bought)text('simPhase','Already funded')
   plot(f)
   const realized=finite(w.profit)&&f.sold,open=f.bought&&!f.sold
   const known=f.received||f.sold||f.paid||f.remaining===0
   text('simShareLabel',known?(live?'Assumed':'Reward'):'Est. reward')
   text('simCostLabel',realized?'Sale value':open?'Test buy':'Est. costs')
   const stale=live&&(paused||offline||Math.abs(ts()-f.time)>6)
   text('simShare',money(known?w.paid:stale?null:f.estimated))
   text('simCosts',money(realized?w.proceeds:open?f.spent??25:stale?null:f.costs))
   const valued=open&&!stale&&finite(f.mark)
   const result=realized?w.profit:open?valued?f.mark:null:stale?null:f.estimate
   text('simNetLabel',realized?'Closed net':valued?'Est. open P&L':open?'Position':live&&!finite(result)?'No quote':f.modeled?'Pool est.':'Est. net')
   text('simNet',open&&!valued?(f.paused||f.done?'Unsold':'Open'):signed(result))
   tone('simNet',result)
   $('simNet').classList.toggle('gold',open&&!valued)
   for(const [i,el] of all('.botPath>span').entries()){
     el.classList.toggle('done',i===0&&f.bought||i===1&&f.bought||i===2&&f.received||i===3&&f.sold)
     el.classList.toggle('current',e.stage===i)
     el.classList.toggle('missed',i===2&&e.stage>=3&&!f.received)
   }
   text('simSol',balance(w.sol)+' SOL')
   text('mobileSol','Test · '+balance(w.sol)+' SOL')
   text('simUsd',w.solUsd>0?'≈ '+money(w.sol*w.solUsd):'—')
   text('simHolding',w.qty?tokens(w.qty)+' '+r?.symbol:'None')
   text('simPaidLabel',w.reward>0?(live?'Assumed reward':'Reward'):w.forwarded>0?'Sent to test wallet':live?'Assumed reward':'Reward')
   text('simPaid',w.reward>0?money(w.reward)+' held':money(w.forwarded))
   window.srResults(f,stale)
   writeLog(f);aim(f)
   if(live){
     const p=session.policy
     text('paperStatus',(paused||f.paused?'Paused':unavailable?'Reconnecting':f.sold?'Sold':f.bought?'In trade':'Scanning')+' · '+compact(p.cap)+' max · '+(p.holders?p.holders+' holders · ':'')+(p.minCover===1?'Positive net':p.minCover+'× costs')+' · '+p.maxWaitSec/60+'m exit · '+(session.assume?'Assume share':'Assume miss'))
     batch('pauseTest',paused?icon('play')+'Resume':icon('pause')+'Pause')
     $('pauseTest').disabled=f.paused
     boardRows()
     batch('simTotals',[['Crossings',f.crossed],['Skipped',f.skipped],['Closed trades',f.closed],['Win rate',f.closed?(100*f.wins/f.closed).toFixed(1)+'%':'—']].map(([k,v])=>'<div><span>'+k+'</span><b>'+v+'</b></div>').join(''))
     return
   }
   const btn=$('simPlay'),action=playing?'Pause':'Play'
   btn.setAttribute('aria-label',action);btn.title=action
   batch('simPlay',icon(playing?'pause':'play'))
   $('simNext').disabled=f.done
   const seek=$('simSeek')
   seek.max=f.length;seek.value=f.at
   seek.style.setProperty('--progress',100*f.at/f.length+'%')
   seek.setAttribute('aria-valuetext',minutes(f.at)+' of '+minutes(f.length))
   text('simElapsed',minutes(f.at));text('simDuration',minutes(f.length))
 }
 function demo(){
   const f=example(name,elapsed,movePct)
   if(f.done)playing=false
   draw(f)
 }
 function animate(now){
   if(!active||live||document.hidden||!playing)return
   if(last)elapsed+=Math.min(.24,(now-last)/1000)*speed
   last=now
   if(Math.floor(elapsed*10)!==rendered){rendered=Math.floor(elapsed*10);demo()}
   if(playing)raf=requestAnimationFrame(animate)
 }
 function start(){
   cancelAnimationFrame(raf)
   last=0;rendered=-1;demo()
   if(active&&!document.hidden&&playing)raf=requestAnimationFrame(animate)
 }
 function seek(t,play=false){
   playing=play;elapsed=t;start()
 }
 $('scenario').innerHTML=Object.entries(names).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')
 $('scenario').onchange=e=>{name=e.target.value;movePct=undefined;seek(0,true)}
 function stress(pct){
   if(live||historical)return
   movePct=pct;demo()
 }
 $('stressSlider').oninput=e=>stress(+e.target.value)
 for(const b of all('[data-move]'))b.onclick=()=>stress(+b.dataset.move)
 $('resetMove').onclick=()=>stress(undefined)
 $('simReplay').onclick=()=>seek(0,true)
 $('simPlay').onclick=()=>seek(frame.done?0:elapsed,!playing)
 $('simSpeed').onclick=()=>{speed=({1:2,2:4,4:.5,.5:1})[speed];text('simSpeed',speed+'×')}
 $('simSeek').oninput=e=>seek(Number(e.target.value))
 $('simNext').onclick=()=>seek(frame.steps.find(e=>e.at>elapsed+.001)?.at??frame.length)
 $('simLog').addEventListener('click',ev=>{
   const el=ev.target.closest('[data-seek]')
   if(el&&!live)seek(+el.dataset.seek)
 })

 async function read(path,signal){
   const response=await fetch('/api/simulation'+path,{method:'GET',cache:'no-store',credentials:'omit',signal})
   if(!response.ok)throw Error('No price')
   return response.json()
 }
 async function sample(id){
   if(id!==cycle||!live||!active||document.hidden)return
   const controller=new AbortController()
   request=controller
   const timeout=setTimeout(()=>controller.abort(),12500)
   let check
   try{
     const tick=await read('',controller.signal)
     if(id!==cycle)return
     if(Math.abs(ts()-tick.at)>5)throw Error('Read expired')
     unavailable=false
     check=session.observe(tick)
     session.checking=!!check
     draw(session.screen())
     if(check){
       const proof=await read('/'+check.action+'/'+encodeURIComponent(check.ref),controller.signal)
       if(id!==cycle)return
       session.checking=false;session.result(check,proof,ts());draw(session.screen())
     }
   }catch{
     if(id!==cycle)return
     session.checking=false;session.clearBaseline()
     if(check)session.result(check,{error:'offline'},ts())
     unavailable=true;draw(session.screen())
   }finally{
     clearTimeout(timeout)
     if(id===cycle&&!session.paused)poll=setTimeout(()=>sample(id),unavailable?2500:1050)
   }
 }
 function halt(){
   cycle++;request?.abort();clearTimeout(poll);cancelAnimationFrame(raf);session.checking=false;session.clearBaseline()
 }
 function refresh(){
   halt()
   if(!active||document.hidden||historical)return
   if(live){
     draw(session.screen());if(!paused&&!session.paused)sample(cycle)
   }else start()
 }
 function mode(value){
   live=value==='market';historical=value==='study';focus='';phase=''
   for(const key of ['walk','market','study'])$(key+'Mode').setAttribute('aria-pressed',String(key===value))
   $('simPlayer').hidden=live||historical;paper.hidden=!live;$('simTotals').hidden=!live
   $('watchDesk').hidden=!live
   $('simResults').hidden=historical;$('simTrades').hidden=!live||!session.completed.length
   for(const el of all('.simGrid,.simNote'))el.hidden=historical
   $('simStudy').hidden=!historical
   if(historical){text('mobileSol','Public records');window.srStudy.open()}
   text('simLogHeading',live?'Test session':'Example')
   text('simIntro',historical?'Explore observed payout times and a real trade.':live?'Real market data, virtual trades. Keep this view open to monitor.':'Follow the bot through a $25 trade with virtual SOL.')
   notes();refresh()
 }
 function notes(){
   text('simNotes',live?
     'This tab checks public deposits and models a $25 buy from a two-way quote. A public payout cannot confirm your share. We use the entry estimate on one observed payout transfer or assume a miss, then quote the exact virtual position for sale. Quotes can differ from fills. Account setup, reward delivery, issuer checks and failed transaction costs aren’t simulated. The timer continues while away, but checks run only in this view.':
     'KITE, its payout time and prices are fictional. The $5 signal is a deposit, never a countdown. A real buy could miss the snapshot or lose money. The simulator never signs or sends orders.')
 }
 for(const key of ['walk','market','study'])$(key+'Mode').onclick=()=>mode(key)
 function toggleRules(open){
   $('paperForm').hidden=!open;$('paperRules').setAttribute('aria-expanded',String(open))
 }
 $('paperRules').onclick=()=>toggleRules($('paperForm').hidden)
 $('pauseTest').onclick=()=>{paused=!paused;refresh()}
 $('watchRows').onclick=ev=>{
   const target=ev.target.closest('[data-inspect]')
   if(!target||target.disabled||!live)return
   session.inspect(target.dataset.inspect)
   draw(session.screen())
   page.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
 }
 function clear(p,assume){
   session=new PaperSession(p,assume)
   paused=false;unavailable=false;toggleRules(false);refresh()
 }
 $('paperReset').onclick=()=>{
   const p=session.policy
   $('paperCap').value=p.cap;$('paperHolders').value=p.holders??''
   $('paperCover').value=p.minCover;$('paperWait').value=p.maxWaitSec
   $('paperReceipt').value=session.assume?'share':'miss'
   clear(p,session.assume)
 }
 $('paperForm').onsubmit=e=>{
   e.preventDefault()
   clear({cap:+$('paperCap').value,holders:+$('paperHolders').value||null,minCover:+$('paperCover').value,
     maxWaitSec:+$('paperWait').value},$('paperReceipt').value==='share')
 }
 const observer=new ResizeObserver(()=>{if(active&&!historical&&frame){plot(frame);aim(frame,true)}})
 observer.observe(arena)
 window.srSimulator={setActive(value){if(value===active)return;active=value;focus='';refresh()}}
 document.addEventListener('visibilitychange',refresh)
 window.addEventListener('pagehide',halt)
 window.addEventListener('pageshow',e=>{if(e.persisted)refresh()})
 notes();window.srSimulator.setActive(!page.hidden)
})()
