"""Offline tests of representative LaunchLab curve data and public quote routing."""
import base64
import time
import unittest
from unittest.mock import patch
from urllib.parse import urlparse, parse_qs
from urllib.error import HTTPError

import estimate as e


def record(owner, raw, vault='other'):
    b = bytes([owner])*32 + raw.to_bytes(8, 'little')
    return {'pubkey':vault, 'account': {'data':[base64.b64encode(b).decode(), 'base64']}}


class Details(unittest.TestCase):
    def setUp(self):
        self.row = dict(mint='asset', pool='pair', quoteMint='quote', source='trading-fees',
                        bps=100, status='new', vault='fund', funded=40, fx=1.,
                        slot=1000, at=time.time(), curve=[1e9, 2000], decimals=6,
                        baseDecimals=6, supplyRaw=10**15, realARaw=10**14, remainingQuote=2100,
                        totalSellARaw=793100000000000, platform=e.TIERS[100][0],
                        vaultA='launchvault', pot=50)
        self.accounts = dict(context=dict(slot=1001), value=[
            record(1, 9 * 10**14, 'launchvault'),
            record(2, 6 * 10**12), record(2, 4 * 10**12), # exactly $20 jointly
            record(3, 2 * 10**12), # not eligible
            record(4, 88 * 10**12)])
        self.clear()
        self.addCleanup(self.clear)
        self.gpa = self.enter('rpc', return_value=self.accounts)
        self.enter('pubkey', side_effect=lambda b: e.POOL_OWNER if b[0]==1 else str(b[0]))
        self.jup = self.enter('get', side_effect=self.quote)

    def clear(self):
        e._cache.clear()
        e._after.clear()

    def enter(self, name, **kw):
        p=patch.object(e, name, **kw)
        self.addCleanup(p.stop)
        return p.start()

    def quote(self, url):
        req = {k:v[0] for k,v in parse_qs(urlparse(url).query).items()}
        self.assertEqual(req['onlyDirectRoutes'], 'true')
        entry = req['inputMint']=='quote'
        scale = 10**self.row['decimals']
        buy = 25 / self.row['fx']
        spend = buy * (1-e.TIERS[self.row['bps']][1])
        out = int(10**15 * spend / (2000 + spend)) if entry else int(.94*buy*scale)
        return dict(inputMint=req['inputMint'], outputMint=req['outputMint'],
                    inAmount=req['amount'], outAmount=out, contextSlot=1002,
                    routePlan=[{'swapInfo':{'ammKey':'pair'}}])

    def test_pre_registration_never_claims_funding(self):
        self.row.update(vault=None, unregistered=True, funded=0, fees=50, feeVault='verified')
        calc=e.estimate(self.row,{'buy':25})['calc']
        self.assertTrue(calc['quoted'])
        self.assertGreater(calc['added'],0)
        self.assertEqual(calc['settled'],0.)
        self.assertFalse(calc['covered'])

    def test_aggregate_and_costs(self):
        s=e.estimate(self.row, {'buy':25, 'extra':.12, 'route':1})
        self.assertEqual(s['wallets'], 2)
        self.assertAlmostEqual(s['total'],196)
        self.assertTrue(s['calc']['covered'])
        self.assertAlmostEqual(s['calc']['costs'],1.5+.5+.12)
        self.assertAlmostEqual(s['calc']['fees'],25*(1-.9775**2))
        self.assertAlmostEqual(s['calc']['settled'],.975*40*s['calc']['share'])
        self.assertAlmostEqual(s['calc']['added'],.975*50*s['calc']['share'])
        self.assertAlmostEqual(s['calc']['required'],s['calc']['costs']/(.975*s['calc']['share']))
        self.assertAlmostEqual(s['calc']['net'],s['calc']['added']-s['calc']['costs'])
        self.assertEqual(self.gpa.call_args.args[2]['dataSlice'],{'offset':32,'length':40})
        self.assertEqual(self.gpa.call_args.args[2]['filters'][0]['memcmp']['bytes'],'asset')

    def test_existing_holders(self):
        s=e.estimate(self.row,{},'2')
        self.assertEqual(s['connectedTokens'],10**7)
        self.assertAlmostEqual(s['connectedUsd'],20)
        self.assertAlmostEqual(s['calc']['added'], s['calc']['full']-20/196*50*.975)
        c=e.estimate(self.row,{},'3')
        self.assertAlmostEqual(c['connectedUsd'],4)
        self.assertAlmostEqual(c['calc']['full'],c['calc']['added'])
        d=e.estimate(self.row,{},'unknown')
        self.assertEqual(d['connectedTokens'],0)
        self.assertIsNone(e.estimate(self.row,{})['connectedTokens'])
        self.assertEqual(self.jup.call_count,2)
        self.assertEqual(self.gpa.call_count,1)

    def test_30bps_and_decimals(self):
        for dec in (6,8,9):
            self.clear()
            self.row.update(bps=30, platform=e.TIERS[30][0], decimals=dec, fx=.5)
            s=e.estimate(self.row,{})
            self.assertTrue(s['calc']['quoted'])
            self.assertAlmostEqual(s['calc']['fees'],25*(1-.987**2))
            self.assertIn('amount='+str(50*10**dec),self.jup.call_args_list[-2].args[0])
            self.assertAlmostEqual(s['calc']['costs'],1.5)

    def test_no_reuse_across_orders_and_mints(self):
        c=e.estimate(self.row,{})['calc']
        self.assertTrue(c['quoted'])
        self.assertFalse(e.estimate(self.row,{'buy':35})['calc']['quoted'])
        self.assertEqual(self.jup.call_count,2)
        self.assertIsNone(e.estimate(dict(self.row,mint='new'),{})['calc'])
        self.assertEqual(self.gpa.call_count,1)

    def test_floor_and_uncollected(self):
        a=e.estimate(self.row,dict(buy=10))['calc']
        self.assertEqual(a['added'],0)
        self.assertIsNone(a['required'])
        self.assertFalse(a['eligible'])
        self.clear()
        c=e.estimate(dict(self.row, funded=4),{})['calc']
        self.assertGreater(c['net'],0)
        self.assertFalse(c['covered'])

    def test_wrong_market_and_stale(self):
        for changes in [dict(status='graduated'),dict(curve=None),dict(source='transfer-tax'),
                        dict(communityMode={'shareBps':3300}),dict(funded=float('nan')),
                        dict(at=time.time()-100),dict(fx=None),dict(remainingQuote=1),
                        dict(platform='wrong'),dict(bps=60),dict(vault=None)]:
            self.assertIsNone(e.estimate(dict(self.row,**changes),{})['calc'])
        self.assertEqual(self.gpa.call_count,0)
        self.assertEqual(self.jup.call_count,0)

    def test_holder_issues(self):
        self.accounts['context']['slot']=100
        self.assertIsNone(e.estimate(self.row,{})['calc'])
        self.clear()
        self.accounts['context']['slot']=1000
        self.accounts['value'].pop()
        self.assertIsNone(e.estimate(self.row,{})['calc'])
        self.assertEqual(self.jup.call_count,0)

    def test_failed_or_wrong_pool_quote(self):
        def changed(url):
            d=self.quote(url)
            d['routePlan'][0]['swapInfo']['ammKey']='another'
            return d
        self.jup.side_effect=changed
        c=e.estimate(self.row,{})['calc']
        self.assertFalse(c['covered'])
        self.assertFalse(c['quoted'])
        self.clear()
        self.jup.side_effect=HTTPError('',429,'Rate limited',{'Retry-After':'45'},None)
        c=e.estimate(self.row,{})['calc']
        self.assertFalse(c['covered'])
        self.assertGreater(e._after['quote']-time.monotonic(),40)

    def test_ignore_delayed_quote(self):
        def stale(url):
            d=self.quote(url)
            d['contextSlot']=800
            return d
        self.jup.side_effect=stale
        s=e.estimate(self.row,{})
        self.assertEqual(s['quoteState'],'stale')
        self.assertFalse(s['calc']['covered'])

if __name__ == '__main__':
    unittest.main()
