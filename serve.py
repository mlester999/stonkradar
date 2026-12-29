"""StonkRadar • loopback-only dashboard with a shared read-only market worker."""
import argparse, collections, json, pathlib, signal, subprocess, sys, threading, time, urllib.request, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import market,common,re,bot_service,paper,paper_runner
ROOT=pathlib.Path(__file__).resolve().parent
app=market.Scanner()
bot=bot_service.BotService(app)
simulation=paper.PaperQuotes(app)
virtual_account=paper_runner.PaperRunner(simulation)
guard=app.cv
stop=app.stop
clients=app.clients
def encode(x):
    return json.dumps(x,allow_nan=False,separators=(',',':')).encode()

class API(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*a):pass
    def respond(self,result,status=200,mime='application/json'):
        payload=result if isinstance(result,bytes) else encode(result)
        try:
            self.send_response(status)
            self.send_header('Content-Type',mime)
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Content-Security-Policy',f"default-src 'self'; font-src 'self'; img-src 'self' data: https://*.mainnet-1.datasprite-cdn.com {' '.join('https://'+x for x in market.CDN)}; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Length',str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except (BrokenPipeError,ConnectionResetError):pass
    def valid(self):
        return self.headers.get('Host','') in hosts
    def do_GET(self):
        if not self.valid():return self.respond({},403)
        path=self.path.partition('?')[0]
        if path=='/health':return self.respond(dict(app="StonkRadar",version=3))
        if path=='/api/simulation':
            return self.respond(simulation.market())
        if path=='/api/simulation/session':
            return self.respond(virtual_account.view())
        virtual=re.fullmatch(r'/api/simulation/(entry|payout|exit)/([A-Za-z0-9-]{1,96})',path)
        if virtual:return self.respond(simulation.read(*virtual.groups()))
        if path=='/api/state':
            with guard:payload=encode(dict(app.snapshot(),bot=bot.public()))
            return self.respond(payload)
        if path=='/api/live':
            client=self.path.partition('?')[2]
            if not re.fullmatch('[a-f0-9-]{36}',client):return self.respond({},400)
            # Each viewer receives the same confirmed data, without opening another RPC feed.
            self.send_response(200)
            self.send_header('Content-Type','text/event-stream; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('Connection','close')
            self.end_headers()
            self.close_connection=True
            last=-1
            with guard:clients[client]+=1
            try:
                while not stop.is_set():
                    with guard:
                        guard.wait_for(lambda:app.seq!=last or stop.is_set(),timeout=5)
                        if stop.is_set():break
                        line=b': keepalive\n\n' if app.seq==last else b'data: '+encode(dict(app.snapshot(client),bot=bot.public()))+b'\n\n'
                        last=app.seq
                    self.wfile.write(line)
                    self.wfile.flush()
                    stop.wait(.18)
            except OSError:pass
            finally:
                with guard:
                    clients[client]-=1
                    if clients[client]<=0:
                        del clients[client]
                        if app.owner==client:app.forget()
            return
        assets={'/':('index.html','text/html; charset=utf-8'),'/ui.js':('ui.js','text/javascript; charset=utf-8'),'/style.css':('style.css','text/css; charset=utf-8')}
        assets['/radar.css']=('radar.css','text/css; charset=utf-8')
        assets['/simulation.css']=('simulation.css','text/css; charset=utf-8')
        assets['/research/timing.json']=('research/timing.json','application/json')
        for file in ('rounds','late-entries','follow-up','failed-references','observed','swap-reserves'):
            assets['/research/'+file+'.csv']=('research/'+file+'.csv','text/csv; charset=utf-8')
        assets['/study.js']=('study.js','text/javascript; charset=utf-8')
        for file in ('geist','geist-mono','space-grotesk'):
            assets['/'+file+'.woff2']=(file+'.woff2','font/woff2')
        assets['/stonkradar.png']=('stonkradar.png','image/png')
        for asset in ('registry.js','wallet.js','decisions.js','experience.js','solana.js','bot.js','strategy.js','impact.js','simulation.js','simulation-ui.js','profit-ui.js'):
            assets['/'+asset]=(asset,'text/javascript; charset=utf-8')
        if re.fullmatch(r'/icons/[a-z0-9_-]+[.](png|svg|webp)',path) and (ROOT/path[1:]).is_file():
            assets[path]=(path[1:],'image/'+('svg+xml' if path.endswith('.svg') else path.split('.')[-1]))
        if path not in assets:return self.respond({},404)
        name,mime=assets[path]
        return self.respond((ROOT/name).read_bytes(),mime=mime)
    def do_POST(self):
        self.close_connection=True
        if not self.valid() or self.headers.get('Origin')!='http://'+self.headers['Host'] or self.headers.get('Content-Type')!='application/json':
            return self.respond({},403)
        if self.path not in ['/api/settings','/api/wallet','/api/select','/api/pin','/api/activity','/api/bot','/api/simulation/session']:return self.respond({},404)
        try:
            size=int(self.headers['Content-Length'])
            if not 0<size<(69000 if self.path=='/api/bot' else 2500):raise ValueError()
            changes=json.loads(self.rfile.read(size))
            client=self.headers.get('X-Client','')
            if not isinstance(changes,dict):raise ValueError()
            if self.path=='/api/simulation/session':
                # Only virtual settings. No interaction with the wallet owner,
                # budget controls or real trading when starting or resetting.
                with guard:
                    if not clients.get(client):return self.respond({'error':'Waiting for the local feed.'},409)
                try:return self.respond(virtual_account.control(changes))
                except RuntimeError as exc:return self.respond({'error':str(exc)},409)
            mint=changes.get('mint')
            if self.path in ('/api/select','/api/pin') and not common.valid_wallet(mint):raise ValueError()
            with guard:
                app.expire_idle()
                if not clients.get(client) and not (self.path=='/api/bot' and changes.get('action')=='stop'):return self.respond({'error':'Wait for the live feed and try again.'},409)
                if self.path!='/api/bot' and app.owner and app.owner!=client:return self.respond({'error':'A wallet is active in another tab.'},409)
                fetch=self.path=='/api/select' and mint not in app.rows
            if self.path=='/api/bot':
                try:return self.respond(bot.execute(changes,client))
                except bot_service.Unavailable as e:return self.respond({'error':str(e)},409)
                except (OSError,subprocess.SubprocessError):
                    return self.respond({'error':'The budget process is unavailable. Check the account before trying again.'},503)
            if fetch:
                try:
                    if not app.fetch('lookup',market.SF+'tokens/'+mint):raise ValueError()
                except Exception:return self.respond({'error':'Mint unavailable on Stonk.fun.'},404)
            with guard:
                if not clients.get(client) or app.owner and app.owner!=client:return self.respond({'error':'View changed in another tab.'},409)
                if self.path=='/api/activity':
                    if client!=app.owner:return self.respond({},403)
                    app.lastActivity=time.time()
                    return self.respond({'ok':True})
                if self.path=='/api/wallet':
                    new=changes.get('address')
                    if new is None:app.forget()
                    elif common.valid_wallet(new):
                        app.initial=False
                        at=changes.get('at',int(time.time()*1000))
                        if type(at) not in (int,float) or not -5<=time.time()-at/1000<86400:raise ValueError()
                        app.lastActivity=min(time.time(),at/1000)
                        app.wallet=new
                        app.owner=client
                        app.alerts.clear()
                        app.invalidate()
                    else:raise ValueError()
                    return self.respond({'connected':bool(app.owner)})
                if self.path in ('/api/select','/api/pin'):
                    if mint not in app.rows:raise ValueError()
                    if self.path=='/api/select':
                        app.select(mint)
                        app.initial=False
                    elif mint in app.pins:app.pins.remove(mint)
                    elif len(app.pins)<25:app.pins.insert(0,mint)
                    else:return self.respond({'error':'Watchlist holds 25 tokens. Remove one to add another.'},409)
                    app.arrange()
                    app.wake()
                    return self.respond({'active':app.active,'pins':app.pins})
                if not set(changes)<=set(market.DEFAULT):raise ValueError()
                if 'mode' in changes and changes['mode'] not in ['all','positive','off']:raise ValueError()
                for k in changes:
                    if k in ['second','sound','launch'] and type(changes[k])!=bool:raise ValueError()
                    if k not in ['second','sound','launch','mode'] and type(changes[k]) not in (int,float):raise ValueError()
                values={**app.cfg,**changes}
                if not .01<=values['threshold']<=5:raise ValueError()
                if any(values[k]!=app.cfg[k] for k in ('threshold','arm','mode','second')):
                    app.triggered.clear()
                    for r in app.rows.values():r.pop('observed',None)
                app.cfg={**common.config(values),'launch':values['launch']}
                app.initial=False
                app.invalidate()
                self.respond(app.cfg)
        except (ValueError,KeyError,TypeError,OverflowError):return self.respond({'error':'Check the amounts and try again.'},400)
        except OSError:return self.respond({'error':'Could not save your settings.'},500)

def show_page(url):
    if sys.platform=='darwin':subprocess.Popen(['/usr/bin/open',url])
    else:webbrowser.open(url)

def main():
    global hosts
    p=argparse.ArgumentParser()
    p.add_argument('--port',type=int,default=8788)
    p.add_argument('--open',action='store_true')
    p.add_argument('--debug',action='store_true')
    opt=p.parse_args()
    hosts={'127.0.0.1:'+str(opt.port),'localhost:'+str(opt.port)}
    url=f'http://127.0.0.1:{opt.port}/'
    try:server=ThreadingHTTPServer(('127.0.0.1',opt.port),API)
    except OSError as err:
        try:
            with urllib.request.urlopen(url+'health',timeout=2) as res:ours=json.load(res).get('app')=='StonkRadar'
        except Exception:ours=False
        if ours and opt.open:
            show_page(url)
            sys.exit(0)
        sys.exit(f'Cannot start on {url} ({err}). Choose another local port with --port.')
    app.start()
    signal.signal(signal.SIGTERM,lambda *_:sys.exit(0))

    print('StonkRadar is running at '+url,flush=True)
    print('Keep this window open. Press Control-C to stop.',flush=True)
    if opt.open:threading.Timer(.35,show_page,args=[url]).start()
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:
        virtual_account.close()
        bot.close()
        app.close()
        server.server_close()

if __name__=='__main__':
    main()
