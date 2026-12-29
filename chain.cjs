'use strict'
// This module runs only in the loopback worker. The browser has no generic RPC,
// sign or send endpoint. Transactions here have a single fixed-purpose signer.
const {check}=require('./budget.cjs')
const sdk=require('./solana.js')
const {AccountFeed}=require('./feed.cjs')
const MAINNET='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const RPC='https://api.mainnet-beta.solana.com'
const SPL='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const conf={commitment:'confirmed'}
const config=slot=>slot?{...conf,minContextSlot:slot}:conf
const pause=ms=>new Promise(r=>setTimeout(r,ms))
let limitedUntil=0
async function rpc(name,...args){
 if(Date.now()<limitedUntil)throw Error('Solana requested a cooldown. Wait for a fresh read.')
 let result
 try{
  const response=await fetch(RPC,{method:'POST',credentials:'omit',redirect:'error',
   headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:name,params:args}),
   signal:AbortSignal.timeout(5500)})
  if(response.status===429){
    const wait=Number(response.headers.get('retry-after'))||10
    limitedUntil=Date.now()+Math.max(1,Math.min(300,wait))*1000
    result={error:{code:429}}
  }
  else if(response.ok)result=await response.json()
 }catch{}
 if(result?.error?.code===429){
   if(limitedUntil<Date.now())limitedUntil=Date.now()+10000
   throw Error('Solana is rate limiting requests. Wait for a fresh read.')
 }
 check(result&&!result.error&&'result' in result,'Solana could not verify this step. Check the budget again.')
 return result.result
}
function transport(call=rpc){
 async function verify(){
  check(await call('getGenesisHash')===MAINNET,'Could not verify the Solana mainnet network.')
 }
 const recent=async()=>{
  const r=await call('getLatestBlockhash',conf)
  check(r.value?.blockhash&&Number.isSafeInteger(r.value.lastValidBlockHeight))
  return r.value
 }
 const height=async(final=false)=>call('getBlockHeight',final?{commitment:'finalized'}:conf)
 const balance=async(owner,slot)=>{
   const x=await call('getBalance',owner,config(slot))
   check(Number.isSafeInteger(x.value)&&x.value>=0&&(!slot||x.context.slot>=slot),'SOL balance is out of date.')
   return x.value
 }
 const tokens=async(owner,slot)=>{
  const lists=await Promise.all([SPL,TOKEN].map(programId=>call('getTokenAccountsByOwner',owner,{programId},
      {...config(slot),encoding:'base64'})))
  return sdk.inventory(lists.flatMap(x=>x.value),owner)
 }
 const fee=async(tx)=>{
   const x=await call('getFeeForMessage',sdk.message64(tx),conf)
   check(Number.isSafeInteger(x?.value)&&x.value>0&&x.value<=20000,'The transfer fee is unavailable or too high.')
   return x.value
 }
 const signatures=(who,before,limit=12)=>call('getSignaturesForAddress',who,{...conf,limit,...(before?{before}:{})})
 const transaction=sig=>call('getTransaction',sig,{...conf,encoding:'jsonParsed',maxSupportedTransactionVersion:0})
 const status=async(sig)=>{
   const s=(await call('getSignatureStatuses',[sig],{searchTransactionHistory:true})).value[0]
   if(!s||!['confirmed','finalized'].includes(s.confirmationStatus)||!Number.isSafeInteger(s.slot))return null
   return {failed:!!s.err,slot:s.slot}
 }
 const market=(owner,r)=>(name,a,b,c)=>{
   switch(name){
    case 'getProgramAccounts':return call(name,TOKEN,{...config(a),encoding:'base64',withContext:true,
      dataSlice:{offset:0,length:72},filters:[{memcmp:{offset:0,bytes:r.mint}}]})
    case 'getMultipleAccounts':return call(name,a,{...config(b),encoding:'base64'})
    case 'getMinimumBalanceForRentExemption':return call(name,a,conf)
    case 'getLatestBlockhash':return call(name,conf)
    case 'getTokenAccountsByOwner':return call(name,owner,{mint:r.mint},{...config(a),encoding:'base64'})
    case 'simulateTransaction':return call(name,a,{...config(c),sigVerify:false,encoding:'base64',replaceRecentBlockhash:false,
       innerInstructions:true,accounts:{encoding:'base64',addresses:b}})
    default:throw Error('Unsupported market request.')
   }
 }
 // Preflight stays on. A timeout is an unknown outcome. Never resend an uncertain
 // wire or assume that an RPC acceptance means the transaction has settled.
 async function broadcast(signed){
  const value=await call('sendTransaction',sdk.encoded(signed),{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0})
  check(value===signed.signature,'Solana returned an unexpected signature.')
 }
 async function confirm(signature,deadlineMs=26000){
   const end=Date.now()+deadlineMs
   do{
    try{const at=await status(signature);if(at)return at}catch{}
    await pause(1050)
   }while(Date.now()<end)
   return null
 }
 async function simulateTransfer(tx){
   const result=await call('simulateTransaction',Buffer.from(tx.serialize()).toString('base64'),
     {...conf,encoding:'base64',sigVerify:false,replaceRecentBlockhash:false})
   check(result?.value&&result.value.err===null,'Solana could not simulate the transfer. Check the available SOL for fees and token accounts.')
 }
 return {verify,recent,height,balance,tokens,fee,market,signatures,transaction,status,broadcast,confirm,simulateTransfer,
   listen:notify=>new AccountFeed(notify)}
}
module.exports={transport,SPL,TOKEN}
