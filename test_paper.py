"""Public simulation quotes use stored market data, never the user's wallet."""
import unittest
from unittest.mock import patch
import common, market, paper, ranking
from test_flow import ROW, record, transaction
from test_ranking import fixture, quote, holdings
from test_market import NOW, COMPUTE, key


class PaperMarket(unittest.TestCase):
    def setUp(self):
        self.a=a=market.Scanner()
        a.rows[COMPUTE]=fixture(vault=ROW['vault'])
        a.section=[COMPUTE]
        a.bookmarks.holders[COMPUTE]=holdings(1)
        a.bookmarks.routes[COMPUTE,25.]=quote()
        self.quotes=paper.PaperQuotes(a)
        clock=patch('paper.time.time',return_value=NOW)
        self.clock=clock.start()
        self.addCleanup(clock.stop)
        self.addCleanup(a.close)

    def test_no_wallet_or_user_amount_in_public_test_data(self):
        first=self.quotes.market()
        self.a.wallet=key(319)
        self.a.cfg.update(buy=400.,held=30.)
        self.assertEqual(first,self.quotes.market())
        self.assertNotIn(self.a.wallet,str(first))
        self.assertIn('ref',first['rows'][0])
        self.clock.return_value=NOW+25
        self.assertNotIn('ref',self.quotes.market()['rows'][0])

    def test_market_includes_public_reserves_and_correct_quantity_without_addresses_of_holders(self):
        row=self.quotes.market()['rows'][0]
        self.assertEqual(row['depth']['base'],1000000.)
        self.assertEqual(row['depth']['usd'],10000.)
        self.assertEqual(row['depth']['fee'],.013)
        self.assertEqual(row['buyQty'],2400.)
        self.assertNotIn('owners',row['depth'])
        self.a.rows[COMPUTE].update(assetPriceSlot=3710)
        old=self.quotes.market()['rows'][0]
        self.assertNotIn('depth',old)
        self.assertNotIn('buyQty',old)

    def test_graduated_reserves_expire_and_keep_native_decimals(self):
        r=fixture(status='graduated',curve=None,baseDecimals=None)
        h=self.a.bookmarks.holders[COMPUTE]
        info=dict(x=2100,y=50,supply=5000000000000,fee=.01,dec=9,slot=3999)
        h.update(cp=info,cpPool=key(20))
        depth=paper.depth(r,self.a.bookmarks,NOW)
        self.assertEqual(depth['kind'],'cpmm')
        self.assertEqual(depth['supply'],5000)
        self.assertEqual(depth['base'],2100)
        self.assertIsNone(paper.depth(r,self.a.bookmarks,NOW+10))
        h['at']=NOW-26
        self.assertIsNone(paper.depth(r,self.a.bookmarks,NOW))
        h['at']=NOW
        info['slot']=3910
        self.assertIsNone(paper.depth(r,self.a.bookmarks,NOW))
        info.update(slot=4000,x=float('nan'))
        self.assertIsNone(paper.depth(r,self.a.bookmarks,NOW))

    def request(self,kind='ClaimCurve',before=4000000,after=5000000,slot=4000):
        h=dict(record(),slot=slot,blockTime=NOW)
        self.quotes.until=0
        ref=self.quotes.market()['rows'][0]['ref']
        with patch.object(common,'rpc',side_effect=[[h],transaction(h,kind,before,after)]) as rpc:
            out=self.quotes.read('entry' if kind=='ClaimCurve' else 'payout',ref)
            self.assertTrue(all(c.args[0] in ('getSignaturesForAddress','getTransaction') for c in rpc.call_args_list))
            return ref,out

    def test_must_confirm_crossing_and_subsequent_payment(self):
        for changes in [dict(before=5100000),dict(after=4999999),dict(slot=4001),dict(slot=3888)]:
            self.assertEqual(self.request(**changes)[1]['error'],'unverified')
        ref,valid=self.request()
        self.assertEqual(valid['qty'],2400)
        self.assertEqual(valid['solSpent'],.5)
        self.assertEqual(valid['depth']['kind'],'curve')
        self.assertEqual(valid['depositSlot'],4000)
        self.assertEqual(self.request('PayHolders',5000000,0,4000)[1]['error'],'unverified')
        self.assertEqual(self.request('PayHolders',5000000,0,4001)[1]['amount'],5)

    def test_exit_quotes_original_quantity_even_after_the_pot_empties(self):
        ref,entry=self.request()
        self.a.rows[COMPUTE].update(units=0,funded=0,pot=0)
        self.quotes.cache.clear()
        self.quotes.until=0
        with patch.object(ranking,'route',return_value={'outAmount':'481000000'}) as route,\
                patch.object(ranking,'pair_leg',return_value=quote()['pool']):
            result=self.quotes.read('exit',ref)
            route.assert_called_once_with(COMPUTE,ranking.SOL,quote()['units'])
            self.assertEqual(result['sol'],.481)
            self.assertEqual(result['depth']['usd'],10000)
            self.assertAlmostEqual(result['extras'],50*ranking.NETWORK_SOL)
        self.quotes.until=0
        with patch.object(ranking,'route',side_effect=ranking.NoRoute()):
            self.assertEqual(self.quotes.read('exit',ref),{'error':'route'})
        self.a.rows[COMPUTE]['vault']=key(45)
        self.assertEqual(self.quotes.read('exit',ref),{'error':'changed'})

    def test_uncached_and_unopened_inputs_cannot_issue_a_request(self):
        ref=self.quotes.market()['rows'][0]['ref']
        with patch.object(ranking,'route') as route,patch.object(common,'rpc') as rpc:
            for action in ['exit','payout','fund','send','trade']:
                self.assertEqual(self.quotes.read(action,ref),{'error':'unknown'})
            self.assertEqual(self.quotes.read('entry','unknown'),{'error':'unknown'})
            route.assert_not_called()
            rpc.assert_not_called()


if __name__=='__main__':unittest.main()
