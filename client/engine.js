// This module creates unsigned v0 messages. The separate local coordinator decides when a message may be used.
// It has no private-key inputs, disk persistence or broadcast routine.
import {AddressLookupTableAccount,ComputeBudgetProgram,PublicKey,SystemProgram,
        TransactionInstruction,TransactionMessage,VersionedTransaction} from '@solana/web3.js'
import {getAssociatedTokenAddressSync,createAssociatedTokenAccountIdempotentInstruction,
        createInitializeAccount3Instruction,createCloseAccountInstruction,createSyncNativeInstruction,createTransferCheckedInstruction,
        unpackMint,unpackAccount,getTransferFeeConfig,getTransferHook,getDefaultAccountState,
        getExtensionTypes,getAccountLenForMint} from '@solana/spl-token'
import {Buffer} from 'buffer'
import bs58 from 'bs58'
import {ed25519} from '@noble/curves/ed25519'

const SOL='So11111111111111111111111111111111111111112'
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const JUP='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
const ROUTER='H4WHypLXipT1SZYbfH7SsAwm4iS1khnUuaueWZGHc6tn'
const SPL='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const CURVE='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'
const CPMM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C'
const SYSTEM='11111111111111111111111111111111'
const TABLE='AddressLookupTab1e1111111111111111111111111'
const PLATFORM={30:'66CwTvzppcUfUhs7XXyMFw9jAovokjxJQq9vm64P89BX',100:'5SNwWxf9orfhfEiMdpUdkyUNdpk2N7WSZcG8yPbiriYH'}
const CP_CONFIG={30:'9bVov41zAY4L81MkFzqPYirqyh2jDktxys2RdDd6Y4vq',100:'vzuWpAaK5JxW5nuL5n6AsKJwcNb6KBKD7GGgXJEZNoB'}
const SOL_SCALE=1e9, max64=(1n<<64n)-1n
const pub=s=>new PublicKey(s), bytes=s=>pub(s).toBuffer(), key=(b,i)=>pub(b.subarray(i,i+32)).toBase58()
const pda=(id,seed,...addrs)=>PublicKey.findProgramAddressSync([Buffer.from(seed),...addrs.map(bytes)],pub(id))[0].toBase58()
const ata=(a,m,p)=>getAssociatedTokenAddressSync(pub(m),pub(a),false,pub(p)).toBase58()
const base64=b=>Buffer.from(b).toString('base64')
const read64=(b,i)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getBigUint64(i,true)
const u64=x=>{requireIt(x>=0n&&x<=max64);let b=Buffer.alloc(8);new DataView(b.buffer,b.byteOffset,8).setBigUint64(0,x,true);return b}
const normal=x=>typeof x==='string'&&/^[0-9]{1,20}$/.test(x)&&BigInt(x)<=max64
const rawAmount=x=>{requireIt(normal(x));return BigInt(x)}
function requireIt(v,t='Order data did not match the selected pool. Refresh the quote.'){if(!v)throw Error(t)}
const keyData=(info,program)=>{
 requireIt(info?.data?.[1]==='base64'&&info.owner===program&&!info.executable)
 return Buffer.from(info.data[0],'base64')
}
function mintData(m,info){
 const pid=info?.owner
 requireIt([TOKEN,SPL].includes(pid))
 const v=unpackMint(pub(m),{...info,data:keyData(info,pid),owner:pub(pid)},pub(pid))
 const fees=getTransferFeeConfig(v),hook=getTransferHook(v),def=getDefaultAccountState(v)
 requireIt(v.isInitialized&&v.decimals<=12&&(!hook||hook.programId.toBase58()===SYSTEM)&&(!def||def.state===1)&&
   (!fees||(!fees.newerTransferFee.transferFeeBasisPoints&&!fees.olderTransferFee.transferFeeBasisPoints)),
   'This asset has unsupported transfer rules. No order was prepared.')
 return v
}
function tokenInfo(addr,info,program,mint,owner){
 const v=unpackAccount(pub(addr),{...info,data:keyData(info,program),owner:pub(program)},pub(program))
 requireIt(v.isInitialized&&!v.isFrozen&&v.mint.toBase58()===mint&&v.owner.toBase58()===owner,
           'A token account is frozen or has a different owner or mint.')
 return v
}
async function multi(rpc,keys,minSlot){
 requireIt(keys.length>0&&keys.length<=90)
 const d=await rpc('getMultipleAccounts',keys,...(minSlot?[minSlot]:[]))
 requireIt(d?.value?.length===keys.length&&d.context.slot>0)
 return {map:new Map(keys.map((m,i)=>[m,d.value[i]])),slot:d.context.slot}
}
function coinStructure(r){
 requireIt(r.source==='trading-fees'&&PLATFORM[r.bps]&&r.registry&&r.vault&&!r.unregistered&&r.mint!==r.quoteMint&&r.mint!==SOL,'Wait for a verified fee-reward vault.')

 const cp=r.status==='graduated',config=CP_CONFIG[r.bps]
 const pool=cp?pda(CPMM,'pool',config,...[r.mint,r.quoteMint].sort((a,b)=>Buffer.compare(bytes(a),bytes(b)))):pda(CURVE,'pool',r.mint,r.quoteMint)
 requireIt(cp?(!r.swapPool||pool===r.swapPool):pool===r.pool,'The swap pool is different from the registered market.')
 return {pool,cp,config,coin:pda(ROUTER,'coin',r.mint)}
}
function validateRegistry(r,map){
 const reg=keyData(map.get(r.registry),ROUTER)
 const quoteProgram=map.get(r.quoteMint)?.owner
 requireIt(reg.length===251&&reg.subarray(0,8).toString('hex')==='bd905c5727503c40'&&key(reg,8)===r.mint&&
  key(reg,40)===r.quoteMint&&key(reg,72)===quoteProgram&&key(reg,104)===PLATFORM[r.bps]&&key(reg,136)===r.vault,
  'The official rewards registry did not match the mint, vault and reward asset.')
 const vault=keyData(map.get(r.vault),quoteProgram)
 requireIt(vault.length>=165&&key(vault,0)===r.quoteMint&&vault[108]===1)
 const base=mintData(r.mint,map.get(r.mint)),quote=mintData(r.quoteMint,map.get(r.quoteMint))
 requireIt(map.get(r.mint).owner===TOKEN&&base.freezeAuthority===null&&getExtensionTypes(base.tlvData).every(x=>[18,19].includes(x)),
   'Auto trading supports standard Stonk coin mints without special transfer or freeze controls.')
 requireIt(quote.decimals===r.decimals&&(!Number.isInteger(r.baseDecimals)||base.decimals===r.baseDecimals))
 return {vaultOwner:key(vault,32),vaultUnits:read64(vault,64),baseDecimals:base.decimals,supply:base.supply,quoteProgram,issuerControl:!!quote.freezeAuthority}
}
async function reserves(r,ctx,acct,rpc){
 const s=ctx.pool,b=keyData(acct.map.get(s),ctx.cp?CPMM:CURVE)
 requireIt(b.subarray(0,8).toString('hex')==='f7ede3f5d7c3de46')
 if(!ctx.cp){
   requireIt(b.length===429&&b[17]===0&&key(b,173)===PLATFORM[r.bps]&&key(b,205)===r.mint&&key(b,237)===r.quoteMint&&key(b,333)===ctx.coin,
     'This curve is closed or its coin and quote no longer match.')
   const x=read64(b,37)-read64(b,53),y=read64(b,45)+read64(b,61)
   const a=key(b,269),z=key(b,301)
   requireIt(a===pda(CURVE,'pool_vault',s,r.mint)&&z===pda(CURVE,'pool_vault',s,r.quoteMint)&&
    x>0&&y>0&&b[18]===ctx.baseDecimals&&b[19]===r.decimals)
   return {x,y,a,z,config:key(b,141),fee:r.bps===100?22500n:13000n,remaining:read64(b,29)-read64(b,53),
    toFinish:read64(b,69)-read64(b,61),authority:pda(CURVE,'vault_auth_seed')}
 }
 const m=key(b,168),n=key(b,200),i=m===r.mint?0:1,j=1-i
 const a=key(b,72+32*i),z=key(b,72+32*j)
 const auth=pda(CPMM,'vault_and_lp_mint_auth_seed'),oracle=pda(CPMM,'observation',s)
 requireIt(b.length===637&&!(b[329]&4)&&key(b,8)===ctx.config&&key(b,296)===oracle&&[m,n][i]===r.mint&&[m,n][j]===r.quoteMint&&
  key(b,232+32*i)===TOKEN&&key(b,232+32*j)===ctx.quoteProgram&&b[331+i]===ctx.baseDecimals&&b[331+j]===r.decimals)
 const {map}=await multi(rpc,[s,a,z,ctx.config],acct.slot)
 const live=keyData(map.get(s),CPMM),c=keyData(map.get(ctx.config),CPMM)
 requireIt(live.subarray(0,328).equals(b.subarray(0,328))&&!(live[329]&4)&&c.subarray(0,8).toString('hex')==='daf42168cbcb2b6f')
 const amount=(num,v)=>[341,357,397].reduce((q,off)=>q-read64(live,off+num*8),v.amount)
 const x=amount(i,tokenInfo(a,map.get(a),TOKEN,r.mint,auth)),y=amount(j,tokenInfo(z,map.get(z),ctx.quoteProgram,r.quoteMint,auth))
 const fee=read64(c,12)+(live[390]?read64(c,108):0n)
 requireIt(x>0n&&y>0n&&fee>0n&&fee<200000n)
 return {a,z,x,y,fee,authority:auth,oracle,config:ctx.config}
}
function exactBuy(r,ctx,owner,maxIn,temp){
 // Two ceilings. The SOL leg delivers at least maxIn, and the Raydium leg can only spend that amount.
 const {x,y,fee,pool,a,z,config,authority,quoteProgram}=ctx
 const spend=(maxIn*995n/1000n)*(1000000n-fee)/1000000n
 const exact=x*spend/(y+spend)
 requireIt(exact>0n&&(ctx.cp||exact<ctx.remaining&&maxIn<ctx.toFinish),'A $25 buy would reach migration or exceed available inventory.')
 const base=ata(owner,r.mint,TOKEN),quote=temp||ata(owner,r.quoteMint,quoteProgram)
 let program,accounts,writes,data
 if(!ctx.cp){
   program=CURVE
   accounts=[owner,authority,config,PLATFORM[r.bps],pool,base,quote,a,z,r.mint,r.quoteMint,TOKEN,quoteProgram,pda(CURVE,'__event_authority'),CURVE,SYSTEM,
    pda(CURVE,'platform_fee_vault_seed',PLATFORM[r.bps],r.quoteMint),pda(CURVE,'creator_fee_vault_seed',ctx.coin,r.quoteMint)]
   writes=[0,4,5,6,7,8,16,17]
   data=Buffer.concat([Buffer.from([24,211,116,40,105,3,153,56]),u64(exact),u64(maxIn),u64(0n)])
 }else{
   program=CPMM
   accounts=[owner,authority,config,pool,quote,base,z,a,quoteProgram,TOKEN,r.quoteMint,r.mint,ctx.oracle]
   writes=[3,4,5,6,7,12]
   data=Buffer.concat([Buffer.from([55,217,98,86,163,74,180,173]),u64(maxIn),u64(exact)])
 }
 const keys=accounts.map((x,i)=>({pubkey:pub(x),isSigner:i===0,isWritable:writes.includes(i)}))
 return {exact,ix:new TransactionInstruction({programId:pub(program),keys,data})}
}


const api='https://api.jup.ag/swap/v2/'
async function jupiter(endpoint){
 const res=await fetch(api+endpoint,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(6000)})
 requireIt(res.ok,res.status===429?'Quote limit reached. Review again shortly.':'Jupiter could not build this route. Try a different coin or review again.')
 return res.json()
}
function freshBuild(q){
 const block=q?.blockhashWithMetadata,at=block?.fetchedAt?.secs_since_epoch
 return Number.isSafeInteger(at)&&Math.abs(Date.now()/1000-at)<18&&Number.isSafeInteger(block.lastValidBlockHeight)
}
async function pathFor(r,ctx,owner,amount,enter,jup,compact=false){
 const src=enter?SOL:r.mint,dst=enter?r.quoteMint:SOL
 const ask={excludeDexes:'BisonFi',inputMint:src,outputMint:dst,amount:String(amount),taker:owner,slippageBps:50,wrapAndUnwrapSol:false,transactionVersion:0}
 // Only the selected coin, its registered paired asset, SOL and USDC may appear on a route.
 if(compact){
   // Ask for a smaller route before approval, keeping the exact SOL cap and slippage.
   // The entry also needs a full Raydium leg. The exit only needs setup and consolidation.
   ask.maxBytes=enter?720:1020
   ask.mode='fast'
 }
 const q=await jup('build?'+new URLSearchParams(ask))
 requireIt(q.inputMint===src&&q.outputMint===dst&&q.swapMode==='ExactIn'&&q.slippageBps===50&&
   !q.platformFee&&rawAmount(q.inAmount)===amount&&q.routePlan?.length>=1&&q.routePlan.length<=3&&
   rawAmount(q.outAmount)>0n&&freshBuild(q)&&q.transactionVersion===0,
   'A simple, current SOL route was unavailable. Review again.')
 const minimum=rawAmount(q.outAmount)*995n/1000n
 requireIt(minimum>0n&&rawAmount(q.otherAmountThreshold)>=minimum&&rawAmount(q.otherAmountThreshold)<=minimum+1n)
 const mints=[src]
 for(const {bps,swapInfo:l} of q.routePlan){
   requireIt(bps===10000&&l.inputMint===mints.at(-1)&&[r.quoteMint,USDC,dst].includes(l.outputMint)&&!mints.includes(l.outputMint),
      'Only single-path routes via the paired asset or USDC are supported.')
   mints.push(l.outputMint)
 }
 requireIt(mints.at(-1)===dst)
 if(!enter){
    const l=q.routePlan[0].swapInfo
    requireIt(l.ammKey===ctx.pool&&l.label===(ctx.cp?'Raydium CP':'Raydium Launchlab')&&l.outputMint===r.quoteMint,
      'The sell route did not use the selected coin’s verified pool.')
 }
 const s=q.swapInstruction
 requireIt(s?.programId===JUP&&!q.tokenLedgerInstruction&&!q.tipInstruction&&!q.otherInstructions?.length,
   'Unsupported Jupiter instructions. Order stopped.')
 // Jupiter route_v2 encodes amounts before the route. The app accepts only
 // exact-input, fixed-slippage instructions with no added fees or positive-slippage cut.
 const b=Buffer.from(s.data,'base64')
 requireIt(b.length>34&&b.subarray(0,8).toString('hex')==='bb64facc31c4af14'&&b.readUInt32LE(30)===q.routePlan.length&&
   read64(b,8)===amount&&read64(b,16)===rawAmount(q.outAmount)&&b.readUInt16LE(24)===50&&b.readUInt32LE(26)===0,
   'Swap amounts, fees or slippage changed. Review again.')
 const programOf=m=>m===r.mint?TOKEN:m===r.quoteMint?ctx.quoteProgram:SPL
 const expected=[owner,ata(owner,src,programOf(src)),ata(owner,dst,programOf(dst)),src,dst,
   programOf(src),programOf(dst),JUP,pda(JUP,'__event_authority'),JUP]
 requireIt(expected.every((x,i)=>s.accounts[i]?.pubkey===x)&&s.accounts[0].isSigner&&s.accounts[1].isWritable&&s.accounts[2].isWritable)
 const keys=s.accounts.map(k=>{
    requireIt((!k.isSigner||k.pubkey===owner)&&k.pubkey!==r.vault&&k.pubkey!==r.registry&&k.pubkey!==ROUTER,
     'A route requested an unexpected account or signer.')
    return {pubkey:pub(k.pubkey),isSigner:!!k.isSigner,isWritable:!!k.isWritable}
 })
 requireIt(q.routePlan.every(({swapInfo:l})=>s.accounts.some(k=>k.pubkey===l.ammKey)),
     'A single-path swap with identified pools is required.')
 const ix=new TransactionInstruction({keys,programId:pub(JUP),data:b})
 const tables=Object.keys(q.addressesByLookupTableAddress||{})
 requireIt(tables.length<=10)
 // Ignore external setup/cleanup instructions. Only create the wallet's own required ATAs,
 // wrap the fixed SOL amount and return unwrapped SOL to that same wallet.
 return {minimum,mints,tables,ix,amount,out:rawAmount(q.outAmount),metadata:q.blockhashWithMetadata,routes:q.routePlan.map(l=>String(l.swapInfo.label).slice(0,45))}
}
function atas(r,ctx,owner,mints){
 const payer=pub(owner)
 return [...new Set(mints)].map(m=>{
  const program=m===r.mint?TOKEN:m===r.quoteMint?ctx.quoteProgram:SPL
  return {mint:m,program,address:ata(owner,m,program),ix:createAssociatedTokenAccountIdempotentInstruction(
    payer,pub(ata(owner,m,program)),payer,pub(m),pub(program))}
 })
}
export async function balances(r,owner,rpc,minSlot){
 const res=await rpc('getTokenAccountsByOwner',...(minSlot?[minSlot]:[]))
 const items=res.value.map(x=>{
   const v=tokenInfo(x.pubkey,x.account,TOKEN,r.mint,owner)
   requireIt(!v.delegate&&!v.closeAuthority,'This token has delegated authority. Review it manually before using auto-sell.')
   return {address:x.pubkey,amount:v.amount}
 }).filter(x=>x.amount>0n).sort((a,b)=>a.address.localeCompare(b.address))
 requireIt(items.length<=5,'More than five token accounts hold this coin. Consolidate the balance before approving a full sell.')
 return {items,total:items.reduce((z,x)=>z+x.amount,0n),slot:res.context.slot}
}
function compile(owner,hash,ixs,tables){
 const msg=new TransactionMessage({payerKey:pub(owner),recentBlockhash:hash,instructions:ixs}).compileToV0Message(tables)
 requireIt(msg.header.numRequiredSignatures===1&&msg.staticAccountKeys[0].toBase58()===owner,'Unexpected transaction signer.')
 const t=new VersionedTransaction(msg)
 try{requireIt(t.serialize().length<=1232)}catch{throw Error('The swap is too large for one Solana transaction. Try a simpler route.')}
 return t
}
// An entry simulation cannot show an account created only by the future sale.
// Of the supported routes only USDC can be an additional intermediate mint.
export async function exitFunding(entry,sale,use,accounts,rpc){
 if(!entry||!sale.mints.includes(USDC)||entry.mints.includes(USDC))return 0
 const usdc=use.find(t=>t.mint===USDC)
 requireIt(usdc?.program===SPL&&accounts.has(usdc.address),'Could not verify the USDC account needed for the exit.')
 if(accounts.get(usdc.address))return 0
 const rent=await rpc('getMinimumBalanceForRentExemption',165)
 requireIt(Number.isSafeInteger(rent)&&rent>0&&rent<5000000,'Could not verify USDC account funding for the exit.')
 return rent/SOL_SCALE
}
async function makeMessages(r,ctx,owner,rpc,entry,sale,leg,holds){
 const use=atas(r,ctx,owner,[...(entry?.mints||[]),...sale.mints,r.mint])
 const tables=[...new Set([...(entry?.tables||[]),...sale.tables])]
 const {map}=await multi(rpc,[...tables,...use.map(u=>u.address)])
 const lookups=tables.map(k=>{
   const data=AddressLookupTableAccount.deserialize(keyData(map.get(k),TABLE))
   requireIt(data.deactivationSlot===max64,'The current route has an expired address table.')
   return new AddressLookupTableAccount({key:pub(k),state:data})
 })
 for(const u of use){
   const acct=map.get(u.address)
   if(!acct)continue
   const walletAcct=tokenInfo(u.address,acct,u.program,u.mint,owner)
   requireIt(!walletAcct.delegate&&!walletAcct.closeAuthority,'One of the swap accounts has delegated authority.')
   if(u.mint===SOL)requireIt(walletAcct.amount===0n,'An existing wrapped SOL balance would be affected. Use manual trading.')
 }
 const [info,exitReserve]=await Promise.all([rpc('getLatestBlockhash'),exitFunding(entry,sale,use,map,rpc)])
 const {blockhash,lastValidBlockHeight}=info.value
 requireIt([sale,entry].filter(Boolean).every(v=>freshBuild({blockhashWithMetadata:v.metadata})&&Math.abs(v.metadata.lastValidBlockHeight-lastValidBlockHeight)<75),'Quotes expired while preparing the order.')
 const born=Date.now()
 const wsol=pub(ata(owner,SOL,SPL)),payer=pub(owner),dest=pub(ata(owner,r.mint,TOKEN))
 const budget=[ComputeBudgetProgram.setComputeUnitLimit({units:1200000}),ComputeBudgetProgram.setComputeUnitPrice({microLamports:5000})]
 const close=createCloseAccountInstruction(wsol,payer,payer)
 const make=mints=>use.filter(u=>mints.includes(u.mint)&&(u.mint===SOL||!map.get(u.address))).map(u=>u.ix)
 const buy=entry?compile(owner,blockhash,[...budget,...make([...entry.mints,r.mint]),
  SystemProgram.transfer({fromPubkey:payer,toPubkey:wsol,lamports:entry.amount}),createSyncNativeInstruction(wsol),
  entry.ix,leg.ix,close],lookups):null
 const consolidate=holds.items.filter(x=>x.address!==dest.toBase58()).map(x=>createTransferCheckedInstruction(
  pub(x.address),pub(r.mint),dest,payer,x.amount,ctx.baseDecimals,[],pub(TOKEN)))
 const sell=compile(owner,blockhash,[...budget,...make(sale.mints),...consolidate,sale.ix,close],lookups)
 const targets=use.filter(u=>u.mint!==SOL)
 for(const x of holds.items)if(!targets.some(u=>u.address===x.address))targets.push({address:x.address,program:TOKEN,mint:r.mint})
 // Inspect remaining writable accounts for unexpected wallet token accounts before approval.
 const allowed=new Set([owner,wsol.toBase58(),...targets.map(u=>u.address)])
 const others=[...new Set([...(entry?.ix.keys||[]),...sale.ix.keys].filter(x=>x.isWritable).map(x=>x.pubkey.toBase58()).filter(x=>!allowed.has(x)))]
 if(others.length){
  const othersMap=(await multi(rpc,others)).map
  for(const acct of othersMap.values()){
    if(!acct||![SPL,TOKEN].includes(acct.owner))continue
    const raw=keyData(acct,acct.owner)
    requireIt(raw.length<165||key(raw,32)!==owner,'The swap referenced an unrelated token account owned by this wallet.')
  }
 }
 return {buy,sell,born,lastValidBlockHeight,targets,exitReserve}
}
export async function prepare(options){
 try{return await createPlan(options,false)}
 catch(err){
    if(!/too large|single-path|simple, current|simulation failed/.test(err.message))throw err
    return createPlan(options,true)
 }
}
async function createPlan({r,owner,mode,rpc,jup=jupiter,route=0,extra=0,deposit},compact){
 requireIt(['buy','pair','sell'].includes(mode)&&PublicKey.isOnCurve(bytes(owner)))
 requireIt(r.solUsd>0&&r.fx>0&&r.mint!==owner&&r.quoteMint!==owner)
 const ctx=coinStructure(r)
 const ids=[r.registry,r.vault,r.mint,r.quoteMint,ctx.pool,owner]
 const [account,holds]=await Promise.all([multi(rpc,ids),balances(r,owner,rpc)])
 Object.assign(ctx,validateRegistry(r,account.map),{slot:account.slot})
 const funds=account.map.get(owner)
 requireIt(funds?.owner===SYSTEM&&!funds.executable&&funds.data[0]==='','Use a funded, ordinary Solana wallet.')
 const lamports=BigInt(Math.floor(25*SOL_SCALE/r.solUsd))
 const buying=mode!=='sell'
 if(deposit){
   requireIt(mode==='pair'&&deposit.kind==='deposit'&&deposit.slot<=account.slot&&ctx.vaultUnits===deposit.post&&
    Number(deposit.pre)/10**r.decimals*r.fx<5&&Number(deposit.post)/10**r.decimals*r.fx>=5,
    'The vault no longer matches the confirmed deposit.')
   requireIt(holds.total===0n,'The trading budget already holds this coin.')
 }else requireIt(!buying||Number(ctx.vaultUnits)/10**r.decimals*r.fx<5,'The vault is already at $5. Wait for a new round.')
 requireIt(buying||holds.total>0n,'Your wallet has no balance of this coin to sell.')
 requireIt(BigInt(funds.lamports)>(buying?lamports:0n)+20000n,'Insufficient SOL for this order and network fees.')
 const [pool,conversion]=await Promise.all([reserves(r,ctx,account,rpc),buying&&r.quoteMint!==SOL?pathFor(r,ctx,owner,lamports,true,jup,compact):null])
 Object.assign(ctx,pool)
 let amount,sale,plan
 let entry=conversion
 if(r.quoteMint===SOL){
   plan=await directSOL(r,ctx,owner,rpc,lamports,holds,mode,jup)
   amount=plan.amount;sale=plan.sale;entry=plan.entry
 }else{
 const leg=buying?exactBuy(r,ctx,owner,entry.minimum):null
 amount=leg?.exact||0n
 sale=await pathFor(r,ctx,owner,(mode==='buy'?0n:holds.total)+amount,false,jup,compact)
 plan=await makeMessages(r,ctx,owner,rpc,entry,sale,leg,holds)
 }
 const spot=Number(ctx.y)/Number(ctx.x)*r.fx*10**(ctx.baseDecimals-r.decimals)
 const oldUsd=Number(holds.total)/10**ctx.baseDecimals*spot
 const boughtUsd=Number(amount)/10**ctx.baseDecimals*spot
 const gross=25+(mode==='pair'?oldUsd:0)
 const cost=Math.max(0,gross-Number(sale.minimum)/SOL_SCALE*r.solUsd)+r.solUsd*.00003+extra+(25+gross)*route/100
 requireIt(!buying||boughtUsd+oldUsd>=20,'This route would leave less than $20 of the coin at current prices.')
 const out={...plan,mode,owner,r:{...r},ctx,holds,entry,sale,amount,lamports,boughtUsd,oldUsd,cost,extra,route,setup:0}
 const simulated=await simulate(out,buying?'buy':'sell',rpc)
 out.setup=simulated.setup
 return out
}


export async function simulate(plan,side,rpc,minSlot){
 const {r,owner,targets,ctx}=plan
 const ids=[owner,...targets.map(x=>x.address)]
 const before=await multi(rpc,ids,minSlot)
 const wire=base64(plan[side].serialize())
 const result=await rpc('simulateTransaction',wire,ids,before.slot)
 const answer=result.value
 requireIt(!answer.err,'The '+side+' simulation failed. Price, liquidity or account costs changed. Review a new quote.')
 requireIt(answer.accounts?.length===ids.length&&result.context.slot>=before.slot,'Simulation data is incomplete or delayed.')
 const payer=answer.accounts[0],initial=before.map.get(owner)
 requireIt(payer.owner===SYSTEM&&initial.owner===SYSTEM&&payer.data[0]===''&&initial.data[0]==='')
 let delta=0n,setupRaw=0
 for(let i=0;i<targets.length;i++){
   const t=targets[i],a=before.map.get(t.address),z=answer.accounts[i+1]
   if(!a&&!z)continue
   requireIt(!!z,'An existing token account would be closed.')
   const pre=a?tokenInfo(t.address,a,t.program,t.mint,owner):null
   const post=tokenInfo(t.address,z,t.program,t.mint,owner)
   requireIt(!post.delegate&&!post.closeAuthority&&!pre?.delegate&&!pre?.closeAuthority,'A token account has unexpected delegated access.')
   if(!a)setupRaw+=z.lamports
   const change=post.amount-(pre?.amount||0n)
   if(t.mint===r.mint)delta+=change
   else requireIt(change>=0n,'A swap could spend your existing reward or another token.')
 }
 const spent=initial.lamports-payer.lamports
 requireIt(setupRaw>=0&&setupRaw<12000000,'Account setup exceeded the limit.')
 if(side==='buy'){
   requireIt(delta===plan.amount&&spent<=Number(plan.lamports)+setupRaw+15000&&spent>=Number(plan.lamports)-3000000,
     'The simulated coin receive amount or SOL debit differs from the approved order.')
 }else{
   requireIt(delta===-plan.sale.amount&&-spent>=Number(plan.sale.minimum)-setupRaw-15000,
     'The simulated exit does not sell the approved balance for the required SOL minimum.')
 }
 const logs=answer.logs||[]
 requireIt((plan.direct||logs.some(x=>x==='Program '+JUP+' success'))&&logs.some(x=>x==='Program '+(ctx.cp?CPMM:CURVE)+' success'),
  'The verified swap programs did not complete in simulation.')
 return {setup:setupRaw/SOL_SCALE,spent:spent/SOL_SCALE,slot:result.context.slot}
}
export function signingRequest(plan){
 const sides=plan.mode==='pair'?['buy','sell']:[plan.mode]
 // Keep the immutable expected message separate from mutable wallet adapters.
 requireIt(sides.every(k=>plan[k].message.header.numRequiredSignatures===1&&
    plan[k].message.staticAccountKeys[0]?.toBase58()===plan.owner),'The expected account must be the only transaction signer.')
 const expected=sides.map(k=>Buffer.from(plan[k].message.serialize()))
 const copies=sides.map(k=>VersionedTransaction.deserialize(plan[k].serialize()))
 const check=sigs=>{
   requireIt(sigs?.length===sides.length,'The wallet did not approve every transaction.')
   return Object.fromEntries(sigs.map((raw,i)=>{
     const t=VersionedTransaction.deserialize(raw),m=Buffer.from(t.message.serialize())
     requireIt(Buffer.from(raw).equals(Buffer.from(t.serialize()))&&t.signatures.length===1&&m.equals(expected[i])&&
      ed25519.verify(t.signatures[0],expected[i],bytes(plan.owner)),
      'The wallet returned a different or invalid transaction. Nothing was armed.')
     return [sides[i],{wire:Uint8Array.from(raw),signature:bs58.encode(t.signatures[0])}]
   }))
 }
 return {copies,check}
}
export function encoded(signed){return base64(signed.wire)}
export function matchesBalance(plan,hold,side){
 const expected=plan.holds.items.map(x=>({...x}))
 if(side==='sell'&&plan.mode==='pair'){
  const addr=ata(plan.owner,plan.r.mint,TOKEN)
  const item=expected.find(x=>x.address===addr)
  if(item)item.amount+=plan.amount
  else expected.push({address:addr,amount:plan.amount})
 }
 return expected.length===hold.items.length&&expected.every(x=>hold.items.some(y=>x.address===y.address&&x.amount===y.amount))
}
export async function vaultRead(plan,rpc,minSlot){
 const r=plan.r
 const snap=await multi(rpc,[r.vault],minSlot)
 const v=tokenInfo(r.vault,snap.map.get(r.vault),plan.ctx.quoteProgram,r.quoteMint,plan.ctx.vaultOwner)
 return {raw:v.amount,slot:snap.slot}
}
// Decode only a confirmed, matching Stonk.fun registry instruction. An arbitrary vault delta,
// a transfer to a different owner, or an unrelated credit on the same transaction cannot sell.
export function eventFor(plan,tx,sig){
 try{
   const {r,owner,ctx}=plan
   if(!tx||tx.meta?.err||!Number.isSafeInteger(tx.slot)||!Number.isSafeInteger(tx.blockTime)||tx.transaction.signatures[0]!==sig)return
   const msg=tx.transaction.message,meta=tx.meta,keys=msg.accountKeys.map(x=>x.pubkey),idx=keys.indexOf(r.vault)
   const at=(side,index)=>meta[side+'TokenBalances'].find(b=>b.accountIndex===index&&b.mint===r.quoteMint&&b.uiTokenAmount.decimals===r.decimals)
   const prev=at('pre',idx),next=at('post',idx)
   if(!prev||!next||prev.owner!==ctx.vaultOwner||next.owner!==prev.owner)return
   const pre=rawAmount(prev.uiTokenAmount.amount),post=rawAmount(next.uiTokenAmount.amount)
   const res={slot:tx.slot,at:tx.blockTime,pre,post,sig}
   const matches=msg.instructions.map((ix,i)=>({ix,i})).filter(({ix})=>ix.programId===ROUTER)
   if(matches.length!==1)return
   const {ix,i}=matches[0],k=ix.accounts,id=Buffer.from(bs58.decode(ix.data)).subarray(0,8).toString('hex')
   const log=s=>meta.logMessages?.includes('Program log: Instruction: '+s)
   const inner=meta.innerInstructions?.find(g=>g.index===i)?.instructions||[]
   const transfers=inner.filter(x=>x.programId===ctx.quoteProgram&&x.parsed?.type==='transferChecked').map(x=>x.parsed.info)
    .filter(x=>x.mint===r.quoteMint&&x.tokenAmount.decimals===r.decimals)
   if(post>pre&&k[2]===r.mint&&k[3]===r.registry&&k[4]===ctx.coin){
    const curve=!ctx.cp&&id==='f45cfc5435943f74'&&log('ClaimCurve')&&k[5]===ctx.pool&&k[6]===r.quoteMint&&k[8]===r.vault
    const cp=ctx.cp&&id==='f5478d8eff2dd666'&&log('ClaimCpmm')&&k[6]===ctx.pool&&k.slice(12,14).includes(r.quoteMint)&&k[18]===r.vault
    if((curve||cp)&&transfers.some(x=>x.destination===r.vault&&x.authority===ctx.coin&&rawAmount(x.tokenAmount.amount)===post-pre))return {...res,kind:'deposit'}
   }
   if(post>=pre||id!=='fa38422cbdb02e9b'||!log('PayHolders')||k[2]!==r.registry||k[3]!==prev.owner||k[4]!==r.vault||k[5]!==r.quoteMint)return
   for(const t of transfers){
    if(t.source!==r.vault||t.authority!==prev.owner||!k.slice(12).includes(t.destination))continue
    const dest=keys.indexOf(t.destination),before=at('pre',dest),after=at('post',dest)
    if(!after||after.owner!==owner||before&&before.owner!==owner)continue
    const credit=rawAmount(after.uiTokenAmount.amount)-(before?rawAmount(before.uiTokenAmount.amount):0n)
    if(credit>0n&&credit===rawAmount(t.tokenAmount.amount)&&credit<=pre-post)return {...res,kind:'receipt',credit,destination:t.destination}
   }
   return {...res,kind:'otherPayout'}
 }catch{return}
}
export function entryTest(plan,event,row,quote,limits,now=Date.now()/1000){
 const fail=reason=>({ok:false,reason})
 if(!row||!event||event.kind!=='deposit'||row.mint!==plan.r.mint||row.vault!==plan.r.vault||row.registry!==plan.r.registry||
    row.quoteMint!==plan.r.quoteMint||row.unregistered||Math.abs(now-row.at)>6||!(row.fx>0&&row.solUsd>0))return fail('The vault or prices are stale.')
 if(![row.solPriceSlot,row.assetPriceSlot].every(x=>Number.isSafeInteger(x)&&Math.abs(event.slot-x)<=95))return fail('A current asset price could not be verified.')
 const scale=10**row.decimals
 const pot=Number(event.post)/scale*row.fx
 if(!(Number(event.pre)/scale*row.fx<5&&pot>=5))return fail('The deposit did not cross $5.')
 if(now-event.at>7||event.at-now>2)return fail('The confirmed deposit arrived too late.')
 if(!(quote?.quoted&&quote.confirmed&&quote.eligible&&quote.cap>0&&quote.wallets>0&&quote.gain>0&&quote.reward!==null&&
      Math.abs(now-quote.quoteAt)<=20&&Math.abs(now-quote.scanAt)<=24))return fail('No fresh two-way quote and eligible balances.')
 if((limits.cap&&quote.cap>limits.cap)||(limits.holders!=null&&quote.wallets>limits.holders))return fail('The coin exceeded your market cap or holder limit.')
 if(plan.holds.total===0n&&!(quote.total>0))return fail('Holder balances are unavailable.')
 const nominal=Number(plan.lamports)/SOL_SCALE*row.solUsd
 if(nominal>25.00001||nominal<24.75)return fail('SOL moved outside the approved $25 budget.')
 const position=quote.price*Number(plan.amount)/10**plan.ctx.baseDecimals
 const old=quote.price*Number(plan.holds.total)/10**plan.ctx.baseDecimals
 if(!(position>0&&old+position>=20&&quote.total>0))return fail('Approved holdings no longer qualify.')
 const prior=old>=20?old:0
 if(prior>quote.total+.0001)return fail('Holder balances changed.')
 const after=old+position
 const gain=Math.min(quote.gain,.975*(after/(quote.total-prior+after)-prior/quote.total))
 const minReturn=Number(plan.sale.minimum)/SOL_SCALE*row.solUsd
 const gross=nominal+(plan.mode==='pair'?old:0)
 const costs=Math.max(plan.cost,quote.costs,gross-minReturn+.00003*row.solUsd+plan.extra+(nominal+gross)*plan.route/100)+(plan.setup+plan.exitReserve)*row.solUsd
 const net=gain*pot-costs
 if(!(gain>0&&net>0&&Number.isFinite(net)))return fail('Costs exceeded the funded reward after the final check.')
 return {ok:true,net,pot,costs,gain}
}


// Direct SOL pools keep the reward ATA untouched. Each transaction uses a different
// temporary wrapped-SOL account owned by this wallet and immediately returns its SOL.
async function directSOL(r,ctx,owner,rpc,lamports,holds,mode,jup){
 const [info,rent]=await Promise.all([rpc('getLatestBlockhash'),rpc('getMinimumBalanceForRentExemption',165)])
 const {blockhash,lastValidBlockHeight}=info.value,born=Date.now()
 requireIt(Number.isSafeInteger(rent)&&rent>0&&rent<5000000&&ctx.quoteProgram===SPL&&r.decimals===9)
 const payer=pub(owner),base=ata(owner,r.mint,TOKEN),token=pub(TOKEN),target=pub(base)
 const setup=createAssociatedTokenAccountIdempotentInstruction(payer,target,payer,pub(r.mint),token)
 const baseBudget=[ComputeBudgetProgram.setComputeUnitLimit({units:380000}),ComputeBudgetProgram.setComputeUnitPrice({microLamports:8000})]
 const boxes=async(side,input)=>{
   const seed='sr-'+side+'-'+blockhash.slice(0,19)
   const temp=await PublicKey.createWithSeed(payer,seed,pub(SPL))
   const provision=SystemProgram.createAccountWithSeed({fromPubkey:payer,basePubkey:payer,newAccountPubkey:temp,seed,space:165,lamports:rent+Number(input),programId:pub(SPL)})
   return {addr:temp.toBase58(),init:[provision,createInitializeAccount3Instruction(temp,pub(SOL),payer)],close:createCloseAccountInstruction(temp,payer,payer)}
 }
 let buy=null,entry=null,amount=0n
 if(mode!=='sell'){
   const t=await boxes('buy',lamports)
   const leg=exactBuy(r,ctx,owner,lamports,t.addr)
   amount=leg.exact
   buy=compile(owner,blockhash,[...baseBudget,setup,...t.init,leg.ix,t.close],[])
   entry={routes:[],amount:lamports,minimum:lamports}
 }
 const sold=amount+(mode==='buy'?0n:holds.total)
 const q=await jup('build?'+new URLSearchParams({inputMint:r.mint,outputMint:SOL,amount:String(sold),taker:owner,slippageBps:50,wrapAndUnwrapSol:false,onlyDirectRoutes:true,transactionVersion:0}))
 requireIt(q.inputMint===r.mint&&q.outputMint===SOL&&q.swapMode==='ExactIn'&&rawAmount(q.inAmount)===sold&&
  q.routePlan?.length===1&&q.routePlan[0].swapInfo.ammKey===ctx.pool&&q.slippageBps===50&&!q.platformFee&&
  freshBuild(q)&&Math.abs(q.blockhashWithMetadata.lastValidBlockHeight-lastValidBlockHeight)<75,'The direct SOL exit could not be verified.')
 const sale={routes:[ctx.cp?'Raydium CP':'Raydium Launchlab'],amount:sold,out:rawAmount(q.outAmount),minimum:rawAmount(q.outAmount)*995n/1000n}
 requireIt(sale.minimum>0n)
 const t=await boxes('sell',0n)
 const ix=directSale(r,ctx,owner,t.addr,base,sold,sale.minimum)
 const consolidate=holds.items.filter(x=>x.address!==base).map(x=>createTransferCheckedInstruction(
    pub(x.address),pub(r.mint),target,payer,x.amount,ctx.baseDecimals,[],token))
 const sell=compile(owner,blockhash,[...baseBudget,setup,...t.init,...consolidate,ix,t.close],[])
 const targets=[...new Set([base,...holds.items.map(x=>x.address)])].map(address=>({address,program:TOKEN,mint:r.mint}))
 return {buy,sell,born,lastValidBlockHeight,targets,sale,entry,amount,direct:true,exitReserve:0}
}
function directSale(r,ctx,owner,quote,base,units,minimum){
 const {a,z,authority,config,pool,oracle}=ctx
 const accounts=ctx.cp?[owner,authority,config,pool,base,quote,a,z,TOKEN,SPL,r.mint,SOL,oracle]:
  [owner,authority,config,PLATFORM[r.bps],pool,base,quote,a,z,r.mint,SOL,TOKEN,SPL,pda(CURVE,'__event_authority'),CURVE,SYSTEM,
   pda(CURVE,'platform_fee_vault_seed',PLATFORM[r.bps],SOL),pda(CURVE,'creator_fee_vault_seed',ctx.coin,SOL)]
 const writes=ctx.cp?[3,4,5,6,7,12]:[0,4,5,6,7,8,16,17]
 const keys=accounts.map((k,i)=>({pubkey:pub(k),isSigner:i===0,isWritable:writes.includes(i)}))
 const data=Buffer.concat([Buffer.from(ctx.cp?[143,190,90,218,196,30,51,222]:[149,39,222,155,211,124,152,26]),
   u64(units),u64(minimum),ctx.cp?Buffer.alloc(0):u64(0n)])
 return new TransactionInstruction({programId:pub(ctx.cp?CPMM:CURVE),keys,data})
}

// Fixed-purpose messages for the isolated trading account. These never accept an
// instruction array, recipient from a quote, or transaction bytes from an RPC.
export function address(bytes){return pub(bytes).toBase58()}
export function checkAddress(value){
 try{return typeof value==='string'&&address(value)===value&&PublicKey.isOnCurve(bytes(value))&&value!==SYSTEM}catch{return false}
}
export function tokenAddress(owner,mint,program){return ata(owner,mint,program)}
export function transferSol(from,to,lamports,blockhash){
 requireIt(checkAddress(from)&&checkAddress(to)&&from!==to&&Number.isSafeInteger(lamports)&&lamports>0,'Check both Solana addresses and the amount.')
 return compile(from,blockhash,[SystemProgram.transfer({fromPubkey:pub(from),toPubkey:pub(to),lamports})],[])
}
export function message64(t){return base64(t.message.serialize())}
export async function verifiedMarket(r,owner,rpc){
 const ctx=coinStructure(r)
 const state=await multi(rpc,[r.registry,r.vault,r.mint,r.quoteMint],r.slot)
 Object.assign(ctx,validateRegistry(r,state.map),{slot:state.slot})
 return {ctx,r,owner}
}
export async function deliveryCost(r,ctx,main,rpc,allowIssuer=false){
 const dest=ata(main,r.quoteMint,ctx.quoteProgram)
 const {map}=await multi(rpc,[r.quoteMint,dest])
 const meta=mintData(r.quoteMint,map.get(r.quoteMint))
 requireIt(allowIssuer||!meta.freezeAuthority,'This reward issuer can freeze transfers. Your limits exclude it.')
 const target=map.get(dest)
 if(target){
   tokenInfo(dest,target,ctx.quoteProgram,r.quoteMint,main)
   return 10000
 }
 const size=getAccountLenForMint(meta)
 const rent=await rpc('getMinimumBalanceForRentExemption',ctx.quoteProgram===TOKEN?Math.max(170,size+4):size)
 requireIt(Number.isSafeInteger(rent)&&rent>0&&rent<=5000000,'Could not check the cost of receiving this reward.')
 return rent+10000
}
export function inventory(rows,owner){
 const list=[]
 for(const x of rows){
   const program=x.account.owner
   requireIt([SPL,TOKEN].includes(program))
   const mint=key(keyData(x.account,program),0)
   const a=tokenInfo(x.pubkey,x.account,program,mint,owner)
   requireIt(!a.delegate&&!a.closeAuthority,'A trading account has an unexpected authority. Review the budget before continuing.')
   list.push({mint,address:x.pubkey,program,amount:a.amount,rent:x.account.lamports})
 }
 return list
}
// Return existing tokens as tokens. Only this account's own source can be debited.
// Native wrapped SOL closes to the budget during a full return, then travels as SOL.
export async function returnToken(owner,main,source,amount,blockhash,rpc,{sweep=false,minSlot,emptyMint}={}){
 requireIt(checkAddress(owner)&&checkAddress(main)&&owner!==main&&amount>=0n)
 const {mint,address,program}=source
 const dest=ata(main,mint,program)
 const empty=emptyMint&&emptyMint!==mint?ata(owner,emptyMint,TOKEN):null
 const {map}=await multi(rpc,[address,mint,dest,...(empty?[empty]:[])],minSlot)
 const a=tokenInfo(address,map.get(address),program,mint,owner)
 requireIt(!a.delegate&&!a.closeAuthority&&a.amount>=amount&&(!sweep||amount===a.amount),'The trading account balance changed. Check it again.')
 const sender=pub(owner),ixs=[]
 if(empty&&map.get(empty)){
   const old=tokenInfo(empty,map.get(empty),TOKEN,emptyMint,owner)
   if(!old.amount&&!old.delegate&&!old.closeAuthority)ixs.push(createCloseAccountInstruction(pub(empty),sender,sender,[],pub(TOKEN)))
 }
 if(amount>0n&&!(sweep&&mint===SOL&&a.isNative)){
   const meta=mintData(mint,map.get(mint))
   if(map.get(dest))tokenInfo(dest,map.get(dest),program,mint,main)
   else ixs.push(createAssociatedTokenAccountIdempotentInstruction(sender,pub(dest),pub(main),pub(mint),pub(program)))
   ixs.push(createTransferCheckedInstruction(pub(address),pub(mint),pub(dest),sender,amount,meta.decimals,[],pub(program)))
 }
 if(amount===a.amount)ixs.push(createCloseAccountInstruction(pub(address),sender,sender,[],pub(program)))
 requireIt(ixs.length>0)
 return compile(owner,blockhash,ixs,[])
}


// Recount balances at/after the actual deposit. Multiple accounts for one owner
// count once. Never treat an empty or partial result as a one-holder jackpot.
export async function recheckHolders(plan,rpc,slot){
 const {r,ctx}=plan
 const d=await rpc('getProgramAccounts',slot)
 requireIt(d?.context?.slot>=slot&&Array.isArray(d.value)&&d.value.length>0,'Holder data has not caught up with the deposit.')
 const exclude=new Set([pda(CURVE,'vault_auth_seed'),pda(CPMM,'vault_and_lp_mint_auth_seed')])
 const owners=new Map(),accounts=new Set()
 let inventory=0n,supply=0n
 for(const x of d.value){
   const data=keyData(x.account,TOKEN)
   requireIt(data.length===72&&key(data,0)===r.mint&&!accounts.has(x.pubkey),'A holder account did not match this mint.')
   accounts.add(x.pubkey)
   const holder=key(data,32),amount=read64(data,64)
   if(x.pubkey===ctx.a){
     requireIt(holder===ctx.authority&&exclude.has(holder),'The market inventory could not be verified.')
     inventory=amount
   }
   supply+=amount
   if(amount&&!exclude.has(holder))owners.set(holder,(owners.get(holder)||0n)+amount)
 }
 requireIt(inventory>0n&&supply===ctx.supply&&!owners.get(plan.owner),'The supply or trading account balance changed.')
 const scale=10**ctx.baseDecimals
 const price=Number(ctx.y)/Number(ctx.x)*r.fx*10**(ctx.baseDecimals-r.decimals)
 const cap=Number(supply)/scale*price
 const holders=[...owners.values()].map(n=>Number(n)/scale*price).filter(n=>n>=20)
 const total=holders.reduce((a,b)=>a+b,0)
 requireIt(Number.isFinite(cap)&&price>0&&total>0,'Could not verify the eligible holders and market cap.')
 return {slot:d.context.slot,cap,price,total,wallets:holders.length}
}
