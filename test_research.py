"""Re-run the history view offline and reconcile the checkable examples."""
import json
from decimal import Decimal
import unittest
from research import replay


class Timing(unittest.TestCase):
    def test_published_numbers_follow_from_normalized_public_records(self):
        rows,study=replay.calculate()
        self.assertEqual(study,json.loads((replay.ROOT/'timing.json').read_text()))
        self.assertEqual(replay.load('rounds.csv'),[{k:str(v) for k,v in r.items()} for r in rows])
        self.assertEqual(len(rows),len(set(r['firstPayout'] for r in rows)))
        self.assertEqual(study['crossings'],study['agree']+study['disagree']+study['noPrice'])
        self.assertEqual(study['unresolved'],0)
        self.assertEqual(study['horizons'][1],{'seconds':120,'by':93,'afterEntry':92})
        for r in rows:self.assertGreaterEqual(r['delaySec'],0)

    def test_only_first_payment_after_a_real_deposit_counts(self):
        markets=[dict(mint='token',fx='2.5',decimals=1,readAt=50)]
        def event(slot,kind,before,after):
            return dict(mint='token',signature=str(slot),slot=slot,blockTime=slot,pre=before,post=after,kind=kind)
        events=[event(1,'claim',10,20),event(2,'claim',20,35),event(3,'unchanged',35,35),
                event(9,'paid',35,17),event(10,'paid',17,0),event(11,'claim',0,30)]
        rows=list(replay.rounds(markets,events))
        self.assertEqual([x['delaySec'] for x in rows],[8,None])
        self.assertEqual(rows[0]['firstPayout'],'9')
        with self.assertRaises(AssertionError):
            list(replay.rounds(markets,events[:1]+events[3:]))
        with self.assertRaises(AssertionError):
            list(replay.rounds(markets,events+[events[-1]]))

    def test_exemplar_uses_frontier_as_its_unit(self):
        spent=Decimal('99.265388')+Decimal('12.408072')
        net=Decimal('95.230356')+Decimal('2.280273')-spent
        self.assertEqual(net,Decimal('-14.162831'))
        self.assertEqual(round(net/spent*100,2),Decimal('-12.68'))


if __name__=='__main__':unittest.main()
