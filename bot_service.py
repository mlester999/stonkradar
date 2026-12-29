"""Private process bridge for the separate SOL budget. Never accept an RPC method,
price, market row, destination, or main wallet address from a budget command.
"""
import fcntl, json, pathlib, queue, shutil, subprocess, sys, threading, time, uuid
import market, ranking, common
ROOT=pathlib.Path(__file__).resolve().parent
HOME=pathlib.Path.home()
FOLDER=(HOME/'Library'/'Application Support'/'StonkRadar' if sys.platform=='darwin' else HOME/'.local'/'share'/'stonkradar')
ACTIONS={
    'status':(), 'stop':(), 'lock':(), 'draft':(), 'backup':(), 'refresh':(), 'archive':(),
    'create':('password','lamports','cap','holders','allowIssuer','maxWaitSec','minCover'), 'unlock':('password',),
    'restore':('password','file'), 'verify':('password','file'),
    'fund':('confirm','wire'), 'start':('confirm',), 'return':('confirm',), 'returnSol':('confirm',)
}
class Unavailable(Exception):pass

def node_path():
    return shutil.which('node') or next((str(p) for p in [HOME/'.hermes/node/bin/node',pathlib.Path('/opt/homebrew/bin/node'),pathlib.Path('/usr/local/bin/node')] if p.is_file()),None)

def sol_price(app,now):
    for m in app.section:
        r=app.rows.get(m,{})
        p=r.get('solUsd')
        if (type(p) in (float,int) and 0<p<1e7 and abs(now-r.get('at',0))<=6 and
              type(r.get('solPriceSlot')) is int and abs(r['solPriceSlot']-r.get('slot',0))<=95):
            return p

def snapshot(app,now):
    """Independent of selected mint, manual buy size, pre-existing holdings or main wallet."""
    rows=[]
    opts=dict(app.cfg,buy=25.,held=0.)
    for m in app.section:
        r=app.rows.get(m,{})
        if r.get('source')!='trading-fees' or not r.get('registry') or not r.get('vault') or r.get('unregistered'):continue
        item={k:r[k] for k in market.PUBLIC if k in r and k not in ('image','name')}
        item.update(route=opts['route'],extra=opts['extra'])
        if not app.last.get('quotePaused') and (r.get('pot') or 0)>=3.75:
            try:
                book=app.bookmarks
                ev=ranking.evaluate(r,opts,book.holders.get(m),book.routes.get((m,25.)),now,None)
                item.update(rank=ranking.summary(ev),swapPool=ev.get('swapPool'))
            except (TypeError,KeyError,ValueError,ArithmeticError):pass
        rows.append(item)
    return {'action':'market','solUsd':sol_price(app,now),'rows':rows}

def validated(body):
    action=body.get('action')
    if not isinstance(action,str) or action not in ACTIONS:raise ValueError()
    allowed=set(ACTIONS[action])
    if set(body)-{'token','action'}!=allowed:raise ValueError()
    if not isinstance(body.get('token',''),str):raise ValueError()
    if 'password' in allowed and (not isinstance(body['password'],str) or len(body['password'])>160):raise ValueError()
    return {'action':action,'token':body.get('token',''),'args':{k:body[k] for k in allowed}}

class BotService:
    def __init__(self,app,folder=FOLDER):
        self.app=app
        self.folder=folder
        self.enabled=True
        self.mutex=threading.RLock()
        self.writer=threading.Lock()
        self.proc=None
        self.owner_file=None
        self.pending={}
        self.node=node_path()
        self.current=self.offline()

    def offline(self):
        saved=(self.folder/'budget-v1.json').is_file()
        return dict(exists=saved,active=False,phase='locked' if saved else 'off',version=0,busy=False,holding=False)

    def public(self):
        return dict(self.current,available=bool(self.enabled and self.node))

    def spawn(self):
        with self.mutex:
            if not self.node or not self.enabled:raise Unavailable('Auto trading needs Node.js 22 or newer on this computer.')
            if self.proc and self.proc.poll() is None:return self.proc
            if self.proc:raise Unavailable('The trading process is restarting. Unlock again shortly.')
            self.folder.mkdir(mode=0o700,parents=True,exist_ok=True)
            owner=(self.folder/'worker.lock').open('a')
            try:
                fcntl.flock(owner.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
            except OSError:
                owner.close()
                raise Unavailable('Use the StonkRadar window already managing this budget.')
            try:
                proc=subprocess.Popen([self.node,str(ROOT/'worker.cjs')],cwd=str(ROOT),stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL,env={'HOME':str(HOME),'PATH':'/usr/bin:/bin','LANG':'en_US.UTF-8'},
                    pass_fds=(owner.fileno(),),bufsize=0)
            except Exception:
                owner.close()
                raise
            self.owner_file=owner
            self.proc=proc
            threading.Thread(target=self.listen,args=(proc,),daemon=True).start()
            threading.Thread(target=self.feed,args=(proc,),daemon=True).start()
            return proc

    def listen(self,proc):
        try:
            for line in proc.stdout:
                result=json.loads(line)
                if 'id' in result:
                    with self.mutex:reply=self.pending.get(result['id'])
                    if reply:reply.put_nowait(result)
                elif 'status' in result:
                    with self.app.cv:
                        self.app.bot_limits=result.get('limits')
                        common.reserve_trading_reads(bool(self.app.bot_limits or result['status'].get('busy')))
                        mint=result.get('mint','')
                        if mint!=self.app.bot_mint:
                            self.app.bot_mint=mint
                            self.app.arrange()
                        self.current=result['status']
                        self.app.wake()
        except (OSError,ValueError,TypeError):pass
        finally:
            if proc.poll() is None:proc.terminate()
            try:proc.wait(timeout=2)
            except subprocess.TimeoutExpired:proc.kill();proc.wait()
            with self.mutex:
                if self.proc is proc:
                    self.proc=None
                    self.owner_file.close()
                    self.owner_file=None
                    self.current=self.offline()
                    for reply in self.pending.values():
                        if reply.empty():reply.put_nowait({'error':'The local budget process closed. Unlock to check the last transaction.'})
            with self.app.cv:
                self.app.bot_limits=None
                self.app.bot_mint=''
                common.reserve_trading_reads(False)
                self.app.wake()

    def write(self,proc,payload):
        data=json.dumps(payload,separators=(',',':'),allow_nan=False).encode()+b'\n'
        with self.writer:
            if self.proc is not proc:raise Unavailable('The trading process stopped.')
            view=memoryview(data)
            while view:
                n=proc.stdin.write(view)
                if not n:raise BrokenPipeError()
                view=view[n:]

    def feed(self,proc):
        seq=-1
        while not self.app.stop.is_set() and proc is self.proc:
            try:
                with self.app.cv:
                    self.app.cv.wait_for(lambda:self.app.seq!=seq or self.app.stop.is_set(),timeout=1.)
                    seq=self.app.seq
                    data=snapshot(self.app,time.time()) if self.current.get('active') else None
                if data:self.write(proc,data)
            except (OSError,Unavailable):return
            except (TypeError,KeyError,ValueError,ArithmeticError):pass
            self.app.stop.wait(.22)

    def execute(self,body,client):
        req=validated(body)
        which=req['action']
        with self.app.cv:
            if which in ('create','draft','fund'):
                if self.app.owner!=client or not self.app.wallet:raise Unavailable('Connect your main wallet in this tab first.')
                req['owner']=self.app.wallet
            req['solUsd']=sol_price(self.app,time.time())
        if not self.proc and which in ('status','stop'):
            return {'status':self.public()}
        if which not in ('unlock','create','restore') and not self.proc:
            raise Unavailable('Unlock the budget on this computer first.')
        proc=self.spawn()
        req['id']=str(uuid.uuid4())
        reply=queue.Queue(maxsize=1)
        with self.mutex:self.pending[req['id']]=reply
        try:
            self.write(proc,req)
            try:r=reply.get(timeout=180 if which=='return' else 60)
            except queue.Empty:raise Unavailable('Still waiting for the budget. Check its status before doing anything else.')
            if 'error' in r:raise Unavailable(r['error'])
            return r['data']
        finally:
            with self.mutex:self.pending.pop(req['id'],None)

    def close(self):
        proc=self.proc
        if not proc:return
        try:
            proc.stdin.close()
            proc.wait(timeout=3)
        except (OSError,subprocess.TimeoutExpired):proc.terminate()
