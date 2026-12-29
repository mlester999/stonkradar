"""Offline checks of verified public-account layouts and invalid or delayed inputs."""
import base64
import unittest
from unittest.mock import patch
import vaults as v

MINT='2KP156mkU9rmCYBjosQ6QqUpHMi7Q7owkqMPTLnxWHhg'
QUOTE='58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ'
POOL='CfpDckZubvybtWQWbmQAxE9FXqtxJRtWtddFRn9QEhQo'
VAULT='DiQrMShu1aWuyum14B5wbc4GW1exSQzyM7EWXaqhwpBS'
FEE='Dmcqbc6hXqRPtWy9KDB66QqvmLU3pxM7tYax4ojyZbL7'
STATE='DZsKExVaLFRa4JEDdkEYuyThRBXSyuukw7wwNedMeTjc'
AUTH='4MAM8jFHYukbwyiC7LkMm33mT8aLa8E1X2ddM4hKgHLr'
ROW=dict(mint=MINT,pool=POOL,quoteMint=QUOTE,status='new',source='trading-fees',bps=100)
REG=dict(vault=VAULT,registry=STATE,quote=QUOTE,platform=v.PLATFORMS[100],token=v.SPL)
# Mainnet Compute pool and the public registration data (first 168 bytes).
POOL_RAW='9+3j9dfD3kZnBAAAAAAAAPoABgYBAIDGpH6NAwAAeMX7UdECAErSDj7pzwMAt3xpcAAAAADQ1p8ysT4AAB6RtwcAAAAAQeV9PgEAAACjQOcEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAdaLQ8gaO1uzLBj/RIWFCQYoFPfDixMT85zR5ToYdr6ZB7xNUGbdttnRoKXVGh+dC71bTohuswS1vLBQebwQY0hORBLJiZmwd7q63qrgx+4l6sraD35EYsiUmaJiOj+tPPVTr5kgWEtH57aiNvXgeNFvGVruFj0fDA+tvATXIjQzsoBWpkLVMoRTmCIirEMa6+y4cnYC4DOAOc5HKNBRtaLX+nK96JYYUd5d8cDt2MWcuyrhfbFZUdf6owzTvWVvdOigplwBrTQ0NG/v3mM4ipUvLcufMp2X9foSauGtbn0EBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
REG_RAW='vZBcVydQPEATkQSyYmZsHe6ut6q4MfuJerK2g9+RGLIlJmiYjo/rTz1U6+ZIFhLR+e2ojb14HjRbxla7hY9HwwPrbwE1yI0MBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKlB7xNUGbdttnRoKXVGh+dC71bTohuswS1vLBQebwQY0rzoBkur2VuwjfhD15LuPEBvhb9m0/vQFcZprXjkLfkp'

def account(raw):
    return dict(owner=v.CURVE,data=[base64.b64encode(raw).decode(),'base64'])
def token(auth,amount):
    detail=dict(mint=QUOTE,owner=auth,state='initialized',tokenAmount=dict(amount=str(amount),decimals=6))
    return dict(owner=v.SPL,executable=False,data={'parsed':{'info':detail}})
def transfer(kind='ClaimCurve'):
    keys=['signer','router',MINT,STATE,'creator',POOL,QUOTE,'via',VAULT,FEE,v.FEE_AUTH]
    def balance(a,i,n):
        return dict(mint=QUOTE,owner=a,accountIndex=i,uiTokenAmount=dict(amount=str(n)))
    msg=dict(accountKeys=[dict(pubkey=k) for k in keys],instructions=[dict(programId=v.ROUTER,accounts=keys)])
    meta=dict(err=None,logMessages=['Program log: Instruction: '+kind],
            preTokenBalances=[balance(AUTH,8,1000),balance(v.FEE_AUTH,9,99)],
            postTokenBalances=[balance(AUTH,8,999 if kind=='PayHolders' else 1099)])
    return dict(meta=meta,transaction={'message':msg,'signatures':['example']},blockTime=900)

class VaultTests(unittest.TestCase):
    def test_only_supported(self):
        self.assertTrue(v.supported(ROW))
        self.assertTrue(v.supported(dict(ROW,bps=30)))
        for kw in [dict(bps=300),dict(quoteMint=''),dict(source='transfer-tax'),dict(mint='bad')]:
            self.assertFalse(v.supported(dict(ROW,**kw)))
    def test_discover(self):
        valid=dict(pubkey=STATE,account=dict(owner=v.ROUTER,data=[REG_RAW,'base64']))
        with patch.object(v,'rpc',return_value={'value':[valid]}) as rpc:
            self.assertEqual(v.registrations([ROW]),{MINT:REG})
            self.assertEqual(rpc.call_args.args[2]['filters'][1]['memcmp']['offset'],8)
            self.assertEqual(v.registrations([ROW,dict(ROW,mint=POOL)]),{MINT:REG})
            self.assertEqual(rpc.call_args.args[2]['filters'][1]['memcmp']['offset'],40)
            self.assertEqual(v.registrations([dict(ROW,bps=30)]),{})
            valid['account']['owner']=v.CURVE
            self.assertEqual(v.registrations([ROW]),{})
    def test_pool(self):
        raw=base64.b64decode(POOL_RAW)
        parsed=v.parse_curve(account(raw),ROW,6)
        self.assertEqual(parsed['supplyRaw'],10**15)
        self.assertEqual(parsed['totalSellARaw'],793100000000000)
        self.assertEqual(parsed['baseDecimals'],6)
        self.assertEqual(parsed['platform'],REG['platform'])
        self.assertEqual(parsed['curve'],[1004094826.150778,2015.432149])
        self.assertAlmostEqual(parsed['remainingQuote'],5213.934627)
        self.assertFalse(v.parse_curve(account(raw),dict(ROW,status='graduated'),6))
        self.assertFalse(v.parse_curve(account(raw),ROW,8))
        self.assertFalse(v.parse_curve(account(raw),dict(ROW,bps=30),6))
        self.assertFalse(v.parse_curve(dict(account(raw),owner=v.ROUTER),ROW,6))
        for where in [0,17,173,205,237]:
            changed=bytearray(raw);changed[where]^=1
            self.assertFalse(v.parse_curve(account(changed),ROW,6))
    def test_claim(self):
        tx=transfer()
        self.assertEqual(v.curve_fees_or_payout(tx,ROW,REG,'example'),{'feeVault':FEE})
        self.assertFalse(v.curve_fees_or_payout(tx,dict(ROW,status='graduated'),REG,'example'))
        self.assertFalse(v.curve_fees_or_payout(transfer('ClaimCpmm'),ROW,REG,'example'))
        self.assertEqual(v.curve_fees_or_payout(transfer('PayHolders'),ROW,REG,'example'),
                         {'lastPayout':900,'payoutSig':'example'})
        tx['meta']['preTokenBalances'][1]['owner']=AUTH
        self.assertFalse(v.curve_fees_or_payout(tx,ROW,REG,'example'))
    def test_creator_collision(self):
        raw=base64.b64decode(POOL_RAW)
        invalid=set();owners={}
        with patch.object(v,'fee_vaults',return_value=[FEE]):
            self.assertEqual(v.creator_addresses({MINT:raw},owners,invalid),{MINT:FEE})
            self.assertEqual(v.creator_addresses({QUOTE:raw},owners,invalid),{})
            self.assertEqual(invalid,{MINT,QUOTE})
    def test_quote_freshness(self):
        fx={('Jupiter',QUOTE):(.93,900),('Stonk',QUOTE):(.94,990)}
        self.assertEqual(v.price(QUOTE,fx,1000,1000),(.93,'Jupiter'))
        self.assertEqual(v.price(QUOTE,fx,1500,1000),(.94,'Stonk'))
        self.assertEqual(v.price(QUOTE,fx,1500,1200),(None,None))
    def test_capacity(self):
        rows=[dict(ROW,mint=str(i)) for i in range(130)]
        groups=v.batches(rows,{t['mint']:REG for t in rows},{t['mint']:FEE for t in rows})
        self.assertEqual(len(groups),4)
        self.assertTrue(all(k[0]==v.CLOCK and len(k)<=100 for r,k in groups))
        self.assertEqual([row['mint'] for group,_ in groups for row,reg in group],[str(i) for i in range(130)])
    def test_read_balances(self):
        group=v.batches([ROW],{MINT:REG},{MINT:FEE})[0]
        clock={'data':{'parsed':{'info':{'unixTimestamp':1000,'slot':500}}}}
        accts=[clock,token(AUTH,10_000_000),account(base64.b64decode(POOL_RAW)),token(v.FEE_AUTH,2_000_000)]
        response={'context':{'slot':500},'value':accts}
        with patch.object(v,'rpc',return_value=response),patch.object(v.time,'time',return_value=1000):
            def read(fx=None):
                return v.read_group(group,fx or {},{MINT:FEE},{})[0]
            initial=read()
            self.assertEqual(initial[MINT]['units'],10.)
            self.assertFalse(initial[MINT]['unregistered'])
            self.assertIsNone(initial[MINT]['funded'])
            self.assertIsNone(initial[MINT]['fees'])
            priced=read({('Jupiter',QUOTE):(.93,500)})[MINT]
            self.assertAlmostEqual(priced['funded'],9.3)
            self.assertAlmostEqual(priced['fees'],1.86)
            accts[-1]=token(AUTH,3)
            self.assertIsNone(read()[MINT]['feeUnits'])
            accts[1]=None
            self.assertEqual(read(),{})
            clock['data']['parsed']['info']['unixTimestamp']=900
            self.assertRaises(ValueError,read)
    def test_only_verified_fee_accounts(self):
        self.assertEqual(v.quantity(token(v.FEE_AUTH,20000),REG,True),(.02,6))
        bad=token(AUTH,20000)
        self.assertRaises(ValueError,v.quantity,bad,REG,True)
        bad['data']['parsed']['info']['mint']=MINT
        self.assertRaises(ValueError,v.quantity,bad,REG)
    def test_unregistered(self):
        self.assertEqual(v.batches([ROW],{},{}),[])
        self.assertEqual(v.batches([ROW],{MINT:dict(REG,platform=v.PLATFORMS[30])},{}),[])

class PreRegistration(unittest.TestCase):
    def setUp(self):
        self.pool=account(base64.b64decode(POOL_RAW))
        self.clock={'data':{'parsed':{'info':{'unixTimestamp':1000,'slot':500}}}}
        self.accts={v.CLOCK:self.clock,POOL:self.pool,FEE:token(v.FEE_AUTH,2_000_000)}
        self.prices={('Jupiter',QUOTE):(.93,500)}
        self.verified={};self.calls=[]
        def call(method,keys,encoding):
            self.assertEqual(method,'getMultipleAccounts')
            self.assertEqual(encoding,v.PARSED)
            self.calls.append(keys)
            return {'context':{'slot':500},'value':[self.accts.get(k) for k in keys]}
        for target,options in [('fee_vaults',dict(return_value=[FEE])),('rpc',dict(side_effect=call))]:
            p=patch.object(v,target,**options)
            setattr(self,target,p.start())
            self.addCleanup(p.stop)
        t=patch.object(v.time,'time',return_value=1000)
        self.now=t.start()
        self.addCleanup(t.stop)
    def tick(self):
        return v.pre_registration([ROW],self.verified,self.prices)[0]
    def test_single_rpc_and_early_lower_bound(self):
        self.assertFalse(self.tick())
        r=self.tick()[MINT]
        self.assertEqual(self.calls,[[v.CLOCK,POOL],[v.CLOCK,POOL,FEE]])
        self.assertEqual(self.fee_vaults.call_count,1)
        self.assertTrue(r['unregistered'])
        self.assertIsNone(r['vault'])
        self.assertEqual((r['funded'],r['units']),(0.,0.))
        self.assertEqual((r['feeVault'],r['feeUnits']),(FEE,2.))
        self.assertAlmostEqual(r['fees'],1.86)
        self.assertEqual(r['curve'],[1004094826.150778,2015.432149])
        self.assertEqual(r['slot'],500)
        self.assertEqual(r['platform'],v.PLATFORMS[100])
    def test_bad_owner_decimals_mint_or_state(self):
        self.tick()
        for field,bad in [('owner','bad-program'),('executable',True)]:
            self.accts[FEE]=dict(token(v.FEE_AUTH,50),**{field:bad})
            self.assertFalse(self.tick())
        for field,bad in [('owner',AUTH),('mint',MINT),('state','frozen')]:
            self.accts[FEE]=token(v.FEE_AUTH,50)
            self.accts[FEE]['data']['parsed']['info'][field]=bad
            self.assertFalse(self.tick())
        self.accts[FEE]=token(v.FEE_AUTH,50)
        self.accts[FEE]['data']['parsed']['info']['tokenAmount']['decimals']=9
        self.assertFalse(self.tick())
        self.accts[FEE]=None
        self.assertFalse(self.tick())
    def test_fee_key_never_follows_unverified_creator(self):
        self.tick()
        raw=bytearray(base64.b64decode(POOL_RAW));raw[333]^=1
        self.accts[POOL]=account(raw)
        self.fee_vaults.return_value=[None]
        self.assertFalse(self.tick())
        self.assertNotIn(MINT,self.verified)
    def test_missing_price_and_delayed_clock_fail_closed(self):
        self.tick()
        self.prices.clear()
        self.assertFalse(self.tick())
        self.now.return_value=1015
        self.assertRaises(ValueError,self.tick)
    def test_registration_wins_even_if_early_request_started_first(self):
        self.tick()
        updates=self.tick();out=[];balances={}
        v.publish_early(updates,{MINT:REG},balances,out.append)
        self.assertFalse(out)
        self.assertFalse(balances)
        v.publish_early(updates,{},balances,out.append)
        self.assertEqual(len(out),1)
        v.publish_early(updates,{},balances,out.append)
        self.assertEqual(len(out),1)
        self.now.return_value=1015
        v.publish_early(updates,{}, {},out.append)
        self.assertEqual(len(out),1)
    def test_cap_and_filters(self):
        skip=[dict(ROW,status='graduated'),dict(ROW,source='transfer-tax')]
        self.assertEqual(v.pre_registration(skip,self.verified,self.prices),({},0,0))
        self.assertFalse(self.calls)
        items=[dict(ROW,mint=v.pubkey((i+10).to_bytes(32,'big'))) for i in range(80)]
        cache={t['mint']:(None,FEE) for t in items}
        v.pre_registration(items,cache,self.prices)
        self.assertEqual(len(self.calls),1)
        self.assertEqual(len(self.calls[0]),91)

if __name__=='__main__':unittest.main()
