'use strict'
// The subscription only wakes the existing checks. It cannot supply a trade,
// a recipient, or proof of a reward. HTTP polling continues in parallel.
const WSS='wss://api.mainnet-beta.solana.com'
class AccountFeed{
 constructor(notify,open=url=>new WebSocket(url),clock=()=>Date.now()){
   this.notify=notify;this.open=open;this.clock=clock
   this.desired=new Set();this.inflight=new Map();this.live=new Map()
   this.socket=null;this.id=0;this.next=0;this.since=0
 }
 update(keys){
   this.desired=new Set(keys.slice(0,6))
   if(!this.desired.size){this.close();return}
   if(this.socket&&this.socket.readyState===0&&this.clock()-this.since>10000)this.close(12000)
   if(!this.socket&&this.clock()>=this.next)this.start()
   this.sync()
 }
 start(){
   let ws
   try{ws=this.open(WSS)}catch{this.next=this.clock()+20000;return}
   this.since=this.clock();this.socket=ws
   ws.onopen=()=>{if(ws===this.socket)this.sync()}
   ws.onerror=ws.onclose=()=>{if(ws===this.socket)this.close(12000)}
   ws.onmessage=e=>{
     if(ws!==this.socket||typeof e.data!=='string'||e.data.length>65536)return
     try{
      const r=JSON.parse(e.data)
      if(r.id!=null){
        const addr=this.inflight.get(r.id)
        if(!addr)return
        this.inflight.delete(r.id)
        if(!Number.isSafeInteger(r.result)){this.close(15000);return}
        this.live.set(r.result,addr);this.sync()
        return
      }
      if(r.method!=='accountNotification')return
      const addr=this.live.get(r.params?.subscription)
      const {context,value}=r.params?.result||{}
      if(!addr||!this.desired.has(addr)||!Number.isSafeInteger(context?.slot))return
      const info=value?.data?.parsed?.info
      if(value?.executable||info?.state!=='initialized'||!/^[0-9]{1,20}$/.test(info.tokenAmount?.amount||''))return
      this.notify(addr,context.slot,info)
     }catch{/* Ignore incomplete messages. Polling is independent. */}
   }
 }
 sync(){
   if(this.socket?.readyState!==1)return
   try{
    for(const [id,addr] of this.live){
     if(this.desired.has(addr))continue
     this.socket.send(JSON.stringify({jsonrpc:'2.0',id:++this.id,method:'accountUnsubscribe',params:[id]}))
     this.live.delete(id)
    }
    const existing=new Set([...this.live.values(),...this.inflight.values()])
    for(const addr of this.desired){
     if(existing.has(addr)||this.inflight.size>=6)continue
     this.inflight.set(++this.id,addr)
     this.socket.send(JSON.stringify({jsonrpc:'2.0',id:this.id,method:'accountSubscribe',
        params:[addr,{encoding:'jsonParsed',commitment:'confirmed'}]}))
    }
   }catch{this.close(15000)}
 }
 close(backoff=0){
   const ws=this.socket;this.socket=null
   this.live.clear();this.inflight.clear()
   if(backoff)this.next=this.clock()+backoff
   try{ws?.close()}catch{}
 }
}
module.exports={AccountFeed}
