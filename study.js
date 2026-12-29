'use strict'
;(()=>{
 const links={
   first:'Qg7D57Dny18YMi4bB4uoRbeaRJ1G4ntuHuCrhpzcRoycGvR2dRDSNJSKCbf5oZbVFsZpfiBSWwTQjr7r8HuTrCP',
   second:'59VJ2DUb6LXrsPJkxyE6YDri3SmM4FQqvsA4sD7UJ22TJgjVQWGQW6JuWe5236szjK6mEJJEESjaevZn4mZhZqnQ',
   received:'wXvRodZBPKXM9noaSkqV9sdggs4aaMdLFs3p8dzHUpPJZiCTWTboTEqczSVbNPtaNi5WyxxHHpxeMA66ac191zy',
   sold:'52tN9xsAW9HncYptdZQpYBeewkQMHUWHEUpcecU5kRKn52gwSDxd15sq8je58wfGgtt6EBXT12EvUNDMU4axKj5U',
   earlier:'5MoFCcMBmzmJzxEiqRTVNeMetNuJzqussZXZVrwAG6yH84kKKDgbfJRJRYvvjHBJcD3w836uiUHj5v9E3Qg75CFr',
   later:'2T9QYhUmN2Qp3PT7RgNMoEmr1vkBL8aH5CenW8NE8ZiAKnTEjtN4RJpjdjAVHA33JVhDbAZ4LSvZjwB9aoBY9AB9'
 }
 const source=(k,body)=>`<a href="https://solscan.io/tx/${links[k]}" target="_blank" rel="noreferrer">${body} ${icon('out')}</a>`
 const host=$('simStudy')
 let loaded=false
 function drawSale(trade){
   const [entry,sale,reward,net]=trade.amounts
   const [start,bought,before,after]=trade.caps
   const pc=x=>(x<0?'−':'+')+Math.abs(x*100).toFixed(2)+'%'
   const amount=(sig,title,value)=>`<div><a target="_blank" rel="noreferrer" href="https://solscan.io/tx/${esc(sig)}">${title} ${icon('out')}</a><b>${signed(value)}</b></div>`
   const steps=[['Before buy',start],['After buy',bought],['Before sale',before],['After sale',after]]
   const max=Math.max(...trade.caps)
   batch('pastCaps',steps.map(([label,v],i)=>{
     const change=i?v/steps[i-1][1]-1:0
     const cls=change<0?'bad':change>0?'good':''
     return `<div><span>${label}</span><i><em class="${cls}" style="width:${100*v/max}%"></em></i>
       <b>${usd(v,0)}</b><small class="${cls}">${i?pc(change):'—'}</small></div>`
   }).join(''))
   batch('pastSale',amount(trade.buy,'Buy',-entry)+amount(trade.sale,'Sale',sale)+amount(trade.paid,'Reward',reward)+
     `<div><strong>Net · ${pc(net/entry)}</strong><b class="${net<0?'bad':'good'}">${signed(net)}</b></div>`)
   text('pastInsight',trade.symbol+' was bought '+trade.seconds+'s before the first payout and held for '+duration(trade.held)+'. The cap '+
     (before<bought?'fell ':'rose ')+Math.abs(100*(before/bought-1)).toFixed(2)+'% while held. The sale itself lowered it another '+
     Math.abs(100*(after/before-1)).toFixed(2)+'%.')
   text('pastFoot','Values use one fixed reference price for '+trade.quote+' on both sides. They exclude SOL conversion and network costs. Each change compares consecutive rows. Select a transaction to verify it.')
 }
 function render(d){
   const f=d.followUp
   const txs=[['first','−5s','First buy','−99.265388'],['second','−3s','Second buy','−12.408072'],
     ['received','0s','Reward','+2.280273'],['sold','+27s','Full sale','+95.230356']]
   host.innerHTML=`<div class="reviewGrid">
    <section class="studyCard">
      <small>${d.crossings} deposits · ${d.coins} coins</small>
      <h2>How soon did holders get paid?</h2>
      <p>Time from a deposit crossing about $5 to the first public payout. A wallet’s eligibility may be decided earlier.</p>
      <div class="studyStats">
        <div><b>${d.median}s</b><span>Median</span></div>
        <div><b>${d.withinFive}</b><span>Within 5s</span></div>
        <div><b>${Math.floor(d.latest/60)}m ${d.latest%60}s</b><span>Longest</span></div>
      </div>
      <h3>What if the bot waits longer?</h3>
      <p>Assume a buy ${d.entryDelay} seconds after the deposit. Change the wait to see how many public payouts fell inside that window.</p>
      <div class="horizon" role="group" aria-label="Illustrative time limit">
        ${d.horizons.map(h=>`<button data-limit="${h.seconds}">${h.seconds/60} min</button>`).join('')}
      </div>
      <div id="studyBar" aria-hidden="true"></div><div id="studyAnswer" role="status"></div>
      <p class="studyCaveat">Payout timing alone can’t tell us how often a $25 trade would make money. Waiting longer also leaves the coin exposed to price changes.</p>
    </section>
    <section class="studyCard">
      <small>Compute · Dec 28, 2026 UTC</small>
      <h2>Paid, but still down 12.68%</h2>
      <p>A wallet bought twice just before the payout. Its reward covered only part of the loss on the FRONTIER leg.</p>
      <div class="caseRows">
        <div><span>From payout</span><span>Action</span><span>FRONTIER</span></div>
        ${txs.map(([key,at,label,amount])=>`<div><time>${at}</time>${source(key,label)}<b>${amount}</b></div>`).join('')}
        <div><strong>Net in FRONTIER</strong><b class="bad">−14.162831</b></div>
      </div>
      <p>This was a different trade size and an already funded pot. The comparison excludes other swap legs and network costs. Open each action to check the public transaction.</p>
    </section>
    <section class="studyCard">
      <small>Observed buys · 0–5 seconds before payout</small>
      <h2>What did late buyers keep?</h2>
      <p>Of ${f.tracked} apparent new positions worth at least $20, ${f.paid} received rewards. We matched ${f.fullSales} full sales across ${f.coins} coins. Only ${f.quickSales} sold within two minutes.</p>
      <div class="studyStats">
        <div><b class="bad">${f.losses}</b><span>Losses</span></div>
        <div><b class="good">${f.positive}</b><span>Gains</span></div>
        <div><b>${String(f.medianPct).replace('-','−')}%</b><span>Median return</span></div>
      </div>
      <p>Results include the reward in the paired token. They exclude SOL conversion and network costs. One position changed size and is excluded from returns.</p>
      <p>These were other traders. Trade sizes and holding periods varied. Four positions came from one AGI round. This small sample cannot establish a win rate for Auto.</p>
      <details><summary>Review the sample ${icon('chev')}</summary>
        <p>We checked 115 payout windows with pool history. We found ${f.entries} late entries, then followed the ${f.tracked} with zero balance in the accounts touched by the buy and a post-buy value of at least $20 at reference prices.</p>
        <p>One buyer had ${f.failed} failed transactions containing sell instructions. Their combined network fees were ${(f.failedFees/1e9).toFixed(9)} SOL. The failed instructions may have stopped before the swap.</p>
        <div class="studySources"><a href="/research/follow-up.csv" download>Sales CSV ${icon('claim')}</a><a href="/research/failed-references.csv" download>Failed transactions CSV ${icon('claim')}</a></div>
      </details>
    </section>
    <section class="studyCard">
      <small>Scanner sample · 40 minutes</small>
      <h2>Would the rules allow a buy?</h2>
      <p>We replayed scanner readings from Dec 29, 2026 at 04:23–05:03 UTC. The sample covered 103 distinct registered markets. No money moved.</p>
      <div class="studyStats">
       <div><b>${f.forwardCrossings}</b><span>Crossings</span></div>
       <div><b>${f.forwardReady}</b><span>Quote ready</span></div>
       <div><b>${f.forwardPassed}</b><span>Passed</span></div>
      </div>
      <p>Each observed $5 crossing was above the $5,000 cap using the available estimates. None had the fresh two-way SOL quote and holder data required for entry.</p>
      <p>This sample measures how selective the filters were. Scanner polling can miss brief changes. Zero qualifying trades leaves profitability unknown.</p>
      <div class="studySources"><a href="/research/observed.csv" download>Scanner readings CSV ${icon('claim')}</a></div>
    </section>
    <section class="studyCard studyWide">
      <small>Public pool balances · ${d.swaps.length} completed trades</small>
      <div class="chooseSale"><h2>How much did the sale move the price?</h2>
        <select id="pastSelect" aria-label="Choose a recorded trade">${d.swaps.map((s,i)=>
          `<option value="${i}">${esc(s.symbol)} · ${dollars(s.amounts[0])} buy</option>`).join('')}</select></div>
      <p id="pastInsight"></p>
      <div class="pastGrid"><div id="pastCaps"></div><div id="pastSale"></div></div>
      <p id="pastFoot"></p>
      <div class="studySources"><a href="/research/swap-reserves.csv" download>Pool balances CSV ${icon('claim')}</a></div>
    </section>
    <section class="studyCard studyWide">
      <h3>Is buying before the payout enough?</h3>
      <p>In a separate Compute round, one token account ${source('earlier','sold its entire balance')} two Solana slots before a ${source('later','1.735016 FRONTIER payment')} to the same owner. Both occurred in the same recorded second. The transfer time alone cannot reveal the snapshot cutoff.</p>
      <details><summary>How we checked these numbers ${icon('chev')}</summary>
      <p>We checked up to 14 successful vault transactions per coin, ${d.refs} in total, through Dec 29, 2026 at 04:23:40 UTC. The coins were under $5,000 in market cap when sampled. Their earlier market caps may differ. This is a selected sample of tracked markets.</p>
      <p>We applied a fixed USD price per reward asset at the time of the scan to both sides of each deposit. Of the ${d.crossings} approximate crossings, ${d.agree} also crossed when repriced with a later payout’s recorded claim price. ${d.disagree} did not, and ${d.noPrice} lacked that price. The later price was used only to check sensitivity.</p>
      <p>We counted the first verified holder transfer after each crossing. A distribution can span multiple transfers. The three-second delay is illustrative. The actual wallet receipt, fill price and sale are unknown.</p>
      <div class="studySources"><a href="/research/rounds.csv" download="stonkradar-rounds.csv">Download the rounds CSV ${icon('claim')}</a>
      <a href="https://stonkfun.xyz/rewards-disclaimer" target="_blank" rel="noreferrer">Stonk.fun reward terms ${icon('out')}</a></div>
      </details>
    </section>
   </div>`
   $('pastSelect').onchange=e=>drawSale(d.swaps[Number(e.target.value)])
   drawSale(d.swaps[0])
   function select(h){
     const late=d.crossings-d.tooEarly-h.afterEntry-d.unresolved
     for(const b of all('#simStudy [data-limit]'))b.setAttribute('aria-pressed',String(+b.dataset.limit===h.seconds))
     $('studyBar').style.setProperty('--inside',100*h.afterEntry/d.crossings+'%')
     batch('studyAnswer',`<strong>${h.afterEntry} of ${d.crossings} in the window</strong><span>${late} later · ${d.tooEarly} at or before entry</span>`)
   }
   for(const b of all('#simStudy [data-limit]'))b.onclick=()=>select(d.horizons.find(h=>h.seconds===+b.dataset.limit))
   select(d.horizons.find(h=>h.seconds===120))
 }
 async function open(){
   if(loaded)return
   host.textContent='Reading the local history…'
   try{
     const response=await fetch('/research/timing.json',{credentials:'omit'})
     if(!response.ok)throw Error()
     render(await response.json());loaded=true
   }catch{host.textContent='History could not load. Reopen this tab to try again.'}
 }
 window.srStudy={open}
})()
