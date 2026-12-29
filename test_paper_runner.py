"""Offline tests of the local, wallet-free simulator and its process boundary."""
import threading
import time
import unittest
from unittest.mock import patch

import market
import paper_runner


class PublicData:
    def __init__(self):
        self.app = market.Scanner()
        self.count = 0
        self.reads = []
        self.pending = threading.Event()
        self.proceed = threading.Event()
        self.proceed.set()

    def market(self):
        self.count += 1
        now = time.time()
        # $4.28, then across $5. A public distribution follows the test buy.
        slot = self.count + 100
        units = 4.28 if slot == 101 else 6.4 if slot <= 102 else .01
        q = dict(cap=1900, wallets=2, eligible=True, confirmed=True, quoted=True,
                 quoteAt=now, scanAt=now, gain=.30, costs=.90, fundedNet=units*.3-.9)
        r = dict(mint='mint', vault='vault', registry='reg', symbol='TEST', ref='observation',
                 source='trading-fees', slot=slot, at=now, solUsd=50., fx=1., units=units,
                 funded=units, rank=q)
        return dict(rows=[r], at=now, solUsd=50., deposits=[])

    def read(self, action, ref):
        self.reads.append((action, ref))
        now = time.time()
        if action == 'entry':
            self.pending.set()
            self.proceed.wait(timeout=4)
            return dict(sig='claim', slot=102, depositSlot=102, qty=500)
        if action == 'payout':
            return dict(kind='paid', slot=103, at=now, amount=6.4)
        if action == 'exit':
            return dict(sol=.484, solUsd=50, extras=.1, at=now)
        raise AssertionError(action)


class Runner(unittest.TestCase):
    def setUp(self):
        self.source = PublicData()
        self.runner = paper_runner.PaperRunner(self.source)
        self.addCleanup(self.source.app.close)
        self.addCleanup(self.runner.close)
        self.addCleanup(self.source.proceed.set)

    def wait(self, predicate):
        s = self.runner
        with s.cv:
            self.assertTrue(s.cv.wait_for(lambda: s.state and predicate(s.state), timeout=7),
                            str(s.view())[:480])
            return s.view()

    def test_no_clients_no_wallet_and_no_duplicate_trades_across_viewers(self):
        s = self.runner
        with patch('common.rpc', side_effect=AssertionError('Unexpected RPC')):
            self.assertFalse(s.view()['version'])
            self.assertIsNone(s.thread)
            old = s.control(dict(action='start'))
            result = self.wait(lambda state: state['completed'])
            later = s.control(dict(action='start'))
            self.assertEqual(old['version'], later['version'])
            self.assertEqual(len(result['state']['completed']), 1)
            self.assertEqual(result['state']['wallet']['sol'], .982)
            self.assertEqual(result['state']['wallet']['profit'], 1.02)
            self.assertEqual(result['state']['buys'], 1)
            self.assertEqual(self.source.reads, [(a, 'observation') for a in ('entry','payout','exit')])
            self.assertIsNone(self.source.app.owner)
            self.assertIsNone(self.source.app.bot_limits)
            self.assertIsNone(self.source.app.wallet)

    def test_pause_invalidates_pending_quote_and_a_new_tab_cannot_resume(self):
        s = self.runner
        self.source.proceed.clear()
        first = s.control(dict(action='start'))
        self.assertTrue(self.source.pending.wait(timeout=4))
        stopped = s.control(dict(action='pause', version=first['version']))
        self.source.proceed.set()
        self.assertIsNone(self.source.app.paper_limits)
        self.assertTrue(s.control(dict(action='start'))['paused'])
        self.assertEqual(stopped['state']['wallet']['sol'], 1.)
        with self.assertRaises(RuntimeError):
            s.control(dict(action='resume', version=first['version']))
        s.control(dict(action='resume', version=stopped['version']))
        state = self.wait(lambda st: st['skipped'] == 1)['state']
        self.assertEqual(state['skips'], {'paused': 1})
        self.assertFalse(state.get('position'))
        self.assertEqual(state['wallet']['sol'], 1)
        self.assertEqual(state['started'], stopped['state']['started'])

    def test_interrupted_process_keeps_test_funds_and_never_replays_a_signal(self):
        s = self.runner
        self.source.proceed.clear()
        version = s.control(dict(action='start'))['version']
        self.assertTrue(self.source.pending.wait(timeout=4))
        child = s.proc
        child.terminate()
        child.wait(timeout=2)
        self.source.proceed.set()
        state = self.wait(lambda st: not st.get('checking') and st.get('skipped') == 1)
        self.assertEqual(state['version'], version)
        self.assertFalse(state['problem'])
        self.assertEqual(state['state']['wallet']['sol'], 1)
        self.assertEqual(state['state']['buys'], 0)
        self.assertEqual(state['state']['skips'], {'proof': 1})
        self.assertEqual(self.source.reads, [('entry','observation')])

    def test_reset_cannot_open_from_a_pending_entry_or_prior_balance(self):
        s = self.runner
        self.source.proceed.clear()
        v = s.control(dict(action='start'))['version']
        self.assertTrue(self.source.pending.wait(timeout=4))
        policy = dict(cap=2000,holders=3,minCover=3,maxWaitSec=300)
        s.control(dict(action='reset', version=v, policy=policy, assume=False))
        self.source.proceed.set()
        data = self.wait(lambda st: st['policy'] == policy)
        self.assertFalse(data['state']['assume'])
        self.assertFalse(data['state']['crossed'])
        self.assertEqual(data['state']['wallet']['sol'], 1.)
        self.assertEqual(self.source.app.paper_limits, policy)

    def test_rejects_extra_fields_and_invalid_limits(self):
        valid = dict(action='reset',version='v',policy=dict(cap=2000,holders=None,minCover=1,maxWaitSec=60),assume=True)
        self.assertEqual(paper_runner.validate(valid), 'reset')
        for patch_value in (dict(cap=True),dict(holders=0),dict(minCover=1.2),dict(maxWaitSec=0),dict(quote={})):
            with self.assertRaises(ValueError):
                paper_runner.validate(dict(valid,policy=dict(valid['policy'],**patch_value)))
        for command in (dict(action='start',wallet='abc'),dict(action='fund'),dict(valid,assume=1),{}):
            with self.assertRaises(ValueError):
                self.runner.control(command)
        self.assertFalse(self.runner.thread)
