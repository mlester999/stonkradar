"""Offline verification of the selected market's vault history worker."""
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import flow

ROW = dict(mint='2KP156mkU9rmCYBjosQ6QqUpHMi7Q7owkqMPTLnxWHhg',
           quoteMint='58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ',
           vault='DiQrMShu1aWuyum14B5wbc4GW1exSQzyM7EWXaqhwpBS',
           units=4.073901, decimals=6, source='trading-fees')


def record(index=0):
    return dict(signature='1'*85+'ABCDEFGHJKLMNPQRSTUVWXYZ'[index], slot=5000-index,
                blockTime=8000-index, transactionIndex=index, err=None)


def transaction(h, kind='ClaimCurve', before=100, after=1456789, dec=6):
    a = ['X']*21
    if kind == 'PayHolders':
        a[3:6]=['owner',ROW['vault'],ROW['quoteMint']]
    elif kind == 'ClaimCurve':
        a[2],a[6],a[8]=ROW['mint'],ROW['quoteMint'],ROW['vault']
    elif kind == 'ClaimCpmm':
        a[2],a[13],a[18]=ROW['mint'],ROW['quoteMint'],ROW['vault']
    ix = dict(programId=flow.ROUTER, accounts=a)
    msg = dict(accountKeys=[dict(pubkey=ROW['vault'])], instructions=[ix])
    def b(n):
        return [dict(accountIndex=0, mint=ROW['quoteMint'], owner='owner',
                    uiTokenAmount=dict(decimals=dec,amount=str(n)))]
    meta=dict(err=None,logMessages=['Program log: Instruction: '+kind],
              preTokenBalances=b(before),postTokenBalances=b(after))
    return dict(transaction=dict(signatures=[h['signature']], message=msg),
                meta=meta, slot=h['slot'], blockTime=h['blockTime'])


class VaultFlow(unittest.TestCase):
    def test_claims_and_payouts(self):
        h=record()
        for kind in ('ClaimCurve', 'ClaimCpmm'):
            d=flow.decode(ROW, h, transaction(h,kind))
            self.assertEqual(d,dict(kind='claim',sig=h['signature'],at=8000,amount=1.456689,post=1.456789))
        paid=flow.decode(dict(ROW,decimals=9), h, transaction(h,'PayHolders',10100000000,100000000,9))
        self.assertEqual(paid['kind'],'paid')
        self.assertEqual(paid['amount'],10.0)
        self.assertEqual(paid['post'],.1)

    def test_reject_wrong_market(self):
        h=record()
        for field,value in [('vault','bad'), ('mint','other'), ('quoteMint','unknown'), ('decimals',9)]:
            self.assertIsNone(flow.decode(dict(ROW,**{field:value}),h,transaction(h)))
        for field,value in [('err','failed'),('slot',1),('blockTime',12345),('signature','1'*87)]:
            self.assertIsNone(flow.decode(ROW, dict(h,**{field:value}),transaction(h)))
        self.assertIsNone(flow.decode(ROW,h,transaction(h,'PayHolders')))
        self.assertIsNone(flow.decode(ROW,h,transaction(h,'ClaimCurve',10,3)))
        self.assertIsNone(flow.decode(ROW,h,transaction(h,'Other')))
        d=transaction(h)
        d['transaction']['message']['instructions'][0]['programId']='OTHER'
        self.assertIsNone(flow.decode(ROW,h,d))

    def test_worker_cache(self):
        refs = [record(i) for i in range(18)]
        by_sig = {h['signature']:h for h in refs}
        def rpc(method,k,params):
            if method=='getSignaturesForAddress':
                return list(reversed(refs))
            return transaction(by_sig[k])
        a=flow._History()
        with patch.object(flow, 'rpc', side_effect=rpc) as api:
            for i in range(16):
                a.poll(ROW,i*.68)
            self.assertEqual(len(a.snapshot()),14)
            self.assertEqual(api.call_count,15)
            self.assertEqual([e['sig'] for e in a.snapshot()],[h['signature'] for h in refs[:14]])
            self.assertFalse(a.poll(ROW,11))
            self.assertTrue(a.poll(ROW,12))
            self.assertFalse(a.poll(ROW,13))
            self.assertTrue(a.poll(dict(ROW,units=3),13.4))
            self.assertEqual(api.call_count,17)

    def test_missing_and_failed(self):
        first, second = record(1),record(2)
        failed=dict(record(0),err='Error')
        a=flow._History()
        with patch.object(flow,'rpc',side_effect=[[failed, first, second], None, transaction(second), transaction(first)]):
            a.poll(ROW,0)
            with self.assertRaises(ValueError):
                a.poll(ROW,1)
            a.poll(ROW,2)
            self.assertEqual(a.snapshot()[0]['sig'],second['signature'])
            a.poll(ROW,6)
            self.assertEqual(a.snapshot()[0]['sig'],first['signature'])

    def test_delay_and_validation(self):
        self.assertGreaterEqual(flow.SPACING,1/1.6)
        self.assertEqual(flow._backoff(HTTPError('',429,'Busy',{'Retry-After':'56'},None)),56)
        self.assertGreaterEqual(flow._backoff(HTTPError('',429,'Busy',None,None)),12)
        self.assertFalse(flow._key(dict(ROW,source='transfer-tax')))
        self.assertFalse(flow._key({}))

    def test_publish(self):
        first=record()
        done=threading.Event()
        values=[]
        def callback(mint,events):
            values.append((mint,events))
            if events:done.set()
        with patch.object(flow,'rpc',side_effect=[[first],transaction(first)]),patch.object(flow,'SPACING',.05):
            stop=flow.start(lambda:ROW,callback)
            try:
                self.assertTrue(done.wait(1))
            finally:
                stop.set()
        self.assertEqual(values[-1][0],ROW['mint'])
        self.assertEqual(values[-1][1][0]['sig'],first['signature'])

if __name__=='__main__':
    unittest.main()
