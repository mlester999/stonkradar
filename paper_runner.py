"""One in-memory virtual session per local server, shared across tabs.

A single loop feeds public observations to the same JavaScript ledger as the
walkthrough. No client can supply market data, a quote reference or an order.
Pausing/resetting invalidates any in-flight read before it can touch the ledger.
"""
import json
from pathlib import Path
import select
import subprocess
import threading
import time
import uuid

from bot_service import node_path

ROOT = Path(__file__).resolve().parent


def validate(command):
    action = command.get('action')
    if action not in ('start', 'pause', 'resume', 'reset'):
        raise ValueError()
    fields = {'action'}
    if action != 'start':
        fields.add('version')
        if not isinstance(command.get('version'), str):
            raise ValueError()
    if action == 'reset':
        fields.update(('policy', 'assume'))
        policy = command.get('policy')
        if (type(command.get('assume')) is not bool or not isinstance(policy, dict)
                or set(policy) != {'cap', 'holders', 'minCover', 'maxWaitSec'}):
            raise ValueError()
        for name, maximum in (('cap', 10**9), ('holders', 10**7)):
            value = policy[name]
            if name == 'holders' and value is None:
                continue
            if type(value) is not int or not 1 <= value <= maximum:
                raise ValueError()
        if (type(policy['minCover']) is not int or policy['minCover'] not in (1, 2, 3)
                or type(policy['maxWaitSec']) is not int or policy['maxWaitSec'] not in (60, 120, 180, 300, 600)):
            raise ValueError()
    if set(command) != fields:
        raise ValueError()
    return action


class PaperRunner:
    def __init__(self, quotes):
        self.quotes = quotes
        self.node = node_path()
        self.cv = threading.Condition()
        self.thread = None
        self.proc = None
        self.closed = self.paused = False
        self.version = self.state = self.error = None
        self.options = {}

    def view(self):
        with self.cv:
            return dict(version=self.version, state=self.state, paused=self.paused,
                        problem=self.error, available=bool(self.node))

    def priority(self, limits=None):
        with self.quotes.app.cv:
            self.quotes.app.paper_limits = limits

    def control(self, command):
        action = validate(command)
        with self.cv:
            if not self.node or self.closed:
                raise RuntimeError('Live simulation needs Node.js and the local server.')
            if action == 'start' and self.version:
                return self.view()  # Opening another tab can never resume or reset.
            if action != 'start' and (not self.version or command['version'] != self.version):
                raise RuntimeError('The test changed in another tab. Recheck its status.')
            if action == 'resume' and self.state and self.state.get('paused'):
                raise RuntimeError('Review the stopped test before resetting.')
            if action in ('start', 'reset'):
                self.state = None
                self.options = {k: command[k] for k in ('policy', 'assume') if k in command}
            self.paused = action == 'pause'
            self.version = uuid.uuid4().hex
            self.error = None
            self.priority()
            if not self.thread:
                self.thread = threading.Thread(target=self.run, name='virtual-account', daemon=True)
                self.thread.start()
            self.cv.notify_all()
            return self.view()

    def launch(self):
        # Use a clean environment without inherited application credentials.
        self.proc = subprocess.Popen([self.node, str(ROOT / 'paper-runner.cjs')],
            cwd=ROOT, env={}, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, encoding='utf-8')

    def exchange(self, message):
        p = self.proc
        p.stdin.write(json.dumps(message, allow_nan=False, separators=(',', ':')) + '\n')
        p.stdin.flush()
        if not select.select([p.stdout], [], [], 4)[0]:
            raise TimeoutError()
        return json.loads(p.stdout.readline())

    def apply(self, version, message):
        result = self.exchange(message)
        with self.cv:
            if version != self.version or self.closed:
                return None
            self.state = result['state']
            self.error = None
            self.priority(None if self.state.get('paused') or self.state.get('position') else self.state['policy'])
            self.cv.notify_all()
            return result.get('request')

    def run(self):
        current = None
        while True:
            with self.cv:
                self.cv.wait_for(lambda: self.closed or
                    not self.paused and not (self.state or {}).get('paused'))
                if self.closed:
                    return
                version = self.version
                init = dict(self.options, state=self.state, interrupted=bool(self.error)) if current != version else None
            try:
                if not self.proc:
                    self.launch()
                current = version
                # Keep the bounded scanner journal private to this loop. Read
                # it atomically with balances so each signal is counted once.
                with self.quotes.app.cv:
                    tick = self.quotes.market()
                    tick['deposits'] = list(self.quotes.app.paper_deposits)
                req = self.apply(version, dict(init=init, tick=tick))
                if req:
                    result = self.quotes.read(req['action'], req['ref'])
                    if self.closed:
                        return
                    self.apply(version, dict(result=result, at=time.time()))
            except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
                self.shutdown_process()
                current = None
                with self.cv:
                    if version == self.version:
                        self.priority()
                        self.error = 'Virtual checks interrupted. Retrying with a new baseline.'
            with self.cv:
                # Resample the local cache. This does not poll Solana per viewer.
                self.cv.wait_for(lambda: self.closed or version != self.version,
                                 timeout=2 if self.error else .5)

    def shutdown_process(self):
        p, self.proc = self.proc, None
        if p:
            if p.poll() is None:
                p.terminate()
                try:
                    p.wait(timeout=1)
                except subprocess.TimeoutExpired:
                    p.kill()
                    p.wait()
            # A terminated worker can leave a buffered write which also
            # raises BrokenPipeError on close. Do not kill the recovery loop.
            for pipe in (p.stdin, p.stdout):
                try:
                    pipe.close()
                except OSError:
                    pass

    def close(self):
        with self.cv:
            self.closed = True
            self.priority()
            self.cv.notify_all()
        if self.thread:
            self.thread.join(timeout=1.5)
        self.shutdown_process()
