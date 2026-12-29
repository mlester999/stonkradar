'use strict'
// Every figure comes from the simulator's in-memory ledger or a labelled
// projection. Selecting a past result never changes the bot's position.
;(()=>{
 const tone=n=>n>0?'good':n<0?'bad':''
 const pct=x=>finite(x)?(x>0?'+':x<0?'−':'')+String(+(100*Math.abs(x)).toFixed(2))+'%':'—'
 const cap=v=>finite(v)?usd(v,v<100?2:0):'—'
 const local=at=>new Date(at*1000).toLocaleTimeString('en-GB',{hour12:false})
 const value=(id,v,format=signed)=>{text(id,format(v));$(id).className=tone(v)}
 const line=(label,amount,net=false)=>'<div class="resultLine'+(net?' resultEnd':'')+'"><span>'+label+'</span><b class="'+tone(amount)+'">'+signed(amount)+'</b></div>'
 const effect=(label,m)=>'<div class="effectLine"><span>'+label+'</span><strong>'+(m?cap(m.before)+' → '+cap(m.after):'Unavailable')+'</strong><b class="'+tone(m?.change)+'">'+pct(m?.change)+'</b></div>'
 const exitName=t=>t.exit==='timer'?'Timed exit':'Reward exit'
 const math=t=>line('Buy cost',-t.spent)+line('Sale after swap fees',t.gross)+line('Other costs',-t.extras)+
   line('Trade before reward',t.missed,true)+line('Reward value',t.reward)+line('Net P&L · '+pct(t.roi),t.net,true)
 function detail(t){
   return '<details><summary><span><strong>'+esc(t.symbol)+'</strong><small>'+local(t.soldAt)+' · '+exitName(t)+'</small></span><b class="'+tone(t.net)+'">'+signed(t.net)+'</b><small>'+pct(t.roi)+'</small>'+icon('chev')+'</summary>'+
     '<div class="pastMath"><div>'+math(t)+'</div><div>'+effect('Buy',t.entry)+effect('Sell',t.final)+
     '<p>'+esc(short(t.mint))+' · Held for '+Math.max(0,Math.round(t.soldAt-t.buyAt))+'s<br>'+t.solIn.toFixed(6)+' SOL in · '+t.solOut.toFixed(6)+' SOL out before other costs</p></div></div></details>'
 }
 let records=[]
 function exportTrades(){
   const header='coin,mint,entry_utc,exit_utc,exit_reason,quantity,sol_in,sol_out_before_extras,buy_usd,sale_usd,other_costs_usd,coin_net_usd,reward_usd,net_usd,return_pct,cap_before_buy,cap_after_buy,cap_before_sell,cap_after_sell'
   // Escape untrusted symbols, including spreadsheet formulas.
   const safe=s=>'"'+String(s).replace(/[\x00-\x1f]/g,' ').replace(/^(?=\s*[=+@-])/,"'").replaceAll('"','""')+'"'
   const rows=records.map(t=>[safe(t.symbol),safe(t.mint),new Date(t.buyAt*1000).toISOString(),new Date(t.soldAt*1000).toISOString(),
     t.exit,t.qty,t.solIn,t.solOut,t.spent,t.gross,t.extras,t.missed,t.reward,t.net,(t.roi*100).toFixed(5),
     t.entry?.before,t.entry?.after,t.final?.before,t.final?.after].join(','))
   const link=document.createElement('a')
   const url=URL.createObjectURL(new Blob([[header,...rows].join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}))
   link.href=url;link.download='stonkradar-virtual-trades.csv';link.click()
   setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 $('saveTrades').onclick=exportTrades
 function results(f,stale){
   const {live,bought,sold,wallet:w,entry,final}=f
   const open=bought&&!sold,trade=f.trades.at(-1)
   const mark=stale?null:f.mark
   const skip=f.name==='skip',blocked=f.name==='blocked'
   value('simGains',f.gains);value('simLosses',f.losses);value('simTotal',f.total)
   const flat=f.closed-f.wins-f.lost
   text('simScore',f.closed?f.wins+' won · '+f.lost+' lost'+(flat?' · '+flat+' even':'')+' · '+pct(f.roi)+' on buys':
     open?'Open trades stay out of totals.':'No closed trades yet')
   const current=sold?final:open?final:entry
   text('moveTitle',sold?'Cap at sale':open?'Cap if sold':'Cap on $25 buy')
   text('moveCaps',current&&(!stale||sold)?cap(current.before)+' → '+cap(current.after):'No fresh estimate')
   value('moveChange',current&&(!stale||sold)?current.change:null,n=>finite(n)?pct(n):'')
   text('simProfitLabel',open?'Open P&L · est.':live?'Last trade net':'Closed net')
   value('simProfit',open?mark:trade?.net)
   let note
   if(open)note=!finite(mark)?'Unsold. No reliable exit estimate.':live?'Pool estimate including any assumed reward. SOL conversion may differ.':'If sold now, including rewards received so far.'
   else if(trade)note=(live?trade.symbol+' · ':'')+signed(trade.missed)+' on trade + '+dollars(trade.reward)+' reward'
   else note=skip&&f.done?'Trade skipped. No test funds spent.':'Your balance changes only on test trades. Rewards stay separate.'
   text('simOutcome',note)
   const showTrade=trade&&!open
   const e=showTrade?trade.entry:entry
   const s=showTrade?trade.final:!live&&!skip&&!blocked?f.model.final:open?final:null
   text('profitTitle',showTrade?'Last trade':open?'Open position':'Trade preview')
   text('resultTag',showTrade?exitName(trade):open?'Unsold':skip&&f.done?'Skipped':f.modeled?'Pool only':'Estimate')
   text('impactTag',(showTrade?trade.symbol:f.coin?.symbol||'Pool')+' · model')
   let rows,info
   if(showTrade){
     rows=math(trade)
     info=live?'The sale quote already includes swap fees and price impact. Other costs include the network allowance and your configured extras.':'Swap fees and price impact are included in the sale. Other costs are a $0.25 allowance for routing and network fees.'
   }else if(open){
     const spent=f.spent??25
     rows=line('Buy cost',-spent)+line('Sale now after costs',finite(mark)?mark+spent-w.paid:null)+
       line(live?'Assumed reward':'Reward received',w.paid)+line('Open P&L · est.',mark,true)
     info=finite(mark)?'This estimates a sale now. Only a completed sale counts toward session gains and losses.':'The position is open and unsold. No profit or loss has been booked.'
   }else{
     const ready=finite(f.estimate)&&!stale
     rows=line('Proposed buy',-25)+line('Est. sale after costs',ready?25-f.costs:null)+
       line('Est. reward',ready?f.estimated:null)+line('Est. net P&L',ready?f.estimate:null,true)
     info=ready&&f.modeled?'Pool estimate only. It omits the full SOL route. The bot needs a current buy and sell quote before entering.':
       ready?'Without a reward, this round trip would cost about '+dollars(f.costs)+'. An estimate does not count as a trade.':
       'Waiting for a fresh two-way SOL quote and holder data. The test balance has not been spent.'
   }
   batch('receiptRows',rows);text('receiptInfo',info)
   const suppress=stale&&!showTrade
   const drag=!suppress&&s?.impact>0?
     '<div class="impactCost"><span>Est. sale impact vs spot</span><b>'+signed(-s.impact)+'</b></div>':''
   batch('impactRows',effect(showTrade||open?'Buy':'Buy est.',suppress&&!open?null:e)+
     effect(showTrade?'Sell':'Sell est.',suppress?null:s)+drag)
   $('stress').hidden=live||blocked||skip
   if(!$('stress').hidden){
     const m=f.model
     $('stressSlider').value=m.movePct
     text('stressPct',pct(m.movePct/100))
     for(const btn of all('[data-move]'))btn.setAttribute('aria-pressed',String(Number(btn.dataset.move)===m.movePct))
     batch('stressPreview','<span>Net at this move</span><b class="'+tone(m.trade.net)+'">'+signed(m.trade.net)+'</b>')
   }
   const missing=' Missing figures mean there is no reliable pool estimate.'
   text('impactInfo',live?
     'Each side uses the public reserves at that moment. A test buy never lifts the real price. The quoted sale already includes price impact.'+(!e||showTrade&&!s?missing:''):
     skip?'The buy was skipped, so the modeled cap stays unchanged.':
     blocked?'Without a sale, there is no drop from the bot selling.':
     'Move the price before the bot sells. Its own sale then lowers the price further. The sale value already includes this impact.')
   $('simTrades').hidden=!live||!f.closed
   if(live){
     records=f.trades
     if(f.closed)batch('tradeRows',records.slice().reverse().map(detail).join(''))
   }
 }
 window.srResults=results
})()
