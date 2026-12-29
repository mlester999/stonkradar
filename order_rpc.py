"""A minimal Solana transport for one connected, same-origin tab.

The app never has a private key. During review the browser asks for public reads and an
unsigned simulation. Only a wallet-signed transaction can be submitted to the cluster.
No RPC payload is ever saved or logged here.
"""
from common import get, RPC, valid_wallet, pubkey, check
import base64
import re
from urllib.error import HTTPError

SIG=re.compile('[1-9A-HJ-NP-Za-km-z]{85,88}')
CONFIRMED={'commitment':'confirmed'}
class OrderUnavailable(Exception): pass

def key_list(values,maximum):
    check(isinstance(values,list) and 0<len(values)<=maximum and all(valid_wallet(x) for x in values))
    return values

def wire(raw,owner,signed):
    buf=base64.b64decode(raw,validate=True)
    # v0 with exactly one signature, an inline static fee payer, and a bounded message.
    check(135<len(buf)<=1232 and buf[0]==1 and buf[65:67]==b'\x80\x01' and buf[67]==0)
    check(0<buf[69]<128 and len(buf)>70+buf[69]*32+32)
    check(pubkey(buf[70:102])==owner and any(buf[1:65])==signed)
    return raw

def arguments(method,p,owner,r):
    check(type(p) is list and valid_wallet(owner) and r.get('source')=='trading-fees' and r.get('vault') and not r.get('unregistered'))
    if method in ('getLatestBlockhash','getBlockHeight','getSlot') and not p:return [CONFIRMED]
    if method=='getMinimumBalanceForRentExemption' and len(p)==1:
        check(type(p[0]) is int and 82<=p[0]<=4096)
        return [p[0],CONFIRMED]
    if method=='getMultipleAccounts' and len(p) in (1,2):
        opt=dict(CONFIRMED,encoding='base64')
        if len(p)==2:
            check(type(p[1]) is int and 0<=p[1]<2**53)
            opt['minContextSlot']=p[1]
        return [key_list(p[0],90),opt]
    if method=='getTokenAccountsByOwner' and len(p)<=1:
        opt=dict(CONFIRMED,encoding='base64')
        if len(p):
            check(type(p[0]) is int and 0<=p[0]<2**53)
            opt['minContextSlot']=p[0]
        return [owner,dict(mint=r['mint']),opt]
    if method=='getSignaturesForAddress' and not p:
        return [r['vault'],dict(CONFIRMED,limit=10)]
    if method=='getTransaction' and len(p)==1 and SIG.fullmatch(p[0]):
        return [p[0],dict(CONFIRMED,encoding='jsonParsed',maxSupportedTransactionVersion=0)]
    if method=='getSignatureStatuses' and len(p)==1 and SIG.fullmatch(p[0]):
        return [[p[0]],dict(searchTransactionHistory=False)]
    if method=='simulateTransaction' and len(p)==3:
        check(type(p[2]) is int and 0<p[2]<2**53)
        return [wire(p[0],owner,False),dict(CONFIRMED,encoding='base64',sigVerify=False,
                minContextSlot=p[2],replaceRecentBlockhash=False,innerInstructions=True,accounts=dict(encoding='base64',addresses=key_list(p[1],16)))]
    if method=='sendTransaction' and len(p)==1:
        return [wire(p[0],owner,True),dict(encoding='base64',skipPreflight=False,preflightCommitment='confirmed',maxRetries=0)]
    raise ValueError('Unsupported order request')

def execute(body,owner,selected):
    method=body['method']
    check(body['mint']==selected['mint'] and body['owner']==owner)
    params=arguments(method,body['params'],owner,selected)
    try:
        q=get(RPC,dict(jsonrpc='2.0',id=3,method=method,params=params),attempts=1)
    except HTTPError as e:
        if e.code==429:raise OrderUnavailable('Solana rate limit reached. Wait for fresh data and review again.')
        raise OrderUnavailable('Solana is temporarily unavailable.')
    except Exception:
        raise OrderUnavailable('Solana did not respond. Check your wallet before trying again.')
    err=q.get('error')
    if err:
        if err.get('code')==429:raise OrderUnavailable('The Solana connection is busy. Try again shortly.')
        if err.get('code')==-32002:raise OrderUnavailable('Solana rejected the transaction in preflight. Review a new quote.')
        raise OrderUnavailable('The Solana node could not verify this order.')
    check('result' in q)
    return dict(result=q['result'])
