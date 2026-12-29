'use strict'
;(()=>{
const dialog=$('orderDialog')
let run=null,loadingId=0,preparing=false,mode='pair',pinnedMint='',sdkLoad
const number=(raw,decimals)=>{
 const value=String(raw).padStart(decimals+1,'0')
 const a=decimals?value.slice(0,-decimals):value
 const b=decimals?value.slice(-decimals).replace(/0+$/,''):''
 return a.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(b?'.'+b:'')
}
const sol=raw=>number(raw,9)+' SOL'
const rule=(k,v)=>`<div class="line"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`
const row=()=>index.get(data.active)
const latest=ms=>ts()-lastMsg<ms&&stream?.readyState===1
const seconds=r=>r.left+'s'
function orderHead(r){
 return `<div class="orderAsset">${picture(r)}<span class="coin"><span class="sym trunc">${esc(r.symbol)}<small>Solana mainnet</small></span><button class="copy" data-copy="${r.mint}">${esc(r.mint)} ${icon('copy')}</button></span></div>`
}
function safely(e){
 if(e?.code===4001||/reject|cancelled by user|declined|denied/i.test(e?.message||''))return 'Wallet approval declined. No new trade was authorized.'
 if(/fetch|offline|network|abort|timeout/i.test(e?.message||''))return 'The network did not respond in time. Review a fresh quote.'
 return typeof e?.message==='string'&&e.message.length<200?e.message:'This order could not be verified. Review a new quote.'
}
function sdk(){
 if(!sdkLoad)sdkLoad=new Promise((resolve,reject)=>{
   const tag=document.createElement('script')
   tag.src='/solana.js'
   tag.onload=()=>window.SRExecution?resolve(window.SRExecution):reject(Error('Could not start the local Solana tools.'))
   tag.onerror=()=>{sdkLoad=null;reject(Error('Local trading tools unavailable. Reopen the app.'))}
   document.head.append(tag)
 })
 return sdkLoad
}
function wallet(){return window.srWallet.current()}
function limits(){
 return {cap:filters.maxCap?+filters.maxCap:seg==='small'?5000:null,holders:filters.maxHolders?+filters.maxHolders:null}
}
function caps(v){
 return (v.cap?rule('Max market cap',usd(v.cap,0)):'')+(v.holders!=null?rule('Max eligible holders',String(v.holders)):'')
}
function allow(r,kind,w){
 if(!r||!fee(r))return 'Choose a trading-fee reward coin first.'
 if(!w&&kind!=='sell'&&fundedTarget(r))return 'Already at $5. For a new buy, look under Low cap → Awaiting deposit. Connect only when you are ready.'
 if(!w)return 'Connect a wallet to review your own balances. Connecting alone cannot trade.'
 if(!w.canSign)return 'This wallet supports balances only here. Choose a wallet with Solana transaction signing.'
 if(!latest(6)||!fresh(r)||ts()-r.at>=6||!r.solUsd)return 'Waiting for current SOL and vault prices.'
 if(!r.registry||r.unregistered||!r.vault)return 'The reward vault has not been verified. Pending fees cannot trigger a buy.'
 if(kind!=='sell'){
   if(data.live?.quotePaused)return 'SOL quotes are delayed. Wait for both swap routes to refresh.'
   if(r.funded>=5)return 'Already at $5. Auto-buy needs a new crossing. Wait until this vault resets.'
   if(![r.solPriceSlot,r.assetPriceSlot].every(n=>Number.isSafeInteger(n)&&Math.abs(r.slot-n)<=95))return 'A recent market price is required for buying. Refreshing…'
   const q=currentRank(r)
   if(!q?.quoted||!q.confirmed||!q.eligible||!(q.wallets>0)||!finite(q.gain)||q.gain<=0)
     return 'A current two-way $25 quote and qualifying holder balances are required.'
   const l=limits()
   if(l.cap&&q.cap>l.cap||l.holders!=null&&q.wallets>l.holders)return 'Outside your market cap or holder limit.'
 }
 if(kind==='sell'&&state.connectedTokens===0)return 'You have no holdings of this coin to sell.'
 return ''
}
function checkForm(){
 if(!dialog.open||preparing||run)return
 const r=row()
 if(!r||r.mint!==pinnedMint){dialog.close();return}
 const w=wallet(),why=allow(r,mode,w)
 const labels={pair:'Review buy + sell',buy:'Review $25 buy',sell:'Review full sale'}
 let status=''
 if(mode!=='sell'){
   const s=currentRank(r)
   status=rule('In the vault',r.unregistered?'Unverified':fresh(r)?dollars(r.funded):'Checking')
     +rule('Estimated net on $25 now',s?.quoted?signed(s.net):'Checking')
     +rule('Estimated break-even pot',s?.quoted?dollars(s.required):'Checking')+caps(limits())
 }else status=rule('Estimated holdings',qty(state.connectedTokens)+' '+r.symbol)
 batch('orderFacts',status)
 text('formCheck',why||'')
 $('formCheck').hidden=!why
 if($('prepareOrder')){
   $('prepareOrder').disabled=!!(w&&why)||data.elsewhere
   text('prepareOrder',!w?'Connect wallet':labels[mode])
 }
}
function form(){
 const r=row()
 if(!r||!fee(r)){toast('Choose a reward coin','Select a trading-fee coin to review a one-time order.');return}
 pinnedMint=r.mint
 text('orderTitle','One-time auto trade')
 text('orderMessage','')
 const buying=mode!=='sell',selling=mode!=='buy'
 $('orderBody').innerHTML=orderHead(r)+`
 <div class="filterbar orderMode">${[['pair','Buy + sell'],['buy','Buy only'],['sell','Sell holdings']].map(([k,title])=>`<button data-order-mode="${k}" class="${k===mode?'on':''}" aria-pressed="${k===mode}">${title}</button>`).join('')}</div>
 <div id="orderFacts"></div>
 <div class="orderSteps">
 ${buying?`<div>${icon('target')}<span><b>Buy once · $25 in SOL</b>Only if a confirmed deposit takes this vault from below $5 to $5 or more and the funded reward still beats costs. The snapshot can already be over.</span></div>`:''}
 ${selling?`<div>${icon('paid')}<span><b>Sell 100% of ${esc(r.symbol)} for SOL</b>Wait for a verified ${esc(r.quoteSymbol)} reward in your wallet. Sell all approved ${esc(r.symbol)}, including earlier holdings. Keep the reward.</span></div>`:''}
 <div>${icon('clock')}<span><b>Up to 55 seconds from review</b>Keep this tab open. Solana can expire a swap earlier. This limit does not predict a payout. Price changes, a missed payout or expiry can leave you holding the coin.</span></div></div>
 <p class="fine">Review shares your public address with Solana and Jupiter for quotes and an unsigned simulation. The app never asks for private keys. No subscription or ongoing spending permission.</p>
 <div id="formCheck" class="orderWarn" role="status" hidden></div>`
 $('orderControls').innerHTML='<button class="plain" id="exitOrder">Close</button><button class="primary" id="prepareOrder">Review</button>'
 checkForm()
 if(!dialog.open){dialog.showModal();checkForm()}
 dialog.scrollTop=0
}
function listen(vault,feed){
 // Polling confirmed signatures backs up the low-latency log feed.
 const ws=new WebSocket('wss://api.mainnet-beta.solana.com')
 let sub
 ws.onopen=()=>ws.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'logsSubscribe',params:[{mentions:[vault]},{commitment:'confirmed'}]}))
 ws.onmessage=e=>{
  try{
   const msg=JSON.parse(e.data)
   if(msg.id===1)sub=msg.result
   if(msg.method!=='logsNotification'||!Number.isInteger(sub)||msg.params?.subscription!==sub)return
   const {value,context}=msg.params.result
   if(!value.err&&value.logs?.some(x=>['PayHolders','ClaimCurve','ClaimCpmm'].some(t=>x==='Program log: Instruction: '+t)))feed(value.signature,context.slot)
  }catch{}
 }
 return ws
}
function env(r,w,lib){
 const owner=w.owner,mint=r.mint
 const same=p=>wallet()?.owner===owner&&data.active===mint&&row()?.vault===r.vault&&row()?.quoteMint===r.quoteMint&&row()?.status===r.status&&
  row()?.registry===r.registry&&cfg.route===p.route&&cfg.extra===p.extra
 return {
   sdk:lib,same,online:()=>latest(6),row,listen,notify,error:safely,
   sign:(...x)=>window.srWallet.signOnly(...x),
   rpc:async(method,...params)=>{
     if(wallet()?.owner!==owner||data.active!==mint)throw Error('Wallet or market changed.')
     const answer=await post('order-rpc',{owner,mint,method,params})
     return answer.result
   }
 }
}
async function prepare(){
 if(!dialog.open||preparing||run)return
 const r=row(),w=wallet()
 if(!w){dialog.close();$('connect').click();return}
 const why=allow(r,mode,w)
 if(why){checkForm();return}
 const id=++loadingId,settings={route:cfg.route,extra:cfg.extra},bounds=limits()
 preparing=true
 text('orderTitle','Checking your trade')
 $('orderBody').innerHTML=orderHead(r)+`<div class="blank">${icon('pulse')}<b>Checking both SOL routes</b>Reading token balances and simulating before approval…</div>`
 text('orderMessage','')
 $('orderControls').innerHTML='<button class="plain" id="exitOrder">Cancel</button>'
 try{
   const lib=await sdk()
   if(loadingId!==id)return
   const context=env(r,w,lib)
   const plan=await lib.prepare({r:{...r,swapPool:state.swapPool},owner:w.owner,mode,rpc:context.rpc,...settings})
   if(loadingId!==id||!dialog.open)return
   if(!context.same(plan)||Date.now()>=plan.expires-8000)throw Error('The selected coin, quote or wallet changed. Review again.')
   const reason=allow(row(),mode,wallet())
   if(reason)throw Error(reason)
   preparing=false
   run=new StonkRun(plan,bounds,context)
   review(run)
 }catch(e){
   if(id!==loadingId)return
   preparing=false;run=null;form();text('orderMessage',safely(e))
 }
}
function review(order){
 const p=order.plan,r=p.r,hasBuy=p.mode!=='sell',hasSell=p.mode!=='buy'
 const cap=hasBuy?caps(order.limits):''
 const qtyOf=x=>number(x,p.ctx.baseDecimals)+' '+r.symbol
 const expiry=`<div class="between countdown"><span>${icon('clock')} Order time limit</span><strong id="orderCountdown">${seconds(order)}</strong></div>`
 const route=[...(p.entry?.routes||[]),p.ctx.cp?'Raydium CP':'Raydium Launchlab',...p.sale.routes.slice(1)]
 text('orderTitle','Review before signing')
 $('orderBody').innerHTML=orderHead(r)+expiry+rule('Wallet',short(p.owner))+
  (hasBuy?rule('One buy · $25 at review',sol(p.lamports))+rule('Exact coin amount',qtyOf(p.amount))+
  rule('Trigger','New $5 crossing + positive net')+cap:'')+
  (hasSell?rule('Sell all after reward',qtyOf(p.sale.amount))+rule('Minimum proceeds',sol(p.sale.minimum))+rule('Kept in your wallet',r.quoteSymbol+' reward'):'')+
  rule(hasBuy?'Buy account funding':'Sell account funding',p.setup.toFixed(9)+' SOL')+
  (p.exitReserve?rule('USDC account for sale',p.exitReserve.toFixed(9)+' SOL'):'')+
  rule('Network fee allowance','0.000015 SOL per swap')+
  `<div class="orderWarn">${hasBuy?`<b>Conservative cost estimate · ${dollars(p.cost+(p.setup+p.exitReserve)*r.solUsd)}</b><br>${p.exitReserve?'This estimate includes SOL needed to open a USDC account on the sell route. ':''}The buy uses a fixed SOL amount and leaves any unused ${esc(r.quoteSymbol)} in your wallet. The app checks for a positive funded net again at the deposit. `:''}${hasSell?'The sale includes all existing holdings. A changed balance, missing reward or expired approval prevents automatic sale. ':''}A failed trade can still cost network fees.</div>
  ${p.mode==='pair'?'<p class="fine">If your wallet cannot simulate the future sale, decline the request. You can review Buy only and then Sell holdings after the buy confirms.</p>':''}
  <p class="fine">${esc([...new Set(route)].join(' · '))}. Each swap has a minimum output. Solana may expire it before the timer ends. The SOL price can change. The browser enforces timing locally. A signed transaction could execute until its blockhash expires. Refreshing discards unsent approvals.</p>
  <label class="check"><input type="checkbox" id="ackOrder">I understand that ${hasSell?'my whole approved '+esc(r.symbol)+' balance can be sold':'a $25 SOL buy can execute'} automatically and I can lose money.</label>`
 $('orderControls').innerHTML=`<button class="plain" id="cancelOrder">Cancel</button><button disabled class="primary" id="approveOrder">Approve ${p.mode==='pair'?'2 swaps':'1 swap'} in wallet</button>`
 dialog.scrollTop=0
}
function renderOrder(o){
 const ended=!o.live,p=o.plan
 const title=({signing:'Check your wallet',verifying:'Verifying approval',buy:'Watching the vault',checking:'Checking trigger',reward:'Waiting for your reward',sent:'Confirming transaction',ended:o.sold||o.bought&&!o.pending&&p.mode==='buy'?'Order complete':'Order stopped'})[o.phase]
 text('orderTitle',title||'Order status')
 const timeline=o.history.map(h=>`<div class="between orderTx"><span>${h.side==='buy'?'Buy':'Sell'} · ${h.confirmed?'confirmed':'check status'}</span>${tx(h.sig,'Solscan')}</div>`).join('')
 $('orderBody').innerHTML=orderHead(p.r)+(!ended&&!o.pending?`<div class="between countdown"><span>Order time limit</span><strong id="orderCountdown">${seconds(o)}</strong></div>`:'')+
 `<p class="orderState">${esc(o.message)}</p>${timeline}`+
 (ended?'':`<p class="fine">Keep this tab open. Unsent transactions are discarded if you cancel, disconnect, refresh or reach expiry. An order already submitted to Solana can still settle.</p>`)
 text('orderMessage','')
 $('orderControls').innerHTML=ended?'<button class="plain" id="exitOrder">Close</button><button class="primary" id="reviewAnother">New review</button>':
 `<button class="plain" id="cancelOrder">${o.pending?'Stop watching':'Cancel order'}</button>${o.watching?'<button class="primary" id="exitOrder">Back to scanner</button>':''}`
}
function notify(o){
 if(run!==o)return
 if(dialog.open)renderOrder(o)
 else if(!['verifying','signing'].includes(o.phase))toast(o.symbol+' · '+(o.live?'Auto trade':o.sold?'Sale confirmed':'Order ended'),o.message,12)
 ticker()
}
function ticker(){
 const active=run?.live,secs=active?seconds(run):''
 const status=active?run.pending?'Confirming':run.phase==='reward'?'Auto-sell':run.phase==='buy'?'Auto-buy':run.phase==='review'?'Reviewing':'Approving':'Off'
 text('orderBadge',active?run.pending?'Sent':secs:'Off')
 $('orderBadge').classList.toggle('armed',!!active)
 text('tradeFoot',active?`${status} · ${run.symbol}${run.pending?'':' · '+secs}`:run?'Last order · auto off':'Auto trading off')
 $('tradeStatus').classList.toggle('active',!!active)
 if($('orderCountdown')&&active)text('orderCountdown',secs)
}
function stop(message='Unsent approvals discarded.'){
 loadingId++;preparing=false
 if(run?.live)run.end(message)
}
function open(previous=false){
 if(run?.live||previous&&run){if(run.phase==='review')review(run);else renderOrder(run);if(!dialog.open)dialog.showModal();return}
 if(!row()||!fee(row())){toast('Auto trading is off','Select a fee-reward coin to review an order.');return}
 run=null;mode='pair';form();ticker()
}
$('trade').onclick=()=>open()
$('tradeStatus').onclick=()=>open(true)
dialog.addEventListener('change',e=>{if(e.target.id==='ackOrder'&&$('approveOrder'))$('approveOrder').disabled=!e.target.checked})
dialog.addEventListener('click',e=>{
 const b=e.target.closest('button')
 if(!b)return
 if(b.dataset.orderMode&&!preparing&&!run){mode=b.dataset.orderMode;form();return}
 if(b.id==='prepareOrder')prepare()
 if(b.id==='exitOrder')dialog.close()
 if(b.id==='cancelOrder'){stop();dialog.close()}
 if(b.id==='reviewAnother'){run=null;open()}
 if(b.id==='approveOrder'&&e.isTrusted&&$('ackOrder')?.checked&&!b.disabled&&run?.phase==='review'&&dialog.open){
    b.disabled=true;run.arm()
 }
})
dialog.addEventListener('close',()=>{
 if(preparing||run?.live&&!run.watching)stop('Review cancelled. No order armed.')
})
window.addEventListener('pagehide',()=>stop('Tab closed. Unsent approvals discarded.'))
function tick(){
 if(run?.live){
   const e=data.events?.[0]
   if(e&&run.watching&&e.at*1000>=run.armTime-1500&&e.sig!==run.lastSignal){
     run.lastSignal=e.sig
     if(!run.seen.has(e.sig)&&!run.queue.has(e.sig))run.nextPoll=0
   }
   run.tick()
 }
 if(dialog.open&&!run&&!preparing)checkForm()
}
window.orders=Object.freeze({
 stop,tick,
 locked(m){if((preparing||run?.live)&&m!==pinnedMint){if(run?.live)open(true);toast('One coin at a time','Cancel or finish this order before switching coins.');return true}return false}
})
setInterval(()=>{tick();ticker()},360)
})()
