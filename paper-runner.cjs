'use strict'
// Local, virtual-only ledger. Python supplies public observations and performs
// read-only checks. This process has no wallet, order API or network client.
const {createInterface}=require('node:readline')
const {PaperSession}=require('./simulation.js')
let session,check
const lines=createInterface({input:process.stdin,crlfDelay:Infinity})
lines.on('line',line=>{
  const m=JSON.parse(line)
  if(m.init){
    const {policy,assume,state}=m.init
    session=new PaperSession(policy,assume)
    if(state){
      Object.assign(session,state)
      if(session.checking==='entry'&&session.coin){
        session.step=m.init.interrupted?
          session.skip(session.coin,'proof','Verification interrupted. No late entry.'):
          session.skip(session.coin,'paused')
      }
      session.lastDeposit=null
      session.at=0
    }
    check=null
  }
  if(m.tick){
    if(check)throw Error('A public check is still pending')
    check=session.observe(m.tick)
  }else if(m.result&&check){
    session.result(check,m.result,m.at)
    check=null
  }else throw Error('Missing market data')
  session.checking=check?.action||null
  const {seen,...state}=session
  process.stdout.write(JSON.stringify({state,request:check&&{action:check.action,ref:check.ref}})+'\n')
})
