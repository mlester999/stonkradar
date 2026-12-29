"""Offline integration checks. The funding and market paths must remain separate."""
import json, threading, unittest, urllib.error, urllib.request, uuid
from unittest.mock import patch
import bot_service, common, market, serve
from test_ranking import fixture, holdings, quote
from test_market import key, NOW, COMPUTE

class MarketBridge(unittest.TestCase):
    def setUp(self):
        self.a=a=market.Scanner()
        a.rows[COMPUTE]=fixture()
        a.section=[COMPUTE]
        a.active=COMPUTE
        a.bookmarks.holders[COMPUTE]=holdings(2)
        a.bookmarks.routes[COMPUTE,25.]=quote()

    def tearDown(self):
        self.a.close()

    def test_budget_uses_25_and_never_credits_existing_main_holdings(self):
        a=self.a
        expected=bot_service.snapshot(a,NOW)['rows'][0]['rank']
        self.assertTrue(expected['confirmed'])
        a.cfg.update(buy=999.,held=99.)
        a.wallet=key(1)
        self.assertEqual(expected,bot_service.snapshot(a,NOW)['rows'][0]['rank'])
        a.last['quotePaused']=NOW
        self.assertNotIn('rank',bot_service.snapshot(a,NOW)['rows'][0])
        self.assertIsNone(bot_service.sol_price(a,NOW+20))

    def test_non_fee_and_unverified_vaults_skipped(self):
        for patch_values in [dict(registry=None),dict(source='transfer-tax'),dict(unregistered=True)]:
            self.a.rows[COMPUTE]=fixture(**patch_values)
            self.assertEqual(bot_service.snapshot(self.a,NOW)['rows'],[])

    def test_priority_rotates_without_changing_a_manual_selection(self):
        a=self.a
        low=key(56)
        a.rows[low]=fixture(mint=low,cap=2500,funded=4.8,pot=4.9,rank={'wallets':2,'net':1.2,'cap':2500})
        a.section.append(low)
        a.bot_limits=dict(cap=5000,holders=10)
        self.assertEqual(a.bookmarks.select('quote',NOW)[0][0],low)
        self.assertEqual(a.bookmarks.select('quote',NOW+1)[0][0],COMPUTE)
        self.assertEqual(a.active,COMPUTE)
        common.reserve_trading_reads(True)
        self.assertLess(common._budgets['getMultipleAccounts'].limit,27)
        common.reserve_trading_reads(False)

    def test_closed_command_protocol(self):
        for body in [
            {'action':'sign'}, {'action':'sendTransaction'}, {'action':'market','rows':[]},
            {'action':'start','confirm':'budget','owner':'other'},
            {'action':'return','confirm':'budget','destination':'other'},
            {'action':'fund','confirm':'budget','wire':'x','solUsd':5},
            {'action':'draft','mint':'coin'}, {'action':'unlock','password':'x'*200},
            {'action':'status','token':{}},{'action':'restore','file':{}},
        ]:
            with self.assertRaises(ValueError):bot_service.validated(body)
        req=bot_service.validated({'action':'return','confirm':'budget','token':'a'})
        self.assertEqual(req['args'],{'confirm':'budget'})

    def test_create_and_fund_require_the_connected_client(self):
        service=bot_service.BotService(self.a)
        self.a.wallet=key(5)
        self.a.owner='other'
        with patch.object(service,'spawn',side_effect=AssertionError('no worker')):
            for body in ({'action':'fund','wire':'','confirm':'x'}, {'action':'draft'},
                         {'action':'create','password':'','lamports':1,'cap':2,'holders':None,'allowIssuer':False,
                          'maxWaitSec':120,'minCover':2}):
                with self.assertRaises(bot_service.Unavailable):service.execute(body,'tab')
            self.assertFalse(service.execute({'action':'stop'},'tab')['status']['active'])

class LocalService(unittest.TestCase):
    def setUp(self):
        self.client=str(uuid.uuid4())
        self.server=serve.ThreadingHTTPServer(('127.0.0.1',0),serve.API)
        self.host='127.0.0.1:'+str(self.server.server_port)
        self.url='http://'+self.host
        self.hosts=patch.object(serve,'hosts',{self.host},create=True)
        self.hosts.start()
        threading.Thread(target=self.server.serve_forever,kwargs={'poll_interval':.03},daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.hosts.stop()
        serve.clients.pop(self.client,None)

    def request(self,path,body=None,origin=None):
        headers={'Origin':self.url if origin is None else origin,'X-Client':self.client,'Content-Type':'application/json'}
        req=urllib.request.Request(self.url+path,json.dumps(body).encode() if body is not None else None,headers)
        try:
            with urllib.request.urlopen(req,timeout=2) as resp:return resp.status,resp.read()
        except urllib.error.HTTPError as e:return e.code,e.read()

    def test_local_only_routes_and_stop_during_stream_interruption(self):
        self.assertEqual(self.request('/api/bot',{'action':'stop'},'https://example.org')[0],403)
        self.assertEqual(self.request('/api/bot',{'action':'status'})[0],409)
        self.assertEqual(self.request('/api/bot',{'action':'stop'})[0],200)
        serve.clients[self.client]=1
        self.assertEqual(self.request('/api/bot',{'action':'market','rows':[]})[0],400)
        self.assertEqual(self.request('/api/order-rpc',{})[0],404)
        for path in ['/budget.cjs','/worker.cjs','/bot_service.py','/budget-v1.json','/trade.js']:
            self.assertEqual(self.request(path)[0],404)
        self.assertEqual(self.request('/bot.js')[0],200)
        status=json.loads(self.request('/api/state')[1])['bot']
        self.assertFalse(set(status)&{'token','password','lamports','policy','account','wallet','owner'})

    def test_virtual_account_routes_are_read_only(self):
        for name in ('strategy.js','simulation.js','simulation-ui.js','simulation.css'):
            self.assertEqual(self.request('/'+name)[0],200)
        self.assertEqual(self.request('/paper.py')[0],404)
        public=json.loads(self.request('/api/simulation')[1])
        self.assertEqual(set(public),{'rows','solUsd','at'})
        self.assertEqual(self.request('/api/simulation',{'action':'buy'})[0],404)
        self.assertEqual(self.request('/api/simulation/sign/first')[0],404)
        self.assertEqual(json.loads(self.request('/api/simulation/exit/fake')[1]),{'error':'unknown'})

    def test_virtual_session_controls_never_accept_market_data_or_orders(self):
        path='/api/simulation/session'
        self.assertFalse(json.loads(self.request(path)[1])['version'])
        self.assertEqual(self.request(path,{'action':'start'},'https://example.org')[0],403)
        self.assertEqual(self.request(path,{'action':'start'})[0],409)
        serve.clients[self.client]=1
        for cmd in ({'action':'buy'},{'action':'fund'},{'action':'start','rows':[]},
                    {'action':'reset','wallet':'abc'},{'action':'exit','ref':'old'}):
            self.assertEqual(self.request(path,cmd)[0],400)
        self.assertIsNone(serve.virtual_account.thread)
        self.assertEqual(self.request('/paper-runner.cjs')[0],404)
        self.assertEqual(self.request('/paper_runner.py')[0],404)

if __name__=='__main__':unittest.main()
