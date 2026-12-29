'use strict'
;(()=>{
 const dialog=$('botDialog'),panel=$('botBody'),reader=$('botReader'),controls=$('botControls')
 const storage='stonkradar.control.v1'
 let token='',status={active:false,exists:false},session=null,view='',draft=null
 let busy=false,request=0,funding=0,afterConnect=false,refreshing=false,price=0,viewOwner='',lastView=''
 let uncertain=false,checkedAt=Date.now()
 const names={delayed:'Checks delayed',watching:'Watching',holding:'Holding',checking:'Checking',selling:'Selling',exiting:'Timed sale',confirming:'Confirming',delivering:'Sending reward',returning:'Returning funds',review:'Review transfer',locked:'Locked',empty:'Empty',off:'Off'}
 const moveNames={fund:'Funded',buy:'Bought',sell:'Sold',reward:'Reward sent','return token':'Tokens returned','return SOL':'SOL returned'}
 const account=()=>window.srWallet?.current()
 const sol=n=>Number.isSafeInteger(n)?(n/1e9).toLocaleString('en-US',{maximumFractionDigits:9})+' SOL':'—'
 const label=(act,title,style='plain',i='')=>`<button type="button" data-action="${act}" class="${style}">${title}${i?icon(i):''}</button>`
 const sub=(act,title)=>label(act,title,'subAction')
 const primary=(act,title,i='right')=>label(act,title,'primary',i)
 const flow=(i,title,detail)=>`<div class="guideRow"><div class="guideIcon">${icon(i)}</div><div><h3>${title}</h3><p>${detail}</p></div></div>`
 const pair=(title,val)=>`<div class="botPair"><span>${title}</span><strong>${val}</strong></div>`
 const address=(title,value)=>`<div class="botAddress"><span>${title}</span><button type="button" data-copy="${esc(value)}">${esc(value)}${icon('copy')}</button></div>`
 const caution=msg=>`<div class="riskLine">${icon('warning')}<span>${msg}</span></div>`
 const danger=(title,detail)=>`<div class="moneyRisk">${icon('warning')}<div><strong>${title}</strong><p>${detail}</p></div></div>`
 const consent=(msg,id='ack')=>`<label class="consent"><input type="checkbox" autocomplete="off" id="${id}" data-consent><span>${msg}</span></label>`
 const runWarning='Auto keeps trading if you close the tab, disconnect your wallet or reach the 24-hour wallet timeout. Use Stop to block new orders.'
 const waitLabel=sec=>sec?(sec/60)+(sec===60?' minute':' minutes'):'No timer'
 const coverLabel=ratio=>ratio>1?'At least '+ratio+'× costs':'Any positive net'
 const exitTerms=sec=>sec?'After '+waitLabel(sec)+' from buy submission, Auto tries to sell even at a loss if it hasn’t verified a reward. A timed sale pauses Auto for review.':'Auto waits for a verified reward. A missed payout can leave you holding the coin indefinitely.'
 function tradingReview(restart=false){
   const p=session.policy,sec=p.maxWaitSec
   return `<div class="riskReview" role="group" aria-label="Real trading risks">
     ${danger('You can lose the entire budget','The $5 pot is shared. You could miss the snapshot or receive nothing. Even with a reward, a price drop or fees can turn a positive estimate into a loss.')}
     <p><strong>${sec?'Timed sale if unpaid':'Reward only'}.</strong> ${exitTerms(sec)} ${sec&&session.current?.deadline?'The original timer keeps running while stopped. Restart can trigger an immediate sale.':''}</p>
     <p><strong>No price protection while holding.</strong> The 0.5% tolerance applies to the latest sell quote. A price crash, connection problem or missing buyer can prevent a sale or cause a large loss.</p>
     <p><strong>Auto runs on this computer.</strong> ${runWarning} An order already sent can still settle.</p>
     <div class="consentList">
       ${consent('I understand I can lose the full budget or be left holding an unsellable coin.','acceptLoss')}
       ${consent('I authorize '+(restart?'restarting ':'')+'repeated $25 trades without more wallet approvals.'+(sec?' This includes a sale after '+waitLabel(sec)+' without a verified reward.':''))}
     </div>
   </div>`
 }
 const canStart=()=>!uncertain&&!!$('acceptLoss')?.checked&&!!$('ack')?.checked
 function confirmTrading(){
   if(!canStart())throw Error('Confirm both trading risks before continuing.')
   const {maxWaitSec,minCover}=session.policy
   return {account:session.account,acceptLoss:$('acceptLoss').checked,allowRecurring:$('ack').checked,maxWaitSec,minCover}
 }
 const fileInput=`<label>Encrypted backup<input type="file" id="backupFile" accept=".json,application/json"></label>`
 const password=(newPass=false)=>`<label>${newPass?'New budget password':'Budget password'}<input id="botPass" type="password" minlength="12" maxlength="160" required autocomplete="${newPass?'new-password':'off'}" placeholder="${newPass?'12+ characters':'Unlock on this device'}"></label>`
 const top=(tag,value,note)=>`<div class="botHero"><div class="eyebrow">${tag}</div><div class="botValue">${value}</div><p>${note}</p></div>`
 const limits=p=>`<div class="botPairs">${pair('Buy size','$25 in SOL') + pair('Max market cap',usd(p.cap,0)) +pair('Max eligible holders',p.holders??'Any') + pair('Estimated reward',coverLabel(p.minCover))+pair('Exit if unpaid',p.maxWaitSec?'Sell after '+waitLabel(p.maxWaitSec):'Wait for reward')+pair('Open positions','1 at a time')+pair('Issuer freeze controls',p.allowIssuer?'Allowed':'Excluded')}</div>`
 const info='Your browser connects to the local StonkRadar server. The trading account has its own key. Never enter your wallet password or recovery phrase.'
 function priceNow(){
   return data.rows?.find(r=>r.solUsd>0&&Math.abs(ts()-r.at)<=6&&Number.isSafeInteger(r.solPriceSlot)&&Math.abs(r.solPriceSlot-r.slot)<=95)?.solUsd||0
 }
 try{token=sessionStorage.getItem(storage)||''}catch{}
 function saveToken(t){
   token=t
   try{if(token)sessionStorage.setItem(storage,token);else sessionStorage.removeItem(storage)}catch{}
 }
 function banner(msg='',fault=false){
   const n=$('botMessage')
   n.textContent=msg;n.hidden=!msg;n.classList.toggle('bad',fault)
   if(msg)reader.scrollTop=reader.scrollHeight
 }
 function render(which,title,html,buttons,keep=false){
   const scroll=reader.scrollTop
   view=which;text('botTitle',title)
   panel.innerHTML=html;controls.innerHTML=buttons
   if(!keep)banner()
   reader.scrollTop=keep?scroll:0
   refreshClock()
   if(dialog.open&&!keep){$('botTitle').tabIndex=-1;$('botTitle').focus({preventScroll:true})}
   setDisabled()
   requestAnimationFrame(checkScroll)
 }
 const missing=()=>panel.querySelector('[data-consent]:not(:checked)')
 function checkScroll(){
   const ack=missing(),hint=$('scrollReview')
   if(!dialog.open||!ack){hint.hidden=true;return}
   const box=ack.getBoundingClientRect(),port=reader.getBoundingClientRect()
   hint.hidden=box.bottom<=port.bottom&&box.top>=port.top
   hint.classList.toggle('above',box.top<port.top)
   text('reviewHint',$('acceptLoss')?'Review risks · '+(2-panel.querySelectorAll('[data-consent]:not(:checked)').length)+' of 2 confirmed':'Review confirmation')
 }
 reader.addEventListener('scroll',checkScroll,{passive:true})
 window.addEventListener('resize',checkScroll)
 $('scrollReview').onclick=()=>{
   const ack=missing()
   if(!ack)return
   const review=panel.querySelector('.riskReview')
   const target=review&&review.getBoundingClientRect().top>reader.getBoundingClientRect().bottom?review:ack.parentElement
   target.scrollIntoView({block:'start'})
   ack.focus({preventScroll:true});checkScroll()
 }
 function setDisabled(){
   for(const n of panel.querySelectorAll('[data-consent]'))n.disabled=busy
   for(const b of dialog.querySelectorAll('[data-action]')){
     const a=b.dataset.action
     b.disabled=a!=='stop'&&(busy||(['approve','resume'].includes(a)&&!canStart())||(['return','returnSol'].includes(a)&&!$('ack')?.checked))
   }
 }
 function refreshClock(){
   const running=status.active&&!uncertain&&status.deadline&&status.phase==='holding'&&!status.pending
   $('autoWait').hidden=!running
   if(running)text('autoWait',exitClock(status.deadline))
   if($('exitWait'))text('exitWait',uncertain?'Unknown':exitClock(session?.current?.deadline))
 }
 function updateBar(s,unknown=false){
   if(!s)return
   if(!unknown)checkedAt=Date.now()
   if(uncertain!==unknown){
     uncertain=unknown
     $('botOffline').hidden=!unknown
     if(unknown&&['review','resume'].includes(view)){
       for(const n of panel.querySelectorAll('[data-consent]'))n.checked=false
       checkScroll()
     }
     setDisabled()
   }
   const on=!!s.active
   status={...status,...s}
   const name=unknown?'Unknown':on?(names[s.phase]||'On'):s.pending?'Check':s.phase==='locked'?'Locked':s.phase==='empty'?'Empty':'Off'
   const note=autoNotice(s,unknown)
   if((on||unknown)&&$('toast').dataset.kind==='stopped')$('toast').hidden=true
   document.body.classList.toggle('isRunning',on&&!unknown)
   for(const n of all('[data-bot-status]'))if(n.textContent!==name)n.textContent=name
   $('autoRiskBar').hidden=!note
   $('quickStop').hidden=!note?.stop
   if(note){text('autoRiskTitle',note.title);text('autoRiskText',note.detail)}
   refreshClock()
   $('walletRisk').hidden=!on&&!unknown&&!s.pending
   text('walletRiskText',unknown?'Auto status is unknown. Disconnecting won’t stop trading.':on?'Real trading is on. Disconnecting or switching wallets leaves Auto running. Use Stop on the scanner.':'A submitted transaction can still settle after you disconnect.')
   const dock=$('autoDock').querySelector('span'),caption=unknown?'Check':on?'Auto on':s.pending?'Check':'Auto'
   if(dock.textContent!==caption)dock.textContent=caption
   text('tradeFoot','Auto trading · '+name)
 }
 function lostFeed(){updateBar(status,true)}
 function checkContact(){
   if(!uncertain&&Date.now()-checkedAt>10000)lostFeed()
 }
 async function call(action,body={}){
   const id=++request
   const response=await post('bot',{action,token,...body})
   if(id!==request&&action==='status')return
   if(response.token)saveToken(response.token)
   if(response.status)updateBar(response.status)
   if(response.state)session=response.state
   else if(!response.status?.exists||['status','lock','archive'].includes(action)){
     session=null;saveToken('')
   }
   return response
 }
 function intro(){
  const w=account()
  render('intro','Auto trading',
   danger('You can lose the entire budget','Auto trades real SOL without further wallet prompts. It’s experimental and hasn’t been independently audited.')+
   top('Separate SOL budget',`$25 <small>per buy</small>`,'One transfer funds repeated trades. Auto can use the entire budget. Your other holdings stay in your main wallet.')+
   `<div class="guideRows">
   ${flow('target','The $5 pot is shared','A fresh deposit must cross $5. You choose the minimum reward compared with costs. You could still miss the snapshot.')}
   ${flow('clock','Choose when to exit','Auto tries to sell after a verified reward or when your timer runs out. A timed sale can lose money and pauses Auto. A sale can fail.')}
   ${flow('pause','Use Stop to turn Auto off','Keep this computer awake, online and running StonkRadar. Closing the tab or disconnecting your wallet leaves Auto on.')}
   </div>`+(status.available===false?caution('Auto trading needs Node.js 22 or newer on this computer.'):''),
   label('restore','Restore backup')+(w?primary('setup','Set budget'):primary('connect','Connect wallet','wallet')))
 }
 function setup(){
   const w=account()
   if(!w)return intro()
   viewOwner=w.owner
   if(!w.canSign)throw Error('This wallet cannot sign the SOL transfer. Connect a wallet with Solana transaction signing.')
   price=priceNow()
   render('setup','Set your budget',
    `<div class="stepLabel"><span>1 of 3</span> Choose your limits</div>
    <div class="budgetFields">
      <label>Total to set aside in USD<div class="amountShell"><span>$</span><input id="budgetUsd" type="number" min="25" max="1000000" step=".01" inputmode="decimal" placeholder="Enter amount" aria-describedby="budgetHelp budgetRisk" required></div></label>
      <div class="budgetHelp" id="budgetHelp"></div>
      ${caution('<strong id="budgetRisk">Your whole budget is at risk.</strong> Auto can repeat $25 trades across any coin within your limits. Each trade can lose money. No automatic top-ups.')}
      <div class="budgetLimits"><label>Max market cap ($)<input id="capLimit" type="number" inputmode="numeric" min="1" max="1000000000" value="${esc(filters?.maxCap||5000)}" required></label>
      <label>Max eligible holders<input id="holderLimit" type="number" min="1" max="10000000" inputmode="numeric" placeholder="Any" value="${esc(filters?.maxHolders||'')}"></label></div>
      <p>Auto holds one coin at a time. Small markets can have too few buyers to sell your position.</p>
      <section class="strategyFields">
        <div class="ruleTitle">${icon('sliders')} Entry and exit rules</div>
        <label>Minimum estimated reward<select id="minCover" aria-describedby="coverHelp">
          <option value="2" selected>At least 2× costs</option><option value="3">At least 3× costs</option><option value="1">Any positive net</option>
        </select></label>
        <p id="coverHelp"></p>
        <label>Sell if no reward arrives<select id="maxWaitSec" aria-describedby="timerHelp">
          ${[60,120,180,300,600,0].map(s=>`<option value="${s}" ${s===120?'selected':''}>${s?'After '+waitLabel(s):'Wait indefinitely'}</option>`).join('')}
        </select></label>
        <p id="timerHelp"></p>
        ${caution('A timer limits how long Auto waits for a payout. It cannot guarantee a sale price or an exit.')}
      </section>
      <details class="issuerOption"><summary>Reward token rules</summary>
      <label class="consent"><input type="checkbox" id="allowIssuer"><span>Include reward tokens whose issuer can freeze transfers. A freeze can prevent selling or returning funds. Off by default.</span></label></details>
      <div class="ruleTitle">${icon('lock')} Protect your budget</div>
      <p>${info} Use a new password you can keep safe.</p>
      ${password(true)}
      <label>Repeat password<input type="password" id="botPassAgain" autocomplete="new-password" minlength="12" maxlength="160" required></label>
      <p>We’ll save an encrypted copy on this computer. No funds move in this step.</p>
    </div>`,label('home','Back')+primary('create','Create budget'))
   amountPreview()
   strategyPreview()
 }
 function strategyPreview(){
   const ratio=Number($('minCover').value),sec=Number($('maxWaitSec').value)
   text('coverHelp',ratio===1?'A small estimated gain can disappear with one price change.':'If estimated costs are $1, your share must be at least $'+ratio+'. A higher buffer skips more trades and may mean no buys.')
   text('timerHelp',exitTerms(sec))
 }
 function amountPreview(){
  if(view!=='setup'||!$('budgetHelp'))return
  const n=Number($('budgetUsd').value)
  const current=priceNow()
  if(current)price=current
  text('budgetRisk',n>0&&n<=1000000?'You could lose all '+usd(n)+'.':'Your whole budget is at risk.')
  text('budgetHelp',!price?'Waiting for a current SOL price…':(n>0?sol(Math.floor(n*1e9/price))+' · ':'')+'Minimum '+usd(Math.ceil((25+.020001*price)*100)/100)+' including a 0.02 SOL fee reserve.')
 }
 function backup(){
   render('backup','Save your recovery file',
     `<div class="stepLabel"><span>2 of 3</span> Back up your budget</div>`+
     top('Trading account',`<span class="botKey">${short(session.account)}</span>`,'The encrypted file and your budget password let you return your funds if this computer stops working.')+
     `<div class="budgetFields">
     ${label('download','Download encrypted backup','plain','lock')}
     ${caution('Keep the backup and password separate. If you forget the password or lose both file copies, you could permanently lose access to the funds.')}
     <div class="ruleTitle">${icon('check')} Verify the saved file</div><p>Select the file you just saved. StonkRadar checks it locally before enabling the transfer.</p>
     ${fileInput}${password()}</div>`,
     label('manage','Later')+primary('verify','Verify backup'))
 }
 function unlock(restoring=false){
   render(restoring?'restore':'unlock',restoring?'Restore a backup':'Unlock budget',
     (status.active?danger('Real trading is on','The budget can trade while this screen is locked. You can stop now without the password.'):status.pending?caution('A submitted transaction can still settle. Unlock to check it.'):status.holding?caution('Auto is off. Check your unsold coin before restarting.'):'')+
     `<div class="budgetFields"><p>${restoring?'Use a StonkRadar backup to return assets to the original main wallet. A restored copy can’t place new trades.':'Your budget is encrypted on this computer. Unlocking gives this tab access to its controls.'}</p>
     ${restoring?fileInput:''}${password()}<p>${info}</p></div>`,
     (status.active?label('stop','Stop now','stopNow'):label(restoring?'home':'close','Back'))+primary(restoring?'import':'unlock',restoring?'Restore':'Unlock'))
 }
 function review(previousFee=null){
   const s=session,p=s.policy,w=account(),rate=priceNow()
   if(!w||w.owner!==p.owner)throw Error('Connect the original main wallet before approving the transfer.')
   render('review','Review and start',
     `<div class="stepLabel"><span>3 of 3</span> One wallet approval</div>`+
     top('Real SOL transfer · Starts Auto',sol(p.lamports),`${rate?'About '+usd(p.lamports/1e9*rate)+'. ':''}Your wallet also pays ${sol(draft.fee)} in network fees.`)+
     (previousFee!==null?danger('Network fee changed','The fee changed from '+sol(previousFee)+' to '+sol(draft.fee)+'. Check the transfer and confirm both risks again.'):'')+
     caution('Approve only the exact SOL amount and destination below. Reject any other request. After confirmation, Auto can trade without asking again.')+
     address('From · your main wallet',p.owner)+address('To · separate trading account',s.account)+limits(p)+
     `<p>Auto can trade any coin within these limits. No automatic top-ups. Rewards and returns go to your main wallet above.</p>`+
     tradingReview(),
     label('cancel','Back')+primary('approve','Fund & start Auto','wallet'))
 }
 function resume(){
   render('resume','Restart auto trading',
    top('Real trades · Remaining SOL',sol(session.amount),'Restart takes effect immediately. There is no new wallet prompt or top-up.')+
    (session.current?caution('Auto will resume work on '+esc(session.current.symbol)+' before any new buy.'):'')+
    limits(session.policy)+address('Fixed reward and return wallet',session.policy.owner)+tradingReview(true),
    label('manage','Back')+primary('resume','Restart Auto','play'))
 }
 function returnPanel(){
   render('return','Return budget',
    top('Last checked balance',sol(session.amount),'Send the remaining SOL after fees and all tokens in this trading account to the original wallet.')+
    address('Return to your main wallet',session.policy.owner)+
    caution('Open coins return as tokens. This ends the budget and turns off future trades. Network and token account fees come from the budget.')+
    consent('Return these funds to the wallet above. I understand that submitted transfers cannot be cancelled.'),
    label('manage','Back')+primary('return','Return funds'))
 }


 function solPanel(){
   render('returnSol','Return SOL only',
    top('For failed token returns','Leave tokens behind','Use this only if a blocked token prevents a full return. Only the available native SOL after fees will go back.')+
    address('Return to your main wallet',session.policy.owner)+
    caution('This ends the budget. Any tokens left behind may require adding SOL to this separate account later to cover network fees.')+
    consent('I understand that this returns SOL only and leaves all tokens behind.'),
    label('manage','Back')+label('returnSol','Return SOL only','stopNow'))
 }
 function manage(keep=false){
   if(!session)return status.exists?unlock():intro()
   const s=session,w=account(),p=s.policy,valid=w?.owner===p.owner,active=s.active
   const name=names[s.phase]||'Off'
   const awaiting=s.pending||s.busy
   const value=s.amount>0&&priceNow()>0?'About '+usd(s.amount*priceNow()/1e9)+' · ':''
   const desc=s.pending?'Waiting for confirmation. No repeat transaction will be sent.':s.note
   const acct=s.current
   const amount=Number.isSafeInteger(s.amount)?sol(s.amount):s.funded||s.recovery?'Check balance':sol(p.lamports)
   let exposure=''
   if(active)exposure=danger('Real trading is on',acct&&!acct.sold&&!acct.receipt?
     exitTerms(p.maxWaitSec)+' Stop leaves the coin in this account.':runWarning)
   else if(s.pending)exposure=caution('A transfer is pending. It can still settle even with Auto off. Check its status before trying again.')
   else if(s.timedOut)exposure=caution('Timed sale confirmed. Check the sale before restarting. Choose Return funds to collect remaining assets, including any late reward already received.')
   else if(acct)exposure=caution(acct.sold?'Auto is off. Check your reward before restarting.':'Auto is off. The coin can still lose value. Return funds sends unsold coins back as tokens.')
   let body=exposure+top(`<span class="${active?'good':''}">${esc(name)}</span> · ${s.amount!=null?'Last SOL balance':s.funded||s.recovery?'Budget':'Planned transfer'}`,amount,esc(value+desc))
   if(active&&!acct&&s.watch)body+=`<div class="botWatch" aria-label="Live market checks">
    <span><strong>${s.watch.markets}</strong>Fresh vaults</span>
    <span><strong>${s.watch.near}</strong>Near $5 in limits</span>
    <span><strong>${s.watch.quoted}</strong>Quote ready</span>
   </div><p class="streamHint">${s.watch.streaming?'Streaming '+s.watch.streaming+' near-target '+(s.watch.streaming===1?'vault':'vaults')+' · Polling all tracked vaults':'Polling tracked vaults for deposits'}</p>`
   if(acct)body+=`<button class="botCoin" data-go="${esc(acct.mint)}">${index.has(acct.mint)?picture(index.get(acct.mint),'tiny'):icon('target')}<span><b>${esc(acct.symbol)}</b><small>${acct.sold?'Sold · reward pending':acct.receipt?'Reward verified':'Waiting for reward'}</small></span>${icon('right')}</button>`
   if(s.pending)body+=`<div class="botPair"><span>Pending · ${esc(s.pending.kind)}</span>${tx(s.pending.signature,short(s.pending.signature))}</div>`
   if(acct?.deadline)body+=`<div class="timerCard">${icon('clock')}<div><strong>${active?'Exit if unpaid':'Timer while stopped'}</strong><p>${active?'Time left until the sale check.':'Restart may trigger a sale immediately.'}</p></div><b id="exitWait"></b></div>`
   if(s.amount!=null)body+=`<div class="budgetStats">${pair('Rewards forwarded',s.cycles)}${pair('Timed sales',s.timeouts||0)}${pair('Balance updated',local(s.balanceAt/1000))}</div>`
   if(!s.recovery)body+=limits(p)
   body+=address('Trading account',s.account)+address('Fixed return wallet',p.owner)
   if(s.log?.length){
     body+=`<div class="ruleTitle">${icon('pulse')} Recent transactions</div><div class="botPairs">${s.log.slice(0,6).map(x=>`<div class="botPair"><span>${esc(x.failed?'Failed · '+x.kind:x.timedOut?'Timed sale':moveNames[x.kind]||x.kind)}${x.symbol?' · '+esc(x.symbol):''}${!x.failed&&x.units?' <small>'+qty(x.units)+' '+esc(x.token)+(finite(x.value)?' ≈ '+dollars(x.value):'')+'</small>':''}</span>${tx(x.signature,short(x.signature))}</div>`).join('')}</div>`
   }
   if(active)body+=caution('Stop leaves open coins in the trading account. Submitted transactions may still settle. Use Return funds after stopping to move balances back.')
   else if(s.recovery&&s.phase!=='empty')body+=caution('This account can only return funds. Any unsold coins will be sent as tokens.')
   else if(!s.funded&&!s.used)body+=`<p>${s.backed?'Backup verified. Review the one-time transfer in the original wallet to fund this account.':'Save and verify your backup before funding this account.'}</p>`
   if(!awaiting)body+=`<div class="botLinks">${sub('download','Save backup')+(!active?sub('lock','Lock'):'')+(!active&&!s.funded&&!s.used&&!s.recovery?sub('discard','Discard empty budget'):'')}</div>`
   if(!active&&!awaiting&&(s.recovery||s.used)&&s.phase!=='empty'&&s.amount!==0)body+=`<details class="issuerOption"><summary>Can’t return a token?</summary><p>If a transfer is blocked, you can still recover the available native SOL.</p>${sub('solPanel','Review SOL-only return')}</details>`
   let buttons
   if(active)buttons=label('close','Close')+label('stop','Stop trading','stopNow','pause')
   else if(awaiting)buttons=label('close','Close')+(s.busy?label('stop','Stop now','stopNow'):primary('refresh','Check status','refresh'))
   else if(s.phase==='empty'||(s.amount===0&&s.tokenCount===0&&s.recovery))buttons=primary('archive','Close empty budget')
   else if(s.recovery||s.used&&!s.funded)buttons=label('refresh','Check balance')+primary('returnPanel','Return funds')
   else if(s.funded)buttons=label('returnPanel','Return funds')+primary('restartPanel','Restart')
   else if(!s.backed)buttons=label('close','Close')+primary('backupPanel','Verify backup')
   else if(!valid)buttons=label('close','Close')+primary('connect','Connect original wallet','wallet')
   else buttons=label('close','Close')+primary('draft','Review funding')
   render('manage','Trading budget',body,buttons,keep)
 }
 function home(){
   if(session)manage()
   else if(status.exists)unlock()
   else intro()
 }
 function fileFromFields(){
   const f=$('backupFile')?.files[0]
   if(!f||f.size>68000)throw Error('Select your StonkRadar backup JSON file.')
   return f.text().then(s=>{try{return JSON.parse(s)}catch{throw Error('That file is not a readable StonkRadar backup.')}})
 }
 function download(file){
   const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}))
   const a=document.createElement('a');a.href=url
   a.download='StonkRadar-'+session.account.slice(0,10)+'.backup.json'
   document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 let loader
 function engine(){
   if(window.SRExecution)return Promise.resolve(window.SRExecution)
   if(!loader)loader=new Promise((resolve,reject)=>{
     const n=document.createElement('script')
     n.src='/solana.js';n.onload=()=>resolve(window.SRExecution)
     n.onerror=()=>{loader=null;reject(Error('Restart StonkRadar to load the local transaction builder.'))}
     document.head.append(n)
   })
   return loader
 }
 async function approve(){
   const s=session,w=account()
   let d=draft
   if(!s||!d||!w||w.owner!==s.policy.owner||!canStart())throw Error('Check the connected wallet and review both risks first.')
   const confirm=confirmTrading()
   const id=++funding
   const current=()=>id===funding&&dialog.open&&view==='review'&&account()?.owner===s.policy.owner&&canStart()
   const sdk=await engine()
   if(!current())return
   // The user can take time to read the warnings without signing an old blockhash.
   if(Date.now()-d.at>30000){
     banner('Updating the network fee before wallet approval…')
     const r=await call('draft')
     if(!current()){await call('stop');return}
     if(session.account!==s.account||session.policy.lamports!==s.policy.lamports||session.policy.owner!==s.policy.owner){
       cancelFunding()
       throw Error('The trading account changed. Review your budget again.')
     }
     draft={...r.draft,at:Date.now()}
     if(draft.fee!==d.fee){review(d.fee);return}
     d=draft
   }
   // Build a plain System Program transfer here, independently from the worker.
   // A server-provided serialized transaction is never forwarded to the wallet.
   const t=sdk.transferSol(w.owner,s.account,s.policy.lamports,d.blockhash)
   const req=sdk.signingRequest({owner:w.owner,mode:'buy',buy:t})
   if(!current())return
   banner('Check '+sol(s.policy.lamports)+' to '+short(s.account)+' in your wallet. Reject any other amount or destination.')
   let signed
   try{signed=await window.srWallet.signOnly(w.owner,req.copies,current)}
   catch{throw Error('Approval was cancelled or unavailable. No transfer was submitted.')}
   if(!current())return
   const bytes=req.check(signed).buy
   draft=null
   render('sending','Confirming transfer',top('Waiting for Solana',sol(s.policy.lamports),'Auto starts after confirmation.')+caution('Stop blocks future orders. The funding transfer can still settle.'),label('stop','Stop trading','stopNow'))
   await call('fund',{confirm,wire:sdk.encoded(bytes)})
   manage()
 }
 async function action(which){
   switch(which){
    case 'close':dialog.close();return
    case 'home':return home()
    case 'connect':
     afterConnect=true
     $('connect').click()
     return
    case 'setup':return setup()
    case 'restore':return unlock(true)
    case 'unlock':case 'import':{
      const password=$('botPass').value
      const file=which==='import'?await fileFromFields():null
      $('botPass').value=''
      await call(file?'restore':'unlock',file?{password,file}:{password})
      manage()
      if(!session.active&&(session.used||session.recovery))await action('refresh')
      return
    }
    case 'create':{
     for(const n of panel.querySelectorAll('input'))if(!n.reportValidity())return
     if(account()?.owner!==viewOwner)throw Error('The connected wallet changed. Go back and check the account.')
     const password=$('botPass').value
     if(password!==$('botPassAgain').value)throw Error('The two budget passwords must match.')
     const current=priceNow()
     if(!price||!current)throw Error('Wait for a current SOL price.')
     if(Math.abs(price/current-1)>.005){amountPreview();throw Error('The SOL price changed. Check the updated amount and try again.')}
     const lamports=Math.floor(+$('budgetUsd').value*1e9/price)
     const cap=Number($('capLimit').value),holders=Number($('holderLimit').value)||null
     $('botPass').value='';$('botPassAgain').value=''
     const maxWaitSec=Number($('maxWaitSec').value),minCover=Number($('minCover').value)
     await call('create',{lamports,cap,holders,password,allowIssuer:$('allowIssuer').checked,maxWaitSec,minCover})
     backup();return
    }
    case 'backupPanel':return backup()
    case 'download':{
     const r=await call('backup')
     if(dialog.open&&r?.file)download(r.file)
     return
    }
    case 'verify':{
     const file=await fileFromFields(),password=$('botPass').value
     $('botPass').value=''
     await call('verify',{file,password})
     manage()
     if(dialog.open&&account()?.owner===session.policy.owner)return action('draft')
     return
    }
    case 'draft':{
     const r=await call('draft')
     if(!dialog.open||account()?.owner!==session.policy.owner){await call('stop');if(dialog.open)manage();return}
     draft={...r.draft,at:Date.now()};review();return
    }
    case 'approve':return approve()
    case 'cancel':funding++;draft=null;await call('stop');manage();return
    case 'manage':return manage()
    case 'refresh':await call('refresh');manage();return
    case 'returnPanel':await call('refresh');return returnPanel()
    case 'restartPanel':await call('refresh');return resume()
    case 'solPanel':return solPanel()
    case 'resume':case 'return':case 'returnSol':{
      if(!$('ack')?.checked)return
      const confirm=which==='resume'?confirmTrading():session.account
      render('sending',which!=='resume'?'Returning funds':'Restarting',top('Checking Solana',which!=='resume'?'Returning budget':'Checking funds','Keep the local server running. Previously sent transactions can still confirm.'),label('stop','Stop now','stopNow'))
      await call(which==='resume'?'start':which,{confirm})
      manage();return
    }
    case 'lock':await call('lock');home();return
    case 'discard':
     render('discard','Close this budget?',`<p>Close this unused budget. An encrypted copy stays on this computer. No SOL will move.</p>`,label('manage','Back')+primary('archive','Close budget'))
     return
    case 'archive':await call('archive');intro();return
   }
 }
 async function stopNow(){
   funding++;draft=null
   try{
    await call('stop')
    if(dialog.open)home()
    else toast('Auto trading stopped','Submitted transactions can still settle. The remaining funds stay in the trading account.',8,'stopped')
   }catch{
    lostFeed()
    const message='Trading may still be running. Reconnect to StonkRadar, check Auto and try Stop again.'
    if(dialog.open)banner('Stop not confirmed. '+message,true)
    else toast('Stop not confirmed',message,10)
   }
 }
 async function perform(id){
   if(id==='stop')return stopNow()
   if(busy)return
   busy=true;banner();setDisabled()
   const old=view
   const timer=setTimeout(()=>{if(busy&&view===old&&dialog.open&&id!=='approve')banner('Checking your budget…')},500)
   try{await action(id)}
   catch(e){
    if(view==='sending'||id==='approve'&&!draft){
     try{await call('status')}catch{}
     home()
    }
    if(dialog.open)banner(e.message,true)
    else toast('Check your budget',e.message)
   }finally{
    clearTimeout(timer);busy=false;setDisabled()
    if($('botMessage').textContent==='Checking your budget…')banner()
    if(!dialog.open){panel.replaceChildren();controls.replaceChildren()}
   }
 }
 async function open(){
   if(dialog.open)return
   dialog.showModal()
   render('loading','Auto trading','<p>Reading local budget…</p>',label('close','Close'))
   try{await call('status');if(dialog.open)home()}catch(e){
     lostFeed()
     if(dialog.open)render('unavailable','Check auto trading',
       '<p>Keep StonkRadar running on this computer. Reconnect to check your budget. If you need to stop trading, choose Stop now and verify the result.</p>',
       label('close','Close')+label('stop','Stop now','stopNow'))
   }
 }
 function cancelFunding(){
   funding++
   if(!draft)return
   draft=null;post('bot',{action:'stop',token}).catch(()=>{})
   if(dialog.open)manage()
 }
 async function sync(){
   if(refreshing||busy||!dialog.open||!['manage','unlock','intro','unavailable'].includes(view))return
   refreshing=true
   try{
     await call('status')
     if(!dialog.open||busy)return
     const key=JSON.stringify([{...session,watch:session?.watch?{...session.watch,at:0}:null},status,account()?.owner])
     if(lastView===key)return
     lastView=key
     if(view==='unavailable')home()
     else if(view==='manage')manage(true)
     else if(view==='intro'&&status.exists)home()
     else if(view==='unlock'&&!status.exists)home()
   }catch(e){if(dialog.open&&view==='manage')banner(e.message,true)}
   finally{refreshing=false}
 }
 function tick(s){
   if(!s)return
   const changed=s.version!==status.version||s.active!==status.active||s.exists!==status.exists
   updateBar(s)
   if(afterConnect&&!$('walletModal').open&&account()&&dialog.open&&!busy){
     afterConnect=false
     if(session||status.exists)home()
     else try{setup()}catch(e){banner(e.message,true)}
   }else if(view==='setup'&&dialog.open&&!price)amountPreview()
   if(changed&&dialog.open)sync()
 }
 dialog.addEventListener('input',e=>{if(e.target.id==='budgetUsd')amountPreview();if(e.target.matches('[data-consent]')){setDisabled();checkScroll()}})
 dialog.addEventListener('change',e=>{if(e.target.matches('#minCover,#maxWaitSec'))strategyPreview()})
 dialog.addEventListener('click',e=>{
    const b=e.target.closest('[data-action]')
    if(e.isTrusted&&b&&!b.disabled)perform(b.dataset.action)
 })
 dialog.addEventListener('close',()=>{
   afterConnect=false;cancelFunding()
   view='';lastView='';viewOwner=''
   panel.replaceChildren();controls.replaceChildren();banner()
 })
 for(const b of all('[data-bot]'))b.onclick=()=>{
   if(location.hash==='#simulation'){history.replaceState(null,'','#radar');tab()}
   open()
 }
 $('quickStop').onclick=e=>{if(e.isTrusted)stopNow()}
 window.botPanel=Object.freeze({tick,cancelFunding,lostFeed})
 document.addEventListener('visibilitychange',checkContact)
 setInterval(()=>{checkContact();sync()},2200)
 setInterval(refreshClock,1000)
 tick(data.bot)
})()
