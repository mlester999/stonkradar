"""Offline integration checks of marketplace merging, watchlists, alerts and tab visibility."""
import json
import unittest
from unittest.mock import patch

import common
import market

NOW = 1_798_463_200
COMPUTE = market.COMPUTE
QUOTE = '58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ'


def key(n):
    return common.pubkey(int(n).to_bytes(32, 'big'))


def row(i=0, **changes):
    entry = dict(mint=key(i) if i else COMPUTE, quoteMint=QUOTE, quoteSymbol='FRONTIER',
                 pool=key(10000+i), symbol='Compute', name='ComputeCoin',
                 created=NOW - 1000 + i, status='new', pending=False,
                 source='trading-fees', bps=100, cap=5000., volume=200.)
    entry.update(changes)
    return entry


class Market(unittest.TestCase):
    def setUp(self):
        clock = patch.object(market.time, 'time', return_value=NOW)
        self.now = clock.start()
        self.addCleanup(clock.stop)
        guard = patch.object(market, 'get', side_effect=AssertionError('Unexpected network access'))
        self.get = guard.start()
        self.addCleanup(guard.stop)
        self.s = market.Scanner()
        self.addCleanup(self.s.close)
        self.slot = 2000

    def sample(self, funded, fees=0., mint=COMPUTE, **changes):
        self.slot += 1
        data = dict(slot=self.slot, at=int(self.now.return_value), vault=key(5555),
                    units=funded, funded=funded, fees=fees, fx=1., curve=[10000., 300.])
        data.update(changes)
        self.s.publish({mint:data})

    def alerts(self):
        return [a['kind'] for a in self.s.alerts]

    def test_paper_journal_separate_from_notification_modes_and_price_ticks(self):
        self.s.cfg.update(mode='off',second=False)
        self.s.merge('new',[row()])
        self.sample(4.4,registry=key(77))
        self.sample(5.5,units=4.4,fx=1.25)
        self.sample(5.6,units=4.48,fx=1.25)
        self.sample(4.48)
        self.assertEqual(self.s.paper_seq,0)
        self.sample(5.2)
        self.sample(5.25)
        self.sample(.01)
        self.assertEqual(self.s.paper_seq,1)
        self.assertEqual(self.s.paper_deposits[0]['funded'],5.2)
        self.assertEqual(self.s.paper_deposits[0]['mint'],COMPUTE)
        self.assertEqual(self.alerts(),[])
        self.now.return_value+=10
        self.sample(6.)
        self.assertEqual(self.s.paper_deposits[-1]['gap'],10)
        self.assertEqual(self.s.paper_seq,2)
        self.assertNotIn('fundedSince',self.s.rows[COMPUTE])

    def test_paper_journal_has_no_preloaded_or_unregistered_entries(self):
        self.s.merge('new',[row()])
        self.sample(6.,registry=key(22))
        self.sample(.2)
        self.sample(7.,vault=key(33))
        self.assertEqual(self.s.paper_seq,0)

    def test_public_fee_account_precedes_first_payout_vault(self):
        self.s.merge('stream',[row(created=NOW,stream=True,pending=True)])
        self.sample(0.,3.1,vault=None,unregistered=True)
        self.sample(0.,4.2,vault=None,unregistered=True)
        self.assertEqual(self.alerts(),['near'])
        self.assertTrue(self.s.alerts[0]['early'])
        self.sample(4.2,0.,unregistered=False)
        self.assertFalse(any(m['kind']=='in' for m in self.s.moves))
        self.sample(0.,3.8,vault=None,unregistered=True)
        self.assertEqual(self.s.selected()['funded'],4.2)
        self.sample(5.,0.,unregistered=False)
        self.assertEqual(self.alerts(),['funded','near'])

    def test_mints_not_symbols_define_identity(self):
        self.s.merge('new', [row(), row(), row(1)])
        self.s.merge('volume', [row(1), row()])
        self.assertEqual(len(self.s.rows), 2)
        self.assertEqual(set(self.s.section), {COMPUTE, key(1)})
        self.assertEqual(len(self.s.catalog()), 2)
        self.assertEqual(len(self.s.snapshot()['rows']), 2)
        self.sample(1.5)
        self.sample(3.8, mint=key(1))
        self.assertEqual(self.s.rows[COMPUTE]['funded'], 1.5)
        self.assertEqual(self.s.rows[key(1)]['funded'], 3.8)
        self.sample(4.2, mint=key(1))
        self.assertEqual(self.s.alerts[0]['mint'], key(1))
        self.assertEqual(self.s.active, COMPUTE)

    def test_pins_and_selected_precede_high_volume(self):
        self.s.merge('volume', [row(i) for i in range(market.LIMIT+14)])
        with self.s.cv:
            self.s.pins = [key(140), key(137)]
            self.s.select(key(139))
            self.s.arrange()
        self.assertEqual(self.s.section[:4], [key(139),key(140),key(137),COMPUTE])
        self.assertEqual(len(set(self.s.section)), market.LIMIT)
        self.assertEqual(len(self.s.section), market.LIMIT)
        self.assertEqual(self.s.catalog()[0]['mint'], key(139))

    def test_stream_then_index_preserves_signature_and_earliest_creation(self):
        self.s.cfg['launch'] = True
        first = row(created=NOW, pending=True, stream=True, signature='first', volume=None)
        self.s.merge('stream', [first])
        self.s.merge('new', [row(created=NOW+40, symbol='Official', volume=850.)])
        merged = self.s.rows[COMPUTE]
        self.assertTrue(merged['stream'])
        self.assertFalse(merged['pending'])
        self.assertEqual(merged['created'], NOW)
        self.assertEqual(merged['signature'], 'first')
        self.assertEqual(merged['symbol'], 'Official')
        self.assertEqual(merged['volume'], 850.)
        self.assertEqual(len(self.s.rows),1)
        self.assertEqual(self.alerts(), ['launch'])
        self.assertEqual([m['kind'] for m in self.s.moves], ['launch'])

    def test_late_stream_cannot_regress_indexed_market(self):
        self.s.merge('volume', [row(status='graduated', volume=1000.)])
        self.s.merge('stream', [row(created=NOW, stream=True, pending=True, bps=30, volume=1.)])
        r = self.s.selected()
        self.assertEqual((r['status'],r['bps'],r['volume']), ('graduated',100,1000.))
        self.assertFalse(r['pending'])
        self.assertTrue(r['stream'])

    def test_mismatched_pool_or_quote_rejected(self):
        self.s.merge('new',[row()])
        self.s.merge('stream',[row(pool=key(999),symbol='wrong pool')])
        self.s.merge('stream',[row(quoteMint=key(999),symbol='wrong quote')])
        self.assertEqual(self.s.selected()['symbol'],'Compute')
        self.assertEqual(self.s.selected()['quoteMint'],QUOTE)
        self.assertEqual(self.s.selected()['pool'],row()['pool'])

    def test_unsupported_models_do_not_enter_vault_scan(self):
        self.s.merge('new',[row(),row(1,source='transfer-tax'),row(2,bps=300),
                            row(3,source='standard'),row(4,source='unknown'),row(5,bps=30)])
        self.assertEqual(set(self.s.section),{COMPUTE,key(5)})
        self.assertEqual(len(self.s.newest),6)

    def test_merge_graduation_drops_old_curve_estimate(self):
        self.s.merge('new',[row()])
        self.sample(2.,5.)
        self.s.detail = dict(asOf=NOW, connectedTokens=3.)
        self.assertTrue(self.s.snapshot()['state'])
        self.s.merge('volume',[row(status='graduated')])
        self.assertFalse(self.s.selected().get('curve'))
        self.assertIsNone(self.s.selected().get('fees'))
        self.assertFalse(self.s.snapshot()['state'])

    def test_default_mode_does_not_replay_funded_at_boot(self):
        self.s.merge('volume',[row()])
        self.sample(8.)
        self.sample(8.1)
        self.sample(9.)
        self.assertFalse(self.s.alerts)

    def test_once_per_crossing_and_after_vault_outflow(self):
        self.s.merge('new',[row()])
        self.sample(3.,.5)
        self.sample(3.,1.)
        self.sample(3.,1.7)
        self.assertEqual(self.alerts(),['near'])
        self.sample(5.)
        self.sample(5.2)
        self.assertEqual(self.alerts(),['funded','near'])
        self.sample(.01)
        self.sample(4.1)
        self.assertEqual(len(self.s.alerts),2)
        self.now.return_value += 9
        self.sample(4.2)
        self.assertEqual(self.alerts(),['near','funded','near'])

    def test_arm_requires_confirmed_anchor_and_minimum_elapsed(self):
        self.s.merge('new',[row()])
        self.s.cfg['arm']=240
        self.sample(2.)
        self.sample(4.1)
        self.sample(4.2,lastPayout=NOW-239)
        self.assertFalse(self.s.alerts)
        self.now.return_value += 1
        self.sample(4.2)
        self.assertEqual(self.alerts(),['near'])
        self.sample(4.2,lastPayout=NOW-500)
        self.assertEqual(self.s.selected()['lastPayout'],NOW-239)

    def test_stale_samples_and_older_slots_do_not_alert(self):
        self.s.merge('new',[row()])
        self.sample(2.)
        self.sample(4.3,slot=1)
        self.assertEqual(self.s.selected()['pot'],2.)
        self.sample(4.3,at=NOW-20)
        self.s.detail = dict(asOf=NOW,calc={'covered':True,'net':1.})
        self.assertFalse(market.valid_pot(self.s.selected(),NOW))
        self.assertFalse(self.s.snapshot()['state'])
        self.assertFalse(self.s.alerts)
        self.sample(4.3, at=NOW+30)
        self.assertFalse(self.s.alerts)

    def test_quotes_must_be_present_and_finite(self):
        for val in (None, False, float('inf'), float('nan'), -2, '4'):
            self.assertFalse(market.valid_pot(dict(row(),pot=val,at=NOW),NOW))
        self.assertFalse(market.valid_pot(dict(row(source='transfer-tax'),pot=6.,at=NOW),NOW))

    def test_positive_mode_requires_fresh_and_matching_covered_selection(self):
        self.s.cfg['mode']='positive'
        self.s.merge('new',[row(),row(1)])
        for m in [COMPUTE,key(1)]:
            self.sample(2.,mint=m)
            self.sample(6.,mint=m)
        self.assertFalse(self.s.alerts)
        for covered,ts,value in [(False,NOW,6.),(True,NOW-12,6.),(True,NOW,5.)]:
            self.s.detail=dict(asOf=ts,funded=value,calc=dict(covered=covered,net=1.))
            self.sample(6.)
            self.assertFalse(self.s.alerts)
        self.s.detail=dict(asOf=NOW,funded=6.,calc=dict(covered=True,net=1.))
        self.sample(6.,mint=key(1))
        self.assertFalse(self.s.alerts)
        self.sample(6.)
        self.sample(6.)
        self.assertEqual(self.alerts(),['funded'])
        self.assertEqual(self.s.alerts[0]['net'],1.)

    def test_dashboard_only(self):
        self.s.cfg.update(mode='off', launch=True)
        self.s.merge('new',[row(created=NOW)])
        self.sample(2.)
        self.sample(8.)
        self.assertFalse(self.s.alerts)

    def test_select_clears_prior_balance_and_detail(self):
        self.s.merge('new',[row(),row(1)])
        self.s.cfg.update(held=88.,buy=31.)
        self.s.detail={'connectedUsd':500.}
        gen=self.s.generation
        with self.s.cv:
            self.s.select(COMPUTE)
            self.assertEqual(self.s.cfg['held'],88.)
            self.s.select(key(1))
        self.assertEqual(self.s.cfg['held'],0)
        self.assertEqual(self.s.cfg['buy'],31.)
        self.assertGreater(self.s.generation,gen)
        self.assertFalse(self.s.detail)
        self.assertTrue(self.s.refresh.is_set())

    def test_other_clients_cannot_read_wallet_results_or_private_alerts(self):
        self.s.merge('new',[row()])
        self.sample(5.)
        self.s.owner='wallet-tab'
        self.s.wallet=key(54321)
        self.s.detail=dict(asOf=NOW,connectedTokens=1234.,connectedUsd=999.,calc=dict(net=456.))
        self.s.alert(self.s.selected(),'funded',456.)
        primary=self.s.snapshot('wallet-tab')
        self.assertTrue(primary['connected'])
        self.assertEqual(primary['state']['connectedUsd'],999.)
        self.assertEqual(len(primary['alerts']),1)
        for who in ('other-tab',''):
            hidden=self.s.snapshot(who)
            self.assertFalse(hidden['connected'])
            self.assertTrue(hidden['elsewhere'])
            self.assertFalse(hidden['state'])
            self.assertFalse(hidden['alerts'])
            self.assertNotIn(self.s.wallet,json.dumps(hidden))
            self.assertNotIn('connectedTokens',json.dumps(hidden))
        with self.s.cv:
            self.s.forget()
        self.assertIsNone(self.s.owner)
        self.assertIsNone(self.s.wallet)
        self.assertFalse(self.s.detail)
        self.assertFalse(self.s.snapshot('other-tab')['alerts'])

    def test_older_payouts_cannot_rewind_the_clock(self):
        self.s.merge('new',[row()])
        self.sample(2.,lastPayout=NOW-180,payoutSig='known')
        self.s.history_update(COMPUTE,[dict(kind='paid',at=NOW-300,sig='old')])
        self.assertEqual(self.s.selected()['payoutSig'],'known')
        self.s.history_update(COMPUTE,[dict(kind='claim',at=NOW-2,sig='sweep'),
                                       dict(kind='paid',at=NOW-40,sig='new')])
        self.assertEqual(self.s.selected()['payoutSig'],'new')
        self.assertEqual(self.s.selected()['lastPayout'],NOW-40)

if __name__=='__main__':
    unittest.main()
