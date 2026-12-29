// Run the actual wallet controller with a local clock, simulated extensions and no network.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const controller=fs.readFileSync(__dirname+'/wallet.js','utf8')
const day=86400000, initial=1740000000000, key='sr.wallet.v2', address='1'.repeat(32)
const settle=()=>new Promise(resolve=>setImmediate(resolve))

class Element {
 children=[]
 listeners={}
 classList={toggle(){}}
 addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
 fire(name,event={}){for(const fn of this.listeners[name]||[])fn(event)}
 append(...items){this.children.push(...items)}
 replaceChildren(){this.children=[]}
 showModal(){this.open=true}
 close(){this.open=false;this.fire('close')}
 removeAttribute(){}
 insertAdjacentHTML(){}
}
function page(name,storage=new Map(),at=initial){
 const elements=new Map()
 function $(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)}
 const document=new Element(),window=new Element(),actions=[],messages=[],stops=[]
 const data={rows:[],state:{},connected:false},time={now:at}
 const accounts=[{address,chains:['solana:mainnet']}]
 document.createElement=()=>new Element()
 const connect=async opts=>{
   actions.push(opts?Object.keys(opts).filter(k=>opts[k]).join(','):'explicit')
   return {accounts,publicKey:address}
 }
 const disconnect=()=>actions.push('disconnect')
 if(name==='Phantom')window.phantom={solana:{isPhantom:true,connect,disconnect}}
 else window.walletRegistry={on(){},get:()=>[{name,chains:accounts[0].chains,accounts,features:{
  'standard:connect':{connect},'standard:disconnect':{disconnect}
 }}]}
 window.botPanel={cancelFunding:reason=>stops.push(reason)}
 const post=async(path,body)=>{
   messages.push({path,...body})
   if(path==='wallet')data.connected=!!body.address
 }
 const sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
 const ctx={window,document,Image:Element,sessionStorage,data,post,client:'test-tab',
   state:data.state,cfg:{held:0},alertKey:'',finite:Number.isFinite,Date:{now:()=>time.now},
   lastMsg:123,render(){},text(){},icon(){return ''},toast(){},short:a=>a,usd:String,$,
   setInterval(){},setTimeout(){},clearTimeout(){},clearInterval(){},
   async fetch(url,opts){messages.push({url,...JSON.parse(opts.body)})}}
 vm.runInNewContext(controller,ctx,{filename:'wallet.js'})
 const update=async()=>{window.renderWallet(data);await settle()}
 return {window,document,storage,data,time,stops,actions,messages,update,
   async connect(){
     await update()
     $('connect').onclick()
     $('providers').children[0].onclick()
     await settle();await update()
     assert.equal(window.srWallet.current()?.owner,address)
   },
   async disconnect(){$('disconnect').onclick();await settle()}}
}

test('refresh reconnects the approved provider without storing an address or requesting a signature',async()=>{
 for(const name of ['Phantom','OKX Wallet','Backpack Wallet','Other Solana wallet']){
   const first=page(name)
   await first.connect()
   assert.deepEqual(first.actions,['explicit'])
   first.window.fire('pagehide')
   assert.equal(first.stops.length,1)
   assert.equal(first.window.srWallet.current(),null)
   assert.deepEqual(first.messages.at(-1),{url:'/api/wallet',address:null})
   assert.equal(first.storage.size,1)
   const hint=JSON.parse(first.storage.get(key))
   assert.deepEqual(Object.keys(hint).sort(),['at','name','provider'])
   assert.equal(hint.name,name)
   assert(!first.storage.get(key).includes(address))
   const next=page(name,first.storage,initial+day-30000)
   await next.update()
   assert.deepEqual(next.actions,[name==='Phantom'?'onlyIfTrusted':'silent'])
   assert.equal(next.window.srWallet.current()?.owner,address)
   assert.equal(next.messages[0].at,initial)
   await next.disconnect()
   assert.equal(next.storage.size,0)
   const again=page(name,next.storage)
   await again.update()
   assert.deepEqual(again.actions,[])
 }
})
test('opening a simulation link defers an approved wallet reconnect until the scanner is visible',async()=>{
 const tab=page('Phantom')
 await tab.connect()
 tab.window.fire('pagehide')
 const sim=page('Phantom',tab.storage)
 sim.window.location={hash:'#simulation'}
 await sim.update()
 assert.deepEqual(sim.actions,[])
 assert.deepEqual(sim.messages,[])
 sim.window.location.hash='#radar'
 await sim.update()
 assert.deepEqual(sim.actions,['onlyIfTrusted'])
})
test('market updates and synthetic events cannot extend the 24-hour inactivity limit',async()=>{
 const tab=page('OKX Wallet')
 await tab.connect()
 tab.time.now+=day-1
 tab.document.fire('keydown',{isTrusted:false})
 await tab.update()
 assert(tab.window.srWallet.current())
 tab.time.now++
 tab.window.fire('focus')
 await settle()
 assert.equal(tab.window.srWallet.current(),null)
 assert.deepEqual(tab.actions,['explicit','disconnect'])
 assert.equal(tab.stops.length,1)
 assert.equal(tab.storage.size,0)
 assert.equal(tab.messages.at(-1).address,null)
})
test('recent input extends the session while another tab and a hidden page defer reconnection',async()=>{
 const tab=page('Backpack Wallet')
 await tab.connect()
 tab.time.now+=day-30000
 tab.document.fire('pointerdown',{isTrusted:true})
 assert.equal(tab.messages.at(-1).path,'activity')
 tab.window.fire('pagehide')
 const resumed=page('Backpack Wallet',tab.storage,initial+day+1)
 resumed.data.elsewhere=true
 await resumed.update()
 resumed.data.elsewhere=false;resumed.document.hidden=true
 await resumed.update()
 assert.deepEqual(resumed.actions,[])
 resumed.document.hidden=false
 resumed.document.fire('visibilitychange')
 await settle()
 assert.deepEqual(resumed.actions,['silent'])
 assert.equal(resumed.messages[0].at,tab.time.now)
 assert(resumed.window.srWallet.current())
})
test('an expired or invalid hint cannot request a wallet on reload',async()=>{
 for(const at of [initial-day,initial+120000,null,'invalid']){
   const saved=new Map([[key,JSON.stringify({provider:'phantom',name:'Phantom',at})]])
   const tab=page('Phantom',saved)
   await tab.update()
   assert.deepEqual(tab.actions,[])
   assert.deepEqual(tab.messages,[])
   assert.equal(saved.size,0)
 }
})
