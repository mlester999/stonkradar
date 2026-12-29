'use strict';
(()=>{
// Only request a public account through Wallet Standard or a named Solana provider.
const wallets=[
 {id:'phantom',name:'Phantom',image:'phantom.svg',site:'https://phantom.com/download',match:/^phantom( wallet)?$/i,legacy:()=>window.phantom?.solana?.isPhantom?window.phantom.solana:null},
 {id:'okx',name:'OKX Wallet',image:'okx.png',site:'https://web3.okx.com/',match:/^okx( wallet)?( solana)?$/i,legacy:()=>window.okxwallet?.solana},
 {id:'backpack',name:'Backpack Wallet',image:'backpack.svg',site:'https://backpack.app/',match:/^backpack( wallet)?$/i,legacy:()=>window.backpack?.solana??(window.backpack?.isBackpack?window.backpack:null)},
 {id:'solflare',name:'Solflare',image:'solflare.svg',site:'https://www.solflare.com/',match:/^solflare( wallet)?$/i,legacy:()=>window.solflare?.isSolflare?window.solflare:null},
 {id:'trust',name:'Trust Wallet',image:'trust.svg',site:'https://trustwallet.com/',match:/^trust ?wallet$/i,legacy:()=>window.trustwallet?.solana},
 {id:'coinbase',name:'Coinbase Wallet',image:'coinbase.png',site:'https://wallet.coinbase.com/',match:/^(coinbase( wallet)?|base app)$/i,legacy:()=>window.coinbaseSolana}
]
const dialog=$('walletModal'),registry=window.walletRegistry
let linked=null,attempt=0,busy=false,release=[],activeAddr='',serverAck=false,lastRequest=Promise.resolve()
function asAddress(p){
 const a=typeof p==='string'?p:(p?.toBase58?.()??p?.toString?.())
 if(!a||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a))throw Error('missing')
 return a
}
function standardAddr(accounts){
 const acct=accounts?.find(a=>a.chains?.includes('solana:mainnet'))??accounts?.find(a=>a.chains?.some(c=>c.startsWith('solana:')))
 return asAddress(acct?.address)
}
function list(){
 const standard=(registry?.get()??[]).filter(w=>w.chains?.some(c=>c.startsWith('solana:'))&&typeof w.features?.['standard:connect']?.connect==='function')
 const seen=new Set()
 const entries=wallets.map(model=>{
   const std=standard.find(w=>model.match.test(w.name))
   if(std)seen.add(std)
   let direct=null
   try{let fallback=model.legacy();if(typeof fallback?.connect==='function')direct=fallback}catch{}
   return {...model,src:'/icons/'+model.image,std,direct,available:!!(std||direct)}
 })
 for(const w of standard){
   if(seen.has(w)||wallets.some(a=>a.match.test(w.name)))continue
   const src=/^data:image\/(?:svg\+xml|png|webp|gif);base64,/i.test(w.icon)&&w.icon.length<300000?w.icon:''
   entries.push({id:'standard',name:String(w.name).slice(0,48),std:w,available:true,src})
 }
 return entries.sort((a,b)=>Number(b.available)-Number(a.available))
}
function showStatus(message='',w){
 const n=$('walletStatus');n.replaceChildren();n.hidden=!message;n.textContent=message;if(message)dialog.scrollTop=0
 if(w){const a=document.createElement('a');a.href=w.site;a.target='_blank';a.rel='noreferrer';a.textContent='Visit '+w.name+' ↗';n.append(document.createElement('br'),a)}
}
function walletRows(){
 if(linked)return
 const el=$('providers');el.replaceChildren()
 for(const w of list()){
  const row=document.createElement('button');row.type='button';row.className='provider'+(w.available?' ready':'');row.disabled=busy
  const name=document.createElement('span');name.textContent=w.name
  const status=document.createElement('small');status.textContent=w.available?'Detected':'Not detected'
  status.insertAdjacentHTML('beforeend',icon(w.available?'right':'info'))
  if(w.src){const img=new Image(32,32);img.alt='';img.src=w.src;row.append(img)}else row.innerHTML=icon('wallet')
  row.append(name,status)
  row.onclick=()=>{if(!w.available){showStatus(w.name+' wasn’t detected. Open this page in a browser with the Solana extension enabled, then refresh.',w);return}connect(w)}
  el.append(row)
 }
}
function draw(){
 $('choice').hidden=!!linked;$('connectedPanel').hidden=!linked
 text('walletTitle',linked?'Connected wallet':'Connect wallet')
 const top=$('connect')
 top.classList.toggle('connected',!!linked)
 top.replaceChildren()
 if(linked&&linked.src){const im=new Image(20,20);im.src=linked.src;im.alt='';top.append(im)}else top.innerHTML=icon('wallet')
 const label=document.createElement('span');label.id='connectText';label.textContent=linked?short(activeAddr):'Connect wallet';top.append(label)
 if(linked){
   activityLabel()
   $('linkedIcon').hidden=!linked.src;if(linked.src)$('linkedIcon').src=linked.src
   text('linkedName',linked.name);text('publicKey',activeAddr);$('publicKey').insertAdjacentHTML('beforeend',icon('copy'))
 }else{
   text('publicKey','');text('linkedName','');$('linkedIcon').removeAttribute('src');text('myTokens','—');text('myUsd','—')
   walletRows()
 }
}
function sendAddress(address,at=Date.now()){
 lastRequest=lastRequest.catch(()=>{}).then(()=>post('wallet',{address,at}))
 return lastRequest
}
function clearLocal(preserve=false){
 window.botPanel?.cancelFunding('Wallet session ended.')
 if(!preserve){forgetHint();restoreDone=true}
 lastAction=0
 for(const row of data.rows)delete row.rank
 state={};data.state=state
 $('flashStack').replaceChildren()
 attempt++;busy=false
 release.splice(0).forEach(cancel=>{try{cancel()}catch{}})
 linked=null;activeAddr='';serverAck=false
 data.connected=false
 delete state.connectedUsd;delete state.connectedTokens;delete state.calc;data.alerts=[]
 $('held').disabled=false;$('held').value=cfg.held
 $('alertRows').replaceChildren();alertKey='';render();draw()
}
function disconnect(switchWallet=false,notifyProvider=true){
 const w=linked
 clearLocal();showStatus()
 if(!switchWallet)dialog.close()
 sendAddress(null).catch(()=>{stream.close();openFeed()})
 if(notifyProvider&&w){
  try{const x=w.std?w.std.features['standard:disconnect']?.disconnect?.():w.direct?.disconnect?.();Promise.resolve(x).catch(()=>{})}catch{}
 }
 if(!switchWallet)toast('Wallet disconnected','Balance access ended. A funded bot runs separately.')
}
function onChange(addr){
 if(!linked)return
 if(!addr){disconnect(false,false);return}
 if(addr===activeAddr)return
 window.botPanel?.cancelFunding('Wallet account changed.')
 state={};data.state=state
 for(const row of data.rows)delete row.rank
 data.connected=false
 activeAddr=addr;serverAck=false;draw()
 sendAddress(addr).then(()=>{if(linked&&addr===activeAddr)toast('Wallet account updated')}).catch(()=>disconnect(false,false))
}
function subscribe(w){
 const stop=()=>{if(linked===w)disconnect(false,false)}
 if(w.std){
  const feature=w.std.features['standard:events']
  if(feature)release.push(feature.on('change',({accounts})=>{
   if(linked!==w||accounts===undefined)return
   try{onChange(standardAddr(accounts))}catch{stop()}
  }))
 }else if(typeof w.direct?.on==='function'){
  const p=w.direct
  const change=key=>{if(linked!==w)return;try{onChange(asAddress(key))}catch{stop()}}
  for(const [name,fn] of [['disconnect',stop],['accountChanged',change]]){
   p.on(name,fn)
   release.push(()=>{if(p.off)p.off(name,fn);else p.removeListener?.(name,fn)})
  }
 }
}
async function connect(w){
 if(busy||linked)return
 if(data.elsewhere)return showStatus('A wallet is active in another tab. Disconnect it there first.')
 const serial=++attempt
 busy=true;showStatus('Approve the connection in '+w.name+'. No signature is needed.');walletRows()
 const deadline=setTimeout(()=>{if(serial===attempt&&busy){attempt++;busy=false;walletRows();showStatus('Connection timed out. Unlock the wallet and try again.')}},60000)
 try{
  let addr
  if(w.std){
   const res=await w.std.features['standard:connect'].connect()
   addr=standardAddr(res?.accounts??w.std.accounts)
  }else{
   const res=await w.direct.connect()
   addr=asAddress(res?.publicKey??w.direct.publicKey)
  }
  if(serial!==attempt||!dialog.open)return
  await sendAddress(addr)
  if(serial!==attempt||!dialog.open){if(!linked)sendAddress(null).catch(()=>{});return}
  linked=w;activeAddr=addr;busy=false;serverAck=!!data.connected
  lastAction=lastBeat=Date.now();saveHint(true);restoreDone=true
  subscribe(w);draw();showStatus();dialog.close();toast(w.name+' connected','Using your public balance on supported pools.')
 }catch(e){
  if(serial!==attempt)return
  if(linked){clearLocal();sendAddress(null).catch(()=>{})}
  busy=false;walletRows()
  showStatus(e?.code===4001||/reject|declin|cancel/i.test(e?.message)?'Connection declined. You can continue without a wallet.':'Couldn’t connect. Check your Solana account, unlock your wallet and try again.')
 }finally{clearTimeout(deadline)}
}
window.renderWallet=d=>{
 if(!linked){restoreWallet();return}
 if(expire())return
 if(d.connected)serverAck=true
 else if(serverAck){clearLocal();dialog.close();toast('Wallet session ended','Reconnect to use your live balance.');return}
 text('myTokens',Number.isFinite(d.state.connectedTokens)?d.state.connectedTokens.toLocaleString('en-US',{maximumFractionDigits:6}):'Updating…')
 text('myUsd',usd(d.state.connectedUsd))
}
$('connect').onclick=()=>{if(restoring){attempt++;restoreDone=true}showStatus();draw();dialog.showModal()}
$('refreshWallet').onclick=()=>{walletRows();showStatus('Wallet list refreshed. Detected wallets appear first.')}
$('disconnect').onclick=()=>disconnect()
$('switch').onclick=()=>disconnect(true)
$('publicKey').onclick=()=>{if(activeAddr)copyValue(activeAddr)}
dialog.addEventListener('close',()=>{if(busy){busy=false;attempt++}})
for(const event of ['register','unregister'])registry?.on(event,()=>{if(dialog.open&&!busy&&!linked)walletRows()})

// Only a provider preference and the last user gesture survive a reload in this tab.
const PREF='sr.wallet.v2', DAY=24*60*60*1000
let lastAction=0, persistedAt=0, lastBeat=0, restoring=false, restoreDone=false
const getHint=()=>{
 try{
   const pref=JSON.parse(sessionStorage.getItem(PREF))
   if(typeof pref?.provider==='string'&&typeof pref?.name==='string'&&finite(pref.at)&&pref.at<=Date.now()+5000&&Date.now()-pref.at<DAY)return pref
   sessionStorage.removeItem(PREF)
 }catch{}
 return null
}
function forgetHint(){
 try{sessionStorage.removeItem(PREF)}catch{}
}
function saveHint(force=false){
 if(!linked||!lastAction)return
 if(!force&&lastAction-persistedAt<3000)return
 persistedAt=lastAction
 try{sessionStorage.setItem(PREF,JSON.stringify({provider:linked.id,name:linked.name,at:lastAction}))}catch{}
}
function expire(){
 if(!linked||Date.now()-lastAction<DAY)return false
 disconnect(false,true)
 toast('Wallet signed out','24 hours passed without activity. Check Auto to manage a separate budget.',8)
 return true
}
function activityTick(e){
 if(!linked||!e.isTrusted||expire())return
 lastAction=Date.now();saveHint()
 if(lastAction-lastBeat>=30000){
   lastBeat=lastAction
   post('activity',{}).catch(()=>{})
 }
}
for(const k of ['pointerdown','keydown','wheel','touchstart'])document.addEventListener(k,activityTick,{capture:true,passive:true})
for(const k of ['focus','pageshow'])window.addEventListener(k,expire)
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveHint(true);else expire()})
setInterval(()=>{if(linked){expire();if(linked&&dialog.open)activityLabel()}},15000)
function activityLabel(){
 const left=Math.max(0,Math.ceil((lastAction+DAY-Date.now())/60000))
 text('idleInfo',`Auto sign-out in ${Math.floor(left/60)}h ${left%60}m without activity`)
}
async function silentAccount(w){
 if(w.std){
   const res=await w.std.features['standard:connect'].connect({silent:true})
   return standardAddr(res?.accounts??w.std.accounts)
 }
 const p=w.direct
 if(p?.isConnected&&p.publicKey)return asAddress(p.publicKey)
 // Legacy Phantom supports an explicit trusted-only request. Never open a wallet prompt on reload.
 if(w.id==='phantom'){
   const res=await p.connect({onlyIfTrusted:true})
   return asAddress(res?.publicKey??p.publicKey)
 }
 throw Error('silent unavailable')
}
const launchedAt=Date.now()
async function restoreWallet(){
 if(window.location?.hash==='#simulation')return
 if(linked||busy||restoring||restoreDone||!lastMsg||dialog.open||document.hidden||data.elsewhere)return
 const pref=getHint()
 if(!pref){restoreDone=true;return}
 const w=list().find(x=>x.id===pref.provider&&x.name===pref.name&&x.available)
 if(!w){if(Date.now()-launchedAt>15000)restoreDone=true;return}
 restoring=true
 const serial=++attempt
 try{
   const addr=await Promise.race([silentAccount(w),new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout')),6000))])
   if(serial!==attempt||linked||busy||!getHint()||dialog.open||window.location?.hash==='#simulation')return
   await sendAddress(addr,pref.at)
   if(serial!==attempt||linked||busy||!getHint()||dialog.open){if(!linked&&!busy)sendAddress(null).catch(()=>{});return}
   linked=w;activeAddr=addr;serverAck=!!data.connected;lastAction=pref.at;lastBeat=lastAction
   subscribe(w);draw();restoreDone=true
   if(window.location?.hash!=='#simulation')toast(w.name+' reconnected','Public balance restored. Check Auto for your trading budget.',5,'restored')
 }catch{
   if(serial===attempt&&window.location?.hash!=='#simulation'){
     if(linked){clearLocal();sendAddress(null).catch(()=>{})}
     if(!data.elsewhere){
       restoreDone=true;forgetHint()
       toast('Reconnect your wallet','Unlock the extension and choose Connect wallet.',7)
     }
   }
 }finally{restoring=false}
}
let restoreTimer=setInterval(()=>{
 if(restoreDone||linked||Date.now()-launchedAt>30000){clearInterval(restoreTimer);return}
 restoreWallet()
},380)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)restoreWallet()})
window.addEventListener('pageshow',e=>{if(e.persisted){restoreDone=false;restoreWallet()}})
window.addEventListener('pagehide',()=>{
 if(linked){
   saveHint(true)
   fetch('/api/wallet',{method:'POST',headers:{'Content-Type':'application/json','X-Client':client},body:'{"address":null}',keepalive:true}).catch(()=>{})
   clearLocal(true)
 }else attempt++
})
// signTransaction is used only by the explicit, one-time SOL budget transfer.
// Never request signMessage, delegated transfer authority, or signAndSendTransaction.
function assertWallet(owner){
 if(expire()||!linked||!serverAck||!data.connected||activeAddr!==owner)throw Error('Wallet changed. Review the budget again.')
}
function signingFeature(w){
 return w.std?w.std.features?.['solana:signTransaction']?.signTransaction:w.direct?.signTransaction
}
window.srWallet=Object.freeze({
 current(){
   if(!linked||!data.connected||!serverAck||expire())return null
   return {owner:activeAddr,name:linked.name,canSign:typeof signingFeature(linked)==='function'}
 },
 async signOnly(owner,transactions,stillArming){
   assertWallet(owner)
   if(transactions.length!==1||!stillArming())throw Error('Review a single budget transfer first.')
   const w=linked
   if(!signingFeature(w))throw Error('This wallet cannot sign the budget transfer. Choose a supported Solana wallet.')
   let bytes=[]
   if(w.std){
     const account=w.std.accounts?.find(a=>a.address===owner&&a.chains?.includes('solana:mainnet'))
     if(!account)throw Error('Select the same Solana mainnet account and reconnect.')
     const feature=w.std.features['solana:signTransaction']
     if(feature.supportedTransactionVersions&&!feature.supportedTransactionVersions.includes(0))throw Error('This wallet does not support versioned Solana transactions.')
     const inputs=transactions.map(t=>({account,chain:'solana:mainnet',transaction:t.serialize()}))
     const out=await feature.signTransaction(...inputs)
     bytes=out.map(x=>x.signedTransaction)
   }else{
     const p=w.direct
     if(p.publicKey&&asAddress(p.publicKey)!==owner)throw Error('Select the approved wallet and try again.')
     bytes=[(await p.signTransaction(transactions[0])).serialize()]
   }
   assertWallet(owner)
   if(bytes.length!==transactions.length)throw Error('The budget transfer was not approved.')
   return bytes.map(v=>Uint8Array.from(v))
 }
})


})()
