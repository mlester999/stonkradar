"""Deterministic $25 ranking, quote, wallet, activity and order transport checks."""
import base64
import time
import unittest
from unittest.mock import patch
import common, flow, market, order_rpc, ranking
from test_market import row, key, NOW, COMPUTE
from test_flow import record


def fixture(**kw):
    data=row(0,bps=30,at=NOW,slot=4000,assetPriceSlot=3997,solPriceSlot=3996,funded=5.,fees=.75,pot=5.75,fx=1.,solUsd=50.,
             baseDecimals=6,decimals=6,supplyRaw=1000000000000,realARaw=200000000000,
             totalSellARaw=800000000000,remainingQuote=20000,curve=[1000000.,10000.],
             vault=key(5),units=5.,registry=key(6))
    data.update(kw)
    return data


def quote(**kw):
    q=dict(at=NOW-2,slot=3999,sol=50.,pool=key(10000),amount=500000000,
           units=2400000000,back=476400000,loss=.0472)
    q.update(kw)
    return q


def holdings(n=42,**kw):
    h=dict(slot=4000,at=NOW-1,cp=None,owners={key(i+1):4800000000 for i in range(n)},
           inventory=800000000000)
    h.update(kw)
    return h


def calc(n=42,**options):
    args=dict(r=fixture(),opts=market.DEFAULT,scan_data=holdings(n),quotes=quote(),now=NOW)
    args.update(options)
    return ranking.evaluate(**args)


class Ranking(unittest.TestCase):
    def test_example_dilution(self):
        full=calc()
        self.assertEqual(full['wallets'],42)
        self.assertAlmostEqual(full['total'],2016.)
        self.assertAlmostEqual(full['topShare'],1/42)
        c=full['calc']
        self.assertAlmostEqual(c['after'],24.)
        self.assertAlmostEqual(c['share'],24/2040)
        self.assertAlmostEqual(c['costs'],1.1815)
        self.assertAlmostEqual(c['added'],5.75*.975*24/2040)
        self.assertAlmostEqual(c['net'],c['added']-c['costs'])
        self.assertTrue(c['net']<0 and not c['covered'])
        self.assertFalse(calc(2)['calc']['covered'])
        self.assertTrue(calc(1)['calc']['covered'])
        self.assertAlmostEqual(calc(1)['calc']['required'],1.1815*3/.975)

    def test_funded_vs_projected(self):
        early=calc(1,r=fixture(funded=1.,fees=4.75))['calc']
        self.assertGreater(early['net'],0)
        self.assertLess(early['fundedNet'],0)
        self.assertFalse(early['covered'])
        unverified=calc(1,r=fixture(unregistered=True))['calc']
        self.assertFalse(unverified['confirmed'])
        self.assertFalse(unverified['covered'])

    def test_zero_and_small_holders(self):
        empty=calc(0)
        self.assertFalse(empty['calc']['confirmed'])
        h=holdings(1)
        h['owners'][key(3)]=100000
        d=calc(scan_data=h)
        self.assertEqual((d['owners'],d['wallets']),(2,1))
        self.assertEqual(d['total'],48)
        self.assertFalse(calc(1,quotes=quote(units=1900000000))['calc']['eligible'])

    def test_connections_use_only_the_change_in_share(self):
        d=calc(2,wallet=key(1))
        self.assertEqual(d['connectedUsd'],48)
        self.assertAlmostEqual(d['calc']['share'],.6)
        self.assertAlmostEqual(d['calc']['gain'],.1*.975)
        self.assertAlmostEqual(calc(1,wallet=key(1))['calc']['added'],0.)
        self.assertFalse(calc(1,wallet=key(1))['calc']['covered'])

    def test_channel_age_gate_and_missing_exit(self):
        for q in [None,dict(at=NOW,error='No verified sell route'),quote(at=NOW-43),quote(slot=3000)]:
            v=calc(1,quotes=q)['calc']
            self.assertFalse(v['quoted'])
            self.assertFalse(v['covered'])
        self.assertIsNone(calc(scan_data=holdings(at=NOW-56))['calc'])
        self.assertIsNone(calc(r=fixture(at=NOW-13))['calc'])
        self.assertIsNone(calc(r=fixture(remainingQuote=2))['calc'])
        self.assertIsNone(calc(r=fixture(realARaw=300000000000))['calc'])

    def test_fee_floor_network_and_user_fees(self):
        c=calc(opts=dict(market.DEFAULT,route=.25,extra=.2),quotes=quote(loss=0))['calc']
        self.assertAlmostEqual(c['costs'],25*(1-.987**2)+.125+.2+.0015)
        self.assertLess(c['net'],0)

    def test_graduated_matching_pool(self):
        cp=dict(x=1000000.,y=10000.,dec=6,fee=.013,supply=1000000000000)
        amount=calc(1,r=fixture(status='graduated',curve=None),scan_data=holdings(1,cp=cp,cpPool=key(10000)))
        self.assertTrue(amount['calc']['confirmed'])
        self.assertEqual(amount['swapPool'],key(10000))
        wrong=calc(1,r=fixture(status='graduated'),scan_data=holdings(1,cp=cp,cpPool=key(12)))
        self.assertIsNone(wrong['calc'])

    def test_fixed_ranking_and_independent_simulator(self):
        a=market.Scanner()
        a.active=COMPUTE;a.rows[COMPUTE]=fixture();a.section=[COMPUTE];a.cfg['buy']=50
        b=a.bookmarks
        b.holders[COMPUTE]=holdings()
        b.routes[COMPUTE,25.]=quote()
        b.routes[COMPUTE,50.]=quote(amount=1000000000,units=4800000000)
        with patch.object(ranking.time,'time',return_value=NOW):
            b.refresh()
            self.assertAlmostEqual(a.snapshot()['rows'][0]['rank']['net'],calc()['calc']['net'])
            self.assertEqual(a.detail['calc']['after'],48)
            a.wallet=key(1);a.owner='client'
            b.refresh()
            self.assertFalse('rank' in a.snapshot('other')['rows'][0])
            self.assertEqual(a.snapshot('other')['state'],{})
            self.assertEqual(a.snapshot('client')['state']['connectedUsd'],48)
        a.close()

    def test_every_nearby_mint_is_scheduled(self):
        a=market.Scanner()
        a.active=key(1)
        for i in range(1,16):
            r=fixture(mint=key(i),pot=4.05 if i<15 else 2)
            a.rows[r['mint']]=r;a.section.append(r['mint'])
        for job in ('scan','quote'):
            touched=set()
            for i in range(14):
                (mint,size),_r=a.bookmarks.select(job,NOW)
                touched.add(mint)
                self.assertEqual(size,25 if job=='quote' else 0)
            self.assertEqual(touched,set(a.section[:-1]))
        a.close()

    def test_positive_alert_other_coin(self):
        a=market.Scanner();a.active=key(888);a.ranking=True;a.cfg['mode']='positive'
        v=fixture(observed=True,rank=ranking.summary(calc(1)))
        a.signal(v,3,NOW)
        self.assertEqual(a.alerts[0]['mint'],COMPUTE)
        self.assertEqual(a.alerts[0]['net'],v['rank']['fundedNet'])
        a.alerts.clear();a.triggered.clear()
        v['rank']['scanAt']=NOW-26
        a.signal(v,3,NOW)
        self.assertFalse(a.alerts)
        a.close()

    def test_deposit_timing_distinguishes_price_changes(self):
        a=market.Scanner();a.section=[COMPUTE];a.rows[COMPUTE]=fixture(units=4,funded=4,pot=4)
        with patch.object(market.time,'time',return_value=NOW):
            a.publish({COMPUTE:fixture(slot=4001,units=4,funded=5.2,fx=1.3)})
            self.assertNotIn('fundedSince',a.rows[COMPUTE])
            a.publish({COMPUTE:fixture(slot=4002,units=4,funded=4)})
            a.publish({COMPUTE:fixture(slot=4003,units=6,funded=6)})
            self.assertEqual(a.rows[COMPUTE]['fundedSince'],NOW)
            a.publish({COMPUTE:fixture(slot=4004,units=.001,funded=.001)})
            self.assertNotIn('fundedSince',a.rows[COMPUTE])
        a.close()

    def test_delay_uses_only_adjacent_matched_balances(self):
        h=flow._History()
        a,b=dict(record(0),blockTime=120,slot=200),dict(record(1),blockTime=104,slot=100)
        h.refs=[a,b]
        h.events={a['signature']:(200,120,dict(kind='paid',at=120,amount=4.,post=1.)),
                  b['signature']:(100,104,dict(kind='claim',at=104,amount=1.5,post=5.))}
        self.assertEqual(h.snapshot()[0]['delay'],16)
        h.events[b['signature']][2]['post']=3
        self.assertNotIn('delay',h.snapshot()[0])
        h.refs=[a,record(2),b]
        h.events[b['signature']][2]['post']=5
        self.assertNotIn('delay',h.snapshot()[0])

    def test_idle_disconnect_no_renewal_from_data(self):
        a=market.Scanner();a.owner='tab';a.wallet=key(25);a.lastActivity=time.time()-86401
        with a.cv:
            self.assertTrue(a.expire_idle())
        self.assertIsNone(a.owner);self.assertIsNone(a.wallet);a.close()


    def test_anonymous_v2_round_trip_includes_route_fee_once(self):
        r=fixture()
        def reply(buy):
            src,dst=(ranking.SOL,COMPUTE) if buy else (COMPUTE,ranking.SOL)
            m_in,m_out=(r['quoteMint'],COMPUTE) if buy else (COMPUTE,r['quoteMint'])
            x,y=(500000000,2400000000) if buy else (2400000000,476400000)
            leg=dict(inputMint=m_in,outputMint=m_out,ammKey=r['pool'],label='Raydium Launchlab')
            return dict(inputMint=src,outputMint=dst,inAmount=str(x),outAmount=str(y),
                        swapMode='ExactIn',slippageBps=50,feeBps=10,taker=None,transaction=None,
                        platformFee={'feeBps':10},routePlan=[dict(bps=10000,swapInfo=leg)])
        with patch.object(ranking,'get',side_effect=[reply(True),reply(False)]) as calls,patch.object(ranking.time,'time',return_value=NOW):
            q=ranking.quote_pair(r,25)
            self.assertAlmostEqual(q['loss'],.0472)
            self.assertEqual(q['slot'],r['slot'])
            self.assertEqual(calls.call_count,2)
            for call in calls.call_args_list:
                url=call[0][0]
                self.assertIn('/swap/v2/order?',url)
                self.assertNotIn('taker',url)
        with patch.object(ranking,'get',return_value=dict(reply(True),taker=key(123))):
            with self.assertRaises(ValueError):ranking.quote_pair(r,25)
        with patch.object(ranking,'get',side_effect=[reply(True),reply(False)]),patch.object(ranking.time,'time',side_effect=[NOW,NOW+12]):
            with self.assertRaises(ValueError):ranking.quote_pair(r,25)

    def test_pool_estimate_includes_both_sides_and_never_grants_a_trade(self):
        q=calc(1,quotes=None)['calc']
        self.assertTrue(q['modeled'])
        self.assertFalse(q['quoted'])
        self.assertGreater(q['costs'],q['fees']+q['extras'])
        self.assertGreater(q['net'],0)
        self.assertFalse(q['covered'])
        bad=calc(1,quotes=dict(at=NOW,error='No verified sell route'))['calc']
        self.assertFalse(bad['modeled'])
        self.assertFalse(bad['covered'])

    def test_background_keyless_window_reserves_review_capacity(self):
        self.assertTrue(all(b.window>60 for b in common._jupiter.values()))
        self.assertLessEqual(sum(b.limit for b in common._jupiter.values()),22)
        budget=common.ReadBudget(1,window=60.5)
        with patch.object(common.time,'monotonic',side_effect=[0.,60.,60.6]),patch.object(common.time,'sleep') as pause:
            budget.wait();budget.wait()
            pause.assert_called_once()
            self.assertEqual(list(budget.stamps),[60.6])

    def test_backup_prices_or_old_quotes_never_activate_automation(self):
        for key in ('assetPriceSlot','solPriceSlot'):
            for bad in (None,3000):
                q=calc(1,r=fixture(**{key:bad}))
                self.assertEqual(q['reason'],'Price refresh due')
                self.assertFalse(q['calc']['covered'])
        self.assertIsNone(calc(1,scan_data=holdings(1,at=NOW+8))['calc'])

    def test_lost_quote_provider_stops_alerts_and_recovers(self):
        a=market.Scanner();a.active=COMPUTE;a.ranking=True;a.cfg['mode']='positive'
        a.rows[COMPUTE]=fixture(observed=True);a.section=[COMPUTE]
        b=a.bookmarks
        b.holders[COMPUTE]=holdings(1)
        b.routes[COMPUTE,25.]=quote()
        with patch.object(ranking.time,'time',return_value=NOW):
            b.route_health(False);b.route_health(False);b.refresh()
            rank=a.rows[COMPUTE]['rank']
            self.assertIn('quotePaused',a.last)
            self.assertFalse(rank['quoted'])
            self.assertFalse(rank['covered'])
            self.assertEqual(rank['reason'],'SOL quotes delayed')
            a.signal(a.rows[COMPUTE],None,NOW)
            self.assertFalse(a.alerts)
            b.route_health(True);b.refresh()
            self.assertNotIn('quotePaused',a.last)
            self.assertTrue(a.rows[COMPUTE]['rank']['covered'])
        a.close()

    def test_payout_index_lag_uses_current_verified_batch(self):
        a=market.Scanner();a.active=COMPUTE
        a.rows[COMPUTE]=fixture(lastPayout=NOW-2)
        a.section=[COMPUTE]
        with patch.object(market.time,'time',return_value=NOW):
            a.history_update(COMPUTE,[dict(kind='paid',at=NOW-4,amount=3.,sig='a'),
                                      dict(kind='paid',at=NOW-5,amount=2.,sig='b')])
            r=a.snapshot()['rows'][0]
            self.assertEqual(r['payoutUsd'],5.)
            self.assertEqual(r['payoutSig'],'a')
            a.rows[COMPUTE]['lastPayout']=NOW
            self.assertNotIn('payoutUsd',a.snapshot()['rows'][0])
        a.close()

    def test_scanner_selects_one_priced_example_then_stays(self):
        a=market.Scanner();a.started=NOW-20
        first,second=key(57),key(58)
        a.groups['new']=[first,second];a.active=first
        a.rows[first]=fixture(mint=first,rank=ranking.summary(calc(15)))
        a.rows[second]=fixture(mint=second,rank=ranking.summary(calc(2)))
        with a.cv,patch.object(market.time,'time',return_value=NOW):
            a.arrange()
            self.assertEqual(a.active,second)
            a.rows[first]['rank']=ranking.summary(calc(1))
            a.arrange()
            self.assertEqual(a.active,second)
        a.close()

    def test_budget_honors_provider_cooldown(self):
        b=common.ReadBudget(3)
        with patch.object(common.time,'monotonic',return_value=14):
            b.wait();b.limited({'Retry-After':'21'})
            self.assertEqual(b.due,35)
            b.limited({'Retry-After':'invalid'})
            self.assertEqual(b.due,35)


class Transport(unittest.TestCase):
    def txn(self,signed):
        blob=bytearray(220)
        blob[0]=1;blob[1]=int(signed);blob[65]=128;blob[66]=1;blob[69]=2
        blob[101]=12
        return base64.b64encode(blob).decode()

    def test_wires_are_bound_to_owner_and_submission_type(self):
        good=order_rpc.arguments('sendTransaction',[self.txn(True)],key(12),fixture())
        self.assertEqual(good[1]['maxRetries'],0)
        self.assertFalse(good[1]['skipPreflight'])
        for method,args in [('sendTransaction',[self.txn(False)]),('simulateTransaction',[self.txn(True),[key(2)],5]),('requestAirdrop',[])]:
            with self.assertRaises(ValueError):order_rpc.arguments(method,args,key(12),fixture())
        with self.assertRaises(ValueError):order_rpc.arguments('sendTransaction',[self.txn(True)],key(13),fixture())
        self.assertEqual(order_rpc.arguments('getTokenAccountsByOwner',[],key(1),fixture())[1]['mint'],COMPUTE)

    def test_blocked_unregistered_or_substituted_coin(self):
        with patch.object(order_rpc,'get',side_effect=AssertionError('No network calls allowed')):
            with self.assertRaises(ValueError):order_rpc.arguments('getSlot',[],key(1),fixture(unregistered=True))
            with self.assertRaises(ValueError):order_rpc.execute(dict(method='getSlot',mint=key(4),owner=key(1),params=[]),key(1),fixture())


if __name__=='__main__':unittest.main()
