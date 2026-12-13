#!/usr/bin/env python3
"""
Headless Chrome E2E verifier for BallsWar (Desktop 1280x800 + Mobile 390x844).
Uses only Python 3 stdlib (http.server, socket RFC6455 WebSocket, urllib, json)
and Google Chrome DevTools Protocol (--headless=new).

Outputs JSON + text summary and captures screenshots to /tmp/ballwar_e2e_screenshots/.
Exits 0 if all checks pass, 1 if any check fails.
"""

import base64
import functools
import hashlib
import http.server
import json
import os
import shutil
import socket
import socketserver
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCREENSHOT_DIR = '/tmp/ballwar_e2e_screenshots'


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.png': 'image/png',
        '.svg': 'image/svg+xml',
        '.json': 'application/json',
    }

    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class MinimalWebSocket:
    """Minimal pure-Python RFC6455 client over TCP socket."""

    def __init__(self, ws_url, timeout=15.0):
        parsed = urllib.parse.urlparse(ws_url)
        host = parsed.hostname or '127.0.0.1'
        port = parsed.port or 80
        path = parsed.path or '/'
        if parsed.query:
            path += '?' + parsed.query

        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.settimeout(timeout)

        key = base64.b64encode(os.urandom(16)).decode('ascii')
        req = (
            f'GET {path} HTTP/1.1\r\n'
            f'Host: {host}:{port}\r\n'
            f'Upgrade: websocket\r\n'
            f'Connection: Upgrade\r\n'
            f'Sec-WebSocket-Key: {key}\r\n'
            f'Sec-WebSocket-Version: 13\r\n\r\n'
        )
        self.sock.sendall(req.encode('ascii'))

        buf = b''
        while b'\r\n\r\n' not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError('WebSocket handshake closed unexpectedly')
            buf += chunk
        header_bytes, rest = buf.split(b'\r\n\r\n', 1)
        header_text = header_bytes.decode('latin-1')
        if '101' not in header_text.splitlines()[0]:
            raise RuntimeError(f'WebSocket handshake failed: {header_text}')
        expected_accept = base64.b64encode(
            hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode('ascii')).digest()
        ).decode('ascii')
        if expected_accept not in header_text:
            raise RuntimeError('WebSocket Sec-WebSocket-Accept mismatch')
        self._buf = bytearray(rest)

    def _read_exact(self, n):
        while len(self._buf) < n:
            chunk = self.sock.recv(max(4096, n - len(self._buf)))
            if not chunk:
                raise EOFError('WebSocket connection closed')
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def send_text(self, text):
        payload = text.encode('utf-8')
        length = len(payload)
        mask_key = os.urandom(4)
        header = bytearray([0x81])  # FIN + text frame
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack('!H', length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack('!Q', length))
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _send_pong(self, payload=b''):
        mask_key = os.urandom(4)
        length = len(payload)
        header = bytearray([0x8A, 0x80 | length])
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def recv_text(self, timeout=15.0):
        self.sock.settimeout(timeout)
        fragments = []
        while True:
            b1, b2 = self._read_exact(2)
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack('!H', self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack('!Q', self._read_exact(8))[0]
            mask_key = self._read_exact(4) if masked else None
            payload = self._read_exact(length)
            if mask_key:
                payload = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))

            if opcode == 0x8:  # close
                raise EOFError('WebSocket closed by remote')
            if opcode == 0x9:  # ping
                self._send_pong(payload)
                continue
            if opcode == 0xA:  # pong
                continue
            if opcode in (0x1, 0x0):
                fragments.append(payload)
                if fin:
                    return b''.join(fragments).decode('utf-8')

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


class CDPClient:
    def __init__(self, ws_url):
        self.ws = MinimalWebSocket(ws_url)
        self.next_id = 1
        self.console_errors = []
        self.page_errors = []
        self.log_errors = []

    def _handle_event(self, msg):
        method = msg.get('method')
        params = msg.get('params', {})
        if method == 'Runtime.consoleAPICalled':
            if params.get('type') == 'error':
                args_txt = ' '.join(
                    str(a.get('value', a.get('description', ''))) for a in params.get('args', [])
                )
                self.console_errors.append(args_txt)
        elif method == 'Runtime.exceptionThrown':
            details = params.get('exceptionDetails', {})
            exc = details.get('exception', {})
            text = details.get('text', '')
            desc = exc.get('description') or exc.get('value') or text
            self.page_errors.append(str(desc))
        elif method == 'Log.entryAdded':
            entry = params.get('entry', {})
            if entry.get('level') == 'error':
                url = entry.get('url', '')
                text = entry.get('text', '')
                # Ignore external CDN font errors when running offline
                if 'fonts.googleapis.com' in url or 'fonts.gstatic.com' in url:
                    return
                self.log_errors.append(f"{text} ({url})" if url else text)

    def call(self, method, params=None, timeout=15.0):
        msg_id = self.next_id
        self.next_id += 1
        self.ws.send_text(json.dumps({'id': msg_id, 'method': method, 'params': params or {}}))
        deadline = time.monotonic() + timeout
        while True:
            rem = max(0.05, deadline - time.monotonic())
            raw = self.ws.recv_text(timeout=rem)
            data = json.loads(raw)
            if 'id' in data and data['id'] == msg_id:
                if 'error' in data:
                    raise RuntimeError(f"CDP error for {method}: {data['error']}")
                return data.get('result', {})
            if 'method' in data:
                self._handle_event(data)

    def drain_events(self, wait_sec=0.15):
        deadline = time.monotonic() + wait_sec
        while time.monotonic() < deadline:
            rem = max(0.02, deadline - time.monotonic())
            try:
                raw = self.ws.recv_text(timeout=rem)
            except (socket.timeout, TimeoutError):
                break
            data = json.loads(raw)
            if 'method' in data:
                self._handle_event(data)

    def eval_js(self, expr, await_promise=True):
        res = self.call(
            'Runtime.evaluate',
            {
                'expression': expr,
                'returnByValue': True,
                'awaitPromise': await_promise,
            },
        )
        if 'exceptionDetails' in res:
            exc = res['exceptionDetails']
            raise RuntimeError(f"JS eval exception: {exc.get('text')} {exc.get('exception', {}).get('description', '')}")
        return res.get('result', {}).get('value')

    def click(self, selector):
        rect = self.eval_js(
            f"""(() => {{
                const el = document.querySelector({json.dumps(selector)});
                if (!el) return {{ missing: true }};
                el.scrollIntoView({{ block: 'center', inline: 'center' }});
                const r = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                return {{
                    missing: false,
                    hidden: style.display === 'none' || style.visibility === 'hidden',
                    disabled: Boolean(el.disabled),
                    x: r.left + r.width / 2,
                    y: r.top + r.height / 2,
                    width: r.width,
                    height: r.height,
                }};
            }})()"""
        )
        if rect.get('missing'):
            raise RuntimeError(f'Selector not found: {selector}')
        if rect.get('hidden') or rect.get('width', 0) <= 0 or rect.get('height', 0) <= 0:
            raise RuntimeError(f'Selector not visible: {selector} ({rect})')
        if rect.get('disabled'):
            raise RuntimeError(f'Selector is disabled: {selector}')
        x, y = rect['x'], rect['y']
        self.call('Input.dispatchMouseEvent', {'type': 'mouseMoved', 'x': x, 'y': y})
        self.call('Input.dispatchMouseEvent', {'type': 'mousePressed', 'x': x, 'y': y, 'button': 'left', 'clickCount': 1})
        self.call('Input.dispatchMouseEvent', {'type': 'mouseReleased', 'x': x, 'y': y, 'button': 'left', 'clickCount': 1})

    def set_input(self, selector, value):
        ok = self.eval_js(
            f"""(() => {{
                const el = document.querySelector({json.dumps(selector)});
                if (!el) return false;
                el.focus();
                el.value = {json.dumps(value)};
                el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                return true;
            }})()"""
        )
        if not ok:
            raise RuntimeError(f'Input selector not found: {selector}')

    def screenshot(self, filename):
        res = self.call('Page.captureScreenshot', {'format': 'png'})
        path = os.path.join(SCREENSHOT_DIR, filename)
        with open(path, 'wb') as f:
            f.write(base64.b64decode(res['data']))
        return path

    def reset_errors(self):
        self.drain_events(0.05)
        self.console_errors.clear()
        self.page_errors.clear()
        self.log_errors.clear()

    def collect_errors(self):
        self.drain_events(0.1)
        return {
            'console': list(self.console_errors),
            'page': list(self.page_errors),
            'log': list(self.log_errors),
        }

    def close(self):
        self.ws.close()


def launch_chrome(debug_port, user_data_dir):
    chrome_bin = shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chromium-browser')
    if not chrome_bin:
        raise RuntimeError('google-chrome binary not found on PATH')
    cmd = [
        chrome_bin,
        '--headless=new',
        f'--remote-debugging-port={debug_port}',
        f'--user-data-dir={user_data_dir}',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--mute-audio',
        'about:blank',
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + 15.0
    ws_url = None
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f'Chrome exited early with code {proc.returncode}')
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{debug_port}/json/list', timeout=1.0) as resp:
                targets = json.loads(resp.read().decode('utf-8'))
                for t in targets:
                    if t.get('type') == 'page' and t.get('webSocketDebuggerUrl'):
                        ws_url = t['webSocketDebuggerUrl']
                        break
            if ws_url:
                break
        except Exception:
            time.sleep(0.15)
    if not ws_url:
        proc.terminate()
        raise RuntimeError('Timed out waiting for Chrome DevTools WebSocket URL')
    return proc, ws_url


def run_browser_e2e():
    os.makedirs(SCREENSHOT_DIR, exist_ok=True)
    handler = functools.partial(QuietHandler, directory=PROJECT_ROOT)
    httpd = ThreadedHTTPServer(('127.0.0.1', 0), handler)
    http_port = httpd.server_address[1]
    server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    server_thread.start()

    debug_port = find_free_port()
    user_data_dir = tempfile.mkdtemp(prefix='ballwar_chrome_')
    chrome_proc = None
    cdp = None
    results = []
    screenshots = []

    def record(test_id, name, fn):
        try:
            metrics = fn() or {}
            results.append({'id': test_id, 'name': name, 'passed': True, 'metrics': metrics})
        except Exception as exc:
            results.append({'id': test_id, 'name': name, 'passed': False, 'error': str(exc)})

    base_url = f'http://127.0.0.1:{http_port}/index.html'

    try:
        chrome_proc, ws_url = launch_chrome(debug_port, user_data_dir)
        cdp = CDPClient(ws_url)
        cdp.call('Page.enable')
        cdp.call('Runtime.enable')
        cdp.call('Log.enable')

        # ==================== DESKTOP 1280x800 ====================
        def test_desktop_lobby_and_dex():
            cdp.call('Emulation.setDeviceMetricsOverride', {
                'width': 1280,
                'height': 800,
                'deviceScaleFactor': 1,
                'mobile': False,
            })
            cdp.reset_errors()
            cdp.call('Page.navigate', {'url': base_url})
            # Wait for DOM + module init
            deadline = time.monotonic() + 10.0
            ready = False
            while time.monotonic() < deadline:
                ready = cdp.eval_js("document.readyState === 'complete' && Boolean(document.querySelector('#btn-open-dex'))")
                if ready:
                    break
                time.sleep(0.15)
            if not ready:
                raise RuntimeError('Page failed to finish loading')
            time.sleep(0.6)

            errs = cdp.collect_errors()
            if errs['console'] or errs['page'] or errs['log']:
                raise RuntimeError(f"Browser errors on Desktop load: {errs}")

            counts = cdp.eval_js("""(() => ({
                dexBtn: document.querySelector('#btn-open-dex')?.textContent || '',
                kicker: document.querySelector('#lobby-kicker')?.textContent || '',
                unlocked: document.querySelector('#strip-unlocked')?.textContent || '',
                sbCount: document.querySelectorAll('#sb-p1-grid .mini-ball-btn').length,
            }))()""")
            screenshots.append(cdp.screenshot('desktop_lobby.png'))

            failures = []
            if '150' not in counts['dexBtn']:
                failures.append(f"Expected '150' in #btn-open-dex, got '{counts['dexBtn']}'")
            if '150' not in counts['kicker'] or '150' not in counts['unlocked']:
                failures.append(f"Expected '150' in lobby counts, got {counts}")
            if counts['sbCount'] != 150:
                failures.append(f"Expected 150 sandbox grid buttons, got {counts['sbCount']}")

            # Open Ball Dex and search "countryball"
            cdp.click('#btn-open-dex')
            time.sleep(0.3)
            dex_open = cdp.eval_js("!document.querySelector('#modal-dex').classList.contains('hidden')")
            if not dex_open:
                raise RuntimeError('Ball Dex modal did not open')

            cdp.set_input('#dex-search', 'countryball')
            time.sleep(0.35)
            dex_info = cdp.eval_js("""(() => {
                const cards = Array.from(document.querySelectorAll('#dex-grid .dex-card'));
                let nonBlank = 0;
                const clipped = [];
                for (const card of cards) {
                    const c = card.querySelector('canvas');
                    if (!c) continue;
                    const ctx = c.getContext('2d');
                    const w = c.width, h = c.height;
                    const data = ctx.getImageData(0, 0, w, h).data;
                    let minX = w, maxX = -1, minY = h, maxY = -1, count = 0;
                    for (let y = 0; y < h; y++) {
                        for (let x = 0; x < w; x++) {
                            const a = data[(y * w + x) * 4 + 3];
                            if (a > 20) {
                                count++;
                                if (a > 80) {
                                    if (x < minX) minX = x;
                                    if (x > maxX) maxX = x;
                                    if (y < minY) minY = y;
                                    if (y > maxY) maxY = y;
                                }
                            }
                        }
                    }
                    if (count >= 40) nonBlank++;
                    if (maxX >= 0) {
                        const touchesLR = (minX === 0 && maxX === w - 1);
                        const touchesTB = (minY === 0 && maxY === h - 1);
                        if (touchesLR || touchesTB) {
                            clipped.push({ id: card.dataset.ballId, minX, maxX, minY, maxY, w, h });
                        }
                    }
                }
                return {
                    cardCount: cards.length,
                    nonBlankCanvases: nonBlank,
                    clipped,
                    ids: cards.map(c => c.dataset.ballId),
                };
            })()""")
            screenshots.append(cdp.screenshot('desktop_dex_countryballs.png'))
            cdp.click('#btn-close-dex')
            time.sleep(0.2)

            if dex_info['cardCount'] < 23:
                failures.append(f"Expected >= 23 Countryball cards in Dex search, got {dex_info['cardCount']}")
            if dex_info['nonBlankCanvases'] < dex_info['cardCount']:
                failures.append(f"Some Dex card canvases were blank: {dex_info['nonBlankCanvases']}/{dex_info['cardCount']}")
            if dex_info['clipped']:
                failures.append(f"Dex preview overflow/clipping detected: {dex_info['clipped']}")

            errs2 = cdp.collect_errors()
            if errs2['console'] or errs2['page'] or errs2['log']:
                failures.append(f"Browser errors during Ball Dex check: {errs2}")
            if failures:
                raise RuntimeError('; '.join(failures))
            return {'counts': counts, 'dexCardCount': dex_info['cardCount'], 'nonBlankCanvases': dex_info['nonBlankCanvases']}

        record('B-01', 'Desktop 1280x800: Lobby 150 counts, zero errors, Ball Dex Countryball search (>=23 cards + preview fit)', test_desktop_lobby_and_dex)

        def run_desktop_sandbox_duel(p1_id, p2_id, screenshot_prefix):
            cdp.reset_errors()
            # Ensure back in lobby or navigate cleanly
            if cdp.eval_js("document.querySelector('#view-sandbox').classList.contains('hidden')"):
                if not cdp.eval_js("document.querySelector('#btn-back-lobby').classList.contains('hidden')"):
                    cdp.click('#btn-back-lobby')
                    time.sleep(0.25)
                cdp.click('#btn-mode-sandbox')
                time.sleep(0.3)

            has_p1 = cdp.eval_js(f"Boolean(document.querySelector('#sb-p1-grid .mini-ball-btn[data-ball-id={json.dumps(p1_id)}]'))")
            has_p2 = cdp.eval_js(f"Boolean(document.querySelector('#sb-p2-grid .mini-ball-btn[data-ball-id={json.dumps(p2_id)}]'))")
            if not has_p1 or not has_p2:
                raise RuntimeError(f"Missing Sandbox ball button(s): {p1_id}={has_p1}, {p2_id}={has_p2}")

            cdp.set_input('#sb-p1-search', p1_id)
            cdp.set_input('#sb-p2-search', p2_id)
            time.sleep(0.2)
            cdp.click(f'#sb-p1-grid .mini-ball-btn[data-ball-id={json.dumps(p1_id)}]')
            cdp.click(f'#sb-p2-grid .mini-ball-btn[data-ball-id={json.dumps(p2_id)}]')
            time.sleep(0.25)

            preview_ok = cdp.eval_js("""(() => {
                const checkCanvas = (id) => {
                    const c = document.querySelector(id);
                    if (!c) return { nonBlank: false, contained: false };
                    const w = c.width, h = c.height;
                    const data = c.getContext('2d').getImageData(0, 0, w, h).data;
                    let minX = w, maxX = -1, minY = h, maxY = -1, count = 0;
                    for (let y = 0; y < h; y++) {
                        for (let x = 0; x < w; x++) {
                            const a = data[(y * w + x) * 4 + 3];
                            if (a > 20) {
                                count++;
                                if (a > 80) {
                                    if (x < minX) minX = x;
                                    if (x > maxX) maxX = x;
                                    if (y < minY) minY = y;
                                    if (y > maxY) maxY = y;
                                }
                            }
                        }
                    }
                    const contained = maxX >= 0 && minX >= 1 && maxX <= w - 2 && minY >= 1 && maxY <= h - 2;
                    return {
                        nonBlank: count >= 60,
                        contained,
                        bbox: { minX, maxX, minY, maxY, w, h },
                    };
                };
                return {
                    p1Text: document.querySelector('#sb-p1-selected')?.textContent || '',
                    p2Text: document.querySelector('#sb-p2-selected')?.textContent || '',
                    c1: checkCanvas('#sb-canvas-1'),
                    c2: checkCanvas('#sb-canvas-2'),
                };
            })()""")
            if not preview_ok['c1']['nonBlank'] or not preview_ok['c2']['nonBlank']:
                raise RuntimeError(f"Sandbox preview canvas blank for {p1_id} vs {p2_id}: {preview_ok}")
            if not preview_ok['c1']['contained'] or not preview_ok['c2']['contained']:
                raise RuntimeError(f"Sandbox preview exceeded fit margins for {p1_id} vs {p2_id}: {preview_ok}")

            screenshots.append(cdp.screenshot(f'{screenshot_prefix}_sandbox.png'))

            # Launch duel & lock aim
            cdp.click('#btn-sandbox-fight')
            time.sleep(0.3)
            cdp.click('#btn-lock-aim')
            time.sleep(0.35)

            frame1 = cdp.eval_js("document.querySelector('#arena-canvas').toDataURL()")
            time.sleep(2.4)
            frame2 = cdp.eval_js("document.querySelector('#arena-canvas').toDataURL()")
            screenshots.append(cdp.screenshot(f'{screenshot_prefix}_arena.png'))

            hud = cdp.eval_js("""(() => ({
                p1Ball: document.querySelector('#hud-p1-ball')?.textContent || '',
                p2Ball: document.querySelector('#hud-p2-ball')?.textContent || '',
                timer: document.querySelector('#hud-timer')?.textContent || '',
                inArena: !document.querySelector('#view-arena').classList.contains('hidden'),
            }))()""")

            errs = cdp.collect_errors()
            if errs['console'] or errs['page'] or errs['log']:
                raise RuntimeError(f"Browser errors during {p1_id} vs {p2_id} duel: {errs}")
            if not hud['inArena']:
                raise RuntimeError('Arena view not active during duel')
            if frame1 == frame2:
                raise RuntimeError(f'Arena canvas did not animate over 2.4s for {p1_id} vs {p2_id}')

            return {'preview': preview_ok, 'hud': hud, 'animated': True}

        record('B-02', 'Desktop 1280x800: Sandbox duel chile vs germany animates cleanly with preview fit & zero errors', lambda: run_desktop_sandbox_duel('chile', 'germany', 'desktop_chile_germany'))
        record('B-03', 'Desktop 1280x800: Sandbox duel kazakhstan vs nepal animates cleanly with preview fit & zero errors', lambda: run_desktop_sandbox_duel('kazakhstan', 'nepal', 'desktop_kazakhstan_nepal'))
        record('B-05', 'Desktop 1280x800: Sandbox duel singapore vs egypt animates cleanly with preview fit & zero errors', lambda: run_desktop_sandbox_duel('singapore', 'egypt', 'desktop_singapore_egypt'))
        record('B-06', 'Desktop 1280x800: Sandbox duel switzerland vs mongolia animates cleanly with preview fit & zero errors', lambda: run_desktop_sandbox_duel('switzerland', 'mongolia', 'desktop_switzerland_mongolia'))

        # ==================== MOBILE 390x844 ====================
        def test_mobile_responsive_no_overflow():
            cdp.call('Emulation.setDeviceMetricsOverride', {
                'width': 390,
                'height': 844,
                'deviceScaleFactor': 2,
                'mobile': True,
                'hasTouch': True,
            })
            cdp.reset_errors()
            cdp.call('Page.navigate', {'url': base_url})
            deadline = time.monotonic() + 10.0
            while time.monotonic() < deadline:
                if cdp.eval_js("document.readyState === 'complete' && Boolean(document.querySelector('#btn-open-dex'))"):
                    break
                time.sleep(0.15)
            time.sleep(0.5)

            lobby_dims = cdp.eval_js("""(() => ({
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
            }))()""")
            screenshots.append(cdp.screenshot('mobile_lobby.png'))
            if lobby_dims['scrollWidth'] > lobby_dims['innerWidth']:
                raise RuntimeError(f"Mobile Lobby horizontal overflow: scrollWidth={lobby_dims['scrollWidth']} > innerWidth={lobby_dims['innerWidth']}")

            # Mobile Ball Dex
            cdp.click('#btn-open-dex')
            time.sleep(0.35)
            cdp.set_input('#dex-search', 'countryball')
            time.sleep(0.3)
            dex_dims = cdp.eval_js("""(() => ({
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
                cards: document.querySelectorAll('#dex-grid .dex-card').length,
            }))()""")
            screenshots.append(cdp.screenshot('mobile_dex.png'))
            cdp.click('#btn-close-dex')
            time.sleep(0.25)
            if dex_dims['scrollWidth'] > dex_dims['innerWidth']:
                raise RuntimeError(f"Mobile Ball Dex horizontal overflow: scrollWidth={dex_dims['scrollWidth']} > innerWidth={dex_dims['innerWidth']}")

            # Mobile Sandbox -> Chile vs Germany Arena
            cdp.click('#btn-mode-sandbox')
            time.sleep(0.35)
            has_chile = cdp.eval_js("Boolean(document.querySelector('#sb-p1-grid .mini-ball-btn[data-ball-id=\"chile\"]'))")
            has_germany = cdp.eval_js("Boolean(document.querySelector('#sb-p2-grid .mini-ball-btn[data-ball-id=\"germany\"]'))")
            if not has_chile or not has_germany:
                raise RuntimeError(f"Mobile Sandbox missing chile={has_chile} or germany={has_germany}")

            cdp.set_input('#sb-p1-search', 'chile')
            cdp.set_input('#sb-p2-search', 'germany')
            time.sleep(0.2)
            cdp.click('#sb-p1-grid .mini-ball-btn[data-ball-id="chile"]')
            cdp.click('#sb-p2-grid .mini-ball-btn[data-ball-id="germany"]')
            time.sleep(0.2)
            cdp.click('#btn-sandbox-fight')
            time.sleep(0.35)
            cdp.click('#btn-lock-aim')
            time.sleep(0.35)
            m_frame1 = cdp.eval_js("document.querySelector('#arena-canvas').toDataURL()")
            time.sleep(1.8)
            m_frame2 = cdp.eval_js("document.querySelector('#arena-canvas').toDataURL()")

            arena_dims = cdp.eval_js("""(() => ({
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
                inArena: !document.querySelector('#view-arena').classList.contains('hidden'),
            }))()""")
            screenshots.append(cdp.screenshot('mobile_arena.png'))
            if not arena_dims['inArena']:
                raise RuntimeError('Mobile Arena view not active')
            if arena_dims['scrollWidth'] > arena_dims['innerWidth']:
                raise RuntimeError(f"Mobile Arena horizontal overflow: scrollWidth={arena_dims['scrollWidth']} > innerWidth={arena_dims['innerWidth']}")
            if m_frame1 == m_frame2:
                raise RuntimeError('Mobile Arena canvas did not animate over 1.8s')

            errs = cdp.collect_errors()
            if errs['console'] or errs['page'] or errs['log']:
                raise RuntimeError(f"Mobile browser errors: {errs}")

            return {'lobby': lobby_dims, 'dex': dex_dims, 'arena': arena_dims, 'animated': True}

        record('B-04', 'Mobile 390x844: Zero horizontal overflow, animated Arena & zero errors in Lobby, Ball Dex, and Arena', test_mobile_responsive_no_overflow)

    finally:
        if cdp is not None:
            cdp.close()
        if chrome_proc is not None:
            try:
                chrome_proc.terminate()
                chrome_proc.wait(timeout=4)
            except Exception:
                chrome_proc.kill()
        httpd.shutdown()
        httpd.server_close()
        shutil.rmtree(user_data_dir, ignore_errors=True)

    passed_count = sum(1 for r in results if r['passed'])
    failed_count = len(results) - passed_count
    report = {
        'passed': passed_count,
        'failed': failed_count,
        'total': len(results),
        'screenshots': screenshots,
        'results': results,
    }
    print(json.dumps(report, indent=2))
    return 0 if failed_count == 0 else 1


if __name__ == '__main__':
    sys.exit(run_browser_e2e())
