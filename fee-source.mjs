import {getProgramDerivedAddress,getAddressDecoder,getAddressEncoder} from '@solana/addresses'
import {readFileSync} from 'node:fs'
const programAddress='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'
// Public addresses only. Verify the pool creator belongs to this coin before resolving its Raydium fee vault.
async function feeAddress(item){
  const keys=Buffer.from(item, 'base64')
  if(keys.length!==96)return null
  const [authority]=await getProgramDerivedAddress({programAddress:'H4WHypLXipT1SZYbfH7SsAwm4iS1khnUuaueWZGHc6tn',seeds:['coin',keys.subarray(64)]})
  if(authority!==getAddressDecoder().decode(keys.subarray(0,32)))return null
  const [fee]=await getProgramDerivedAddress({programAddress,seeds:['creator_fee_vault_seed',keys.subarray(0,32),keys.subarray(32,64)]})
  return fee
}
const requests = JSON.parse(readFileSync(0,'utf8'))
async function cpAddress({config,mint,quote}){
  const encoder=getAddressEncoder()
  const pair=[encoder.encode(mint),encoder.encode(quote)].sort(Buffer.compare)
  const [pool]=await getProgramDerivedAddress({programAddress:'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',seeds:['pool',encoder.encode(config),...pair]})
  return pool
}
Promise.all(requests.map(x=>typeof x==='string'?feeAddress(x):cpAddress(x))).then(addresses=>console.log(JSON.stringify(addresses)))
