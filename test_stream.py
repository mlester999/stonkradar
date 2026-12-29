"""Offline stream regression tests. Set STONK_LIVE_TEST=1 for public network checks."""
import os
import sys
from pathlib import Path
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stream as s

# Reduced fixture for a confirmed Compute LaunchLab initialization.
SIGNATURE = '3Ab5kXKhci3HNmJec2jnh69ZYqbQRh8z5VW9gVcDyrG1v2rPsKMNp2LafRMqHiK9AK4Pi6cvB2KoGxLFxUGQQzs2'
MINT = '2KP156mkU9rmCYBjosQ6QqUpHMi7Q7owkqMPTLnxWHhg'
QUOTE = '58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ'
POOL = 'CfpDckZubvybtWQWbmQAxE9FXqtxJRtWtddFRn9QEhQo'
P100 = '5SNwWxf9orfhfEiMdpUdkyUNdpk2N7WSZcG8yPbiriYH'
P30 = '66CwTvzppcUfUhs7XXyMFw9jAovokjxJQq9vm64P89BX'
PTAX = '6BwHHDg3u1854jC8PDLXvR4spTcLNaoBxLJNGC4nTESt'
STANDARD = '4E876qZTE9FJMrBzgVtBrSrzz2TLivB5Y5QXPjB4gZL7'


def parsed(kind, **info):
    return dict(programId=s.TOKEN, parsed=dict(type=kind,info=info))


def fixture(platform=P100):
    ata = 'GvgoBpZn5KVwBZG2Rgy28vFEBypvvNrBgFQVs6Srm8ab'
    qa = 'DFRyToZssHLJctnFcTRdGF5aWwKhAwr2SJDVEayJD1Ac'
    keys = ['','','',platform,s.POOL_OWNER,POOL,MINT,QUOTE,ata,qa,s.TOKEN]
    init = dict(programId=s.CURVE, accounts=keys)
    token = [parsed('initializeTokenMetadata',mint=MINT,mintAuthority=s.POOL_OWNER,
                    name='ComputeCoin',symbol='Compute',uri='https://example.invalid/metadata'),
             parsed('initializeAccount3',mint=MINT,owner=s.POOL_OWNER,account=ata),
             parsed('initializeAccount3',mint=QUOTE,owner=s.POOL_OWNER,account=qa)]
    return dict(slot=486995923,blockTime=1798460827,meta=dict(err=None,logMessages=[s.INIT],
                innerInstructions=[dict(index=0,instructions=token)]),
                transaction=dict(signatures=[SIGNATURE],message=dict(instructions=[init])))


class StreamTests(unittest.TestCase):
    def test_tiers(self):
        for platform,source,bps in ((P30,'trading-fees',30),(P100,'trading-fees',100),(STANDARD,'unknown',0)):
            row, = s.parse_launch(fixture(platform), SIGNATURE)
            self.assertEqual((row['mint'],row['quoteMint'],row['pool']), (MINT,QUOTE,POOL))
            self.assertEqual((row['source'],row['bps'],row['created']), (source,bps,1798460827))
            self.assertEqual(row['quoteSymbol'],'FRONTIER')
            self.assertNotIn('uri',row)
            self.assertTrue(row['pending'])

    def test_failed_and_unrelated(self):
        tx = fixture()
        self.assertFalse(s.parse_launch(tx,'wrong'))
        self.assertFalse(s.parse_launch(fixture(MINT), SIGNATURE))
        tx['meta']['err'] = {'InstructionError':[0,'Custom']}
        self.assertFalse(s.parse_launch(tx,SIGNATURE))
        tx = fixture()
        tx['meta']['logMessages'] = ['Program log: Instruction: BuyExactIn']
        self.assertFalse(s.parse_launch(tx,SIGNATURE))
        tx = fixture()
        tx['meta']['innerInstructions'][0]['instructions'].pop()
        self.assertFalse(s.parse_launch(tx,SIGNATURE))

    def test_transfer_tax(self):
        tx = fixture(PTAX)
        self.assertFalse(s.parse_launch(tx,SIGNATURE))
        tx['meta']['innerInstructions'][0]['instructions'].append(
            parsed('initializeTransferFeeConfig',mint=MINT,transferFeeBasisPoints=300))
        row, = s.parse_launch(tx,SIGNATURE)
        self.assertEqual((row['source'],row['bps']), ('transfer-tax',300))

    def test_cpi_and_deduplication(self):
        tx = fixture()
        nested = tx['meta']['innerInstructions'][0]['instructions']
        nested.extend(tx['transaction']['message']['instructions']*2)
        tx['transaction']['message']['instructions']=[{'program':'spl-memo','parsed':'launch memo'}]
        self.assertEqual(len(s.parse_launch(tx,SIGNATURE)),1)

    def test_cancel_and_absent_runtime(self):
        with patch.object(s,'_node',return_value=None):
            stop = s.start(self.fail)
            stop()
            self.assertFalse(stop.connected())
        event = threading.Event()
        event.set()
        with patch.object(s,'rpc') as mock:
            self.assertEqual(s._fetch(SIGNATURE,event),[])
            mock.assert_not_called()

    @unittest.skipUnless(os.getenv('STONK_LIVE_TEST')=='1','Optional Solana public RPC test')
    def test_live(self):
        stop = s.start(lambda rows: None)
        try:
            self.assertTrue(stop.ready.wait(12))
            self.assertTrue(stop.connected())
            row, = s._fetch(SIGNATURE, threading.Event())
            self.assertEqual((row['mint'],row['symbol'],row['bps']),(MINT,'Compute',100))
        finally:
            stop()
        self.assertFalse(stop.connected())


if __name__ == '__main__':
    unittest.main()
