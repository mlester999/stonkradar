'use strict'
// The only private key handled here is the independently generated trading account.
// Neither a main wallet secret nor a wallet signature can unlock this file.
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const crypto=require('node:crypto')
const scrypt=require('node:util').promisify(crypto.scrypt)
const sdk=require('./solana.js')
const FORMAT='stonkradar-budget-v1'
const folder=path.join(os.homedir(),...(process.platform==='darwin'?['Library','Application Support','StonkRadar']:['.local','share','stonkradar']))
const filename='budget-v1.json'
function check(ok,why='The budget file is invalid or belongs to a different account.'){
 if(!ok)throw new Error(why)
}
// A budget created before timed exits cannot silently acquire new sell authority.
function validPolicy({owner,lamports,cap,holders,allowIssuer=false,maxWaitSec=0,minCover=1}){
 check(sdk.checkAddress(owner),'Connect an ordinary Solana wallet.')
 check(Number.isSafeInteger(lamports)&&lamports>0&&lamports<=1e12,'Enter a valid SOL budget.')
 check(Number.isSafeInteger(cap)&&cap>=1&&cap<=1e9,'Enter a market cap from $1 to $1 billion.')
 check(holders===null||Number.isSafeInteger(holders)&&holders>=1&&holders<=10000000,'Enter a positive holder limit or leave it empty.')
 check(typeof allowIssuer==='boolean','Check the reward issuer setting.')
 check([0,60,120,180,300,600].includes(maxWaitSec),'Select a supported reward wait time.')
 check([1,2,3].includes(minCover),'Select a supported reward-to-cost ratio.')
 return {owner,lamports,cap,holders,allowIssuer,maxWaitSec,minCover}
}
const b64=b=>b.toString('base64')
const raw=s=>Buffer.from(s,'base64')
function address(key){
 return sdk.address(Buffer.from(crypto.createPublicKey(key).export({format:'jwk'}).x,'base64url'))
}
function validPass(pass){
 check(typeof pass==='string'&&pass.trim().length>=12&&pass.length<=160&&pass.trim()===pass,
       'Use a new budget password with at least 12 characters and no spaces at the ends.')
 check(!/^\[|^[1-9A-HJ-NP-Za-km-z]{64,}$/.test(pass)&&pass.split(/\s+/).length<12,
       'Use a new password. Never type a secret key or wallet recovery phrase.')
}
async function derive(pass,salt){
 validPass(pass)
 return scrypt(pass,salt,32,{N:131072,r:8,p:1,maxmem:192*1024*1024})
}
function envelope(key,salt,state){
 const iv=crypto.randomBytes(12)
 const cipher=crypto.createCipheriv('aes-256-gcm',key,iv)
 cipher.setAAD(Buffer.from(FORMAT))
 const data=Buffer.from(JSON.stringify(state))
 try{
  const payload=Buffer.concat([cipher.update(data),cipher.final()])
  return {format:FORMAT,salt:b64(salt),iv:b64(iv),tag:b64(cipher.getAuthTag()),payload:b64(payload)}
 }finally{data.fill(0)}
}
function parse(encrypted){
 check(encrypted?.format===FORMAT)
 const parts={}
 for(const [name,len] of Object.entries({salt:32,iv:12,tag:16,payload:null})){
  const value=encrypted[name]
  check(typeof value==='string'&&value.length<64000)
  parts[name]=raw(value)
  check(b64(parts[name])===value&&(len===null||parts[name].length===len))
 }
 return parts
}
function make(key,salt,secret,policy,record){
 const wallet=address(secret)
 check(sdk.checkAddress(wallet)&&wallet!==policy.owner)
 function encode(data){
  const pk=secret.export({type:'pkcs8',format:'der'})
  try{return envelope(key,salt,{wallet,policy,key:b64(pk),record:data})}
  finally{pk.fill(0)}
 }
 return {wallet,policy:Object.freeze(policy),record,
  save:()=>encode(record),
  // Portable copies can recover assets only. They cannot reactivate a stale strategy.
  backup:()=>encode({recovery:true}),
  sign(tx){
    check(tx.message.header.numRequiredSignatures===1&&tx.message.staticAccountKeys[0]?.toBase58()===wallet,'Only the trading account may sign this transaction.')
    const signature=crypto.sign(null,tx.message.serialize(),secret)
    tx.addSignature(tx.message.staticAccountKeys[0],signature)
    const req=sdk.signingRequest({owner:wallet,mode:'buy',buy:tx})
    return req.check([tx.serialize()]).buy
  },
  destroy(){key.fill(0);secret=null}
 }
}
async function create(pass,settings){
 const policy=validPolicy(settings)
 const salt=crypto.randomBytes(32)
 const key=await derive(pass,salt)
 const {privateKey}=crypto.generateKeyPairSync('ed25519')
 return make(key,salt,privateKey,policy,{cycles:0})
}
async function unlock(encrypted,pass){
 const {salt,iv,tag,payload}=parse(encrypted)
 const key=await derive(pass,salt)
 let body
 try{
  const decipher=crypto.createDecipheriv('aes-256-gcm',key,iv)
  decipher.setAAD(Buffer.from(FORMAT))
  decipher.setAuthTag(tag)
  body=Buffer.concat([decipher.update(payload),decipher.final()])
  const obj=JSON.parse(body.toString('utf8'))
  const pk=raw(obj.key)
  let secret
  try{secret=crypto.createPrivateKey({key:pk,type:'pkcs8',format:'der'})}finally{pk.fill(0)}
  check(secret.asymmetricKeyType==='ed25519'&&address(secret)===obj.wallet)
  return make(key,salt,secret,validPolicy(obj.policy),obj.record)
 }catch{
  key.fill(0)
  throw new Error('Could not unlock this budget. Check the file and password.')
 }finally{body?.fill(0)}
}
// The active file includes the encrypted pending-signature journal. Always replace
// it atomically *before* a signature leaves the process. Never persist signed wires.
function disk(dir=folder){
 const file=path.join(dir,filename)
 function write(encrypted,exclusive){
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  check(fs.lstatSync(dir).isDirectory(),'Choose a private local folder for the budget.')
  fs.chmodSync(dir,0o700)
  const tmp=file+'.'+crypto.randomUUID()
  const fd=fs.openSync(tmp,'wx',0o600)
  try{
   fs.writeFileSync(fd,JSON.stringify(encrypted)+'\n')
   fs.fsyncSync(fd)
   if(exclusive)fs.linkSync(tmp,file)
   else fs.renameSync(tmp,file)
   const folderFd=fs.openSync(dir,'r')
   try{fs.fsyncSync(folderFd)}finally{fs.closeSync(folderFd)}
  }finally{fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
 }
 return {
  exists:()=>fs.existsSync(file),
  load(){
    const stat=fs.lstatSync(file)
    check(stat.isFile()&&stat.size<=68000)
    return JSON.parse(fs.readFileSync(file,'utf8'))
  },
  write,
  retire(){fs.renameSync(file,path.join(dir,'closed-'+crypto.randomUUID()+'.json'))}
 }
}
module.exports={create,unlock,disk,check,validPolicy,validPass,folder}
