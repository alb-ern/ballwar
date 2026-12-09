#!/usr/bin/env python3
"""
BallsWar — Rapid Headless Highlight Video Pipeline

Renders crisp, button-free fight highlight MP4s (default 9:16 1080x1920 vertical Shorts,
with optional 1:1 and 16:9), complete with auto-scouted dramatic seeds, play-by-play captions,
KO slow-motion finish, and offline-synthesized game SFX.

Uses in-browser WebCodecs H.264 Annex-B encoding split across parallel headless Chrome workers
(zero 8.3 MB raw RGBA IPC copies, zero ffmpeg x264 re-encoding) with an automatic `--encoder raw`
fallback. Runs 100% headlessly (--headless=new, --mute-audio) with zero desktop, window, mouse,
keyboard, or speaker interference.

Examples:
  python3 scripts/render_video.py --p1 verity --p2 spider --out videos/verity_vs_spider.mp4
  python3 scripts/render_video.py --p1 humanintelligence --p2 claude --seed 21520361
  python3 scripts/render_video.py --p1 hook --p2 blade --relics1 homing_ricochet --relics2 titan_growth
  python3 scripts/render_video.py --p1 verity,blade --p2 spider,hook --aspect 16:9 --theme cosmic_omega
"""
import argparse
import http.server
import json
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
from synth_sfx import synthesize_sfx_wav  # noqa: E402


def parse_csv(val: str) -> list[str]:
    if not val:
        return []
    return [x.strip().lower() for x in val.split(',') if x.strip()]


def find_chrome() -> str:
    for candidate in ('google-chrome', 'chromium', 'chromium-browser'):
        p = shutil.which(candidate)
        if p:
            return p
    raise RuntimeError('No Chromium/Google Chrome binary found on PATH.')


def find_ffmpeg() -> str:
    p = shutil.which('ffmpeg')
    if not p:
        raise RuntimeError('ffmpeg not found on PATH.')
    return p


class PipelineState:
    def __init__(self, job: dict, ffmpeg_bin: str, tmp_dir: Path, temp_video_path: str, threads: int, mode: str):
        self.job = job
        self.ffmpeg_bin = ffmpeg_bin
        self.tmp_dir = tmp_dir
        self.temp_video_path = temp_video_path
        self.threads = threads
        self.mode = mode  # 'webcodecs' or 'raw'
        self.meta = None
        self.ffmpeg_proc = None
        self.ffmpeg_stderr_path = temp_video_path + '.ffmpeg.log'
        self.ffmpeg_log_file = None
        self.frames_written = 0
        self.meta_event = threading.Event()
        self.done_event = threading.Event()
        self.expected_chunks = 0
        self.chunks: dict[int, Path] = {}
        self.chunk_frames: dict[int, int] = {}
        self.error = None
        self.lock = threading.Lock()
        self.start_time = time.time()

    def start_ffmpeg(self, width: int, height: int, fps: int):
        self.ffmpeg_log_file = open(self.ffmpeg_stderr_path, 'wb')
        cmd = [
            'nice', '-n', '5',
            self.ffmpeg_bin,
            '-y',
            '-loglevel', 'error',
            '-f', 'rawvideo',
            '-pix_fmt', 'rgba',
            '-s', f'{width}x{height}',
            '-r', str(fps),
            '-i', 'pipe:0',
            '-an',
            '-c:v', 'libx264',
            '-preset', 'fast',
            '-crf', '18',
            '-pix_fmt', 'yuv420p',
            '-threads', str(self.threads),
            self.temp_video_path,
        ]
        self.ffmpeg_proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=self.ffmpeg_log_file,
        )

    def write_frame(self, raw_bytes: bytes):
        with self.lock:
            if not self.ffmpeg_proc or self.ffmpeg_proc.stdin is None:
                raise RuntimeError('ffmpeg process not started before frame upload')
            self.ffmpeg_proc.stdin.write(raw_bytes)
            self.frames_written += 1

    def save_chunk(self, worker_idx: int, frames: int, payload: bytes):
        chunk_path = self.tmp_dir / f'chunk_{worker_idx}.h264'
        chunk_path.write_bytes(payload)
        with self.lock:
            self.chunks[worker_idx] = chunk_path
            self.chunk_frames[worker_idx] = frames
            self.frames_written += frames
            if self.expected_chunks > 0 and len(self.chunks) >= self.expected_chunks:
                self.done_event.set()

    def finish_ffmpeg(self) -> int:
        with self.lock:
            proc = self.ffmpeg_proc
            if not proc:
                return 0
            try:
                if proc.stdin:
                    proc.stdin.flush()
                    proc.stdin.close()
            except Exception:
                pass
            rc = proc.wait(timeout=120)
            if self.ffmpeg_log_file:
                self.ffmpeg_log_file.close()
                self.ffmpeg_log_file = None
            return rc


def make_handler(state: PipelineState, root_dir: Path):
    class RecorderHTTPHandler(http.server.SimpleHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root_dir), **kwargs)

        def log_message(self, format, *args):
            pass

        def do_GET(self):
            parsed = urlparse(self.path)
            if parsed.path == '/job.json':
                body = json.dumps(state.job).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(body)
                return
            super().do_GET()

        def do_POST(self):
            parsed = urlparse(self.path)
            qs = parse_qs(parsed.query)
            length = int(self.headers.get('Content-Length', '0'))
            data = self.rfile.read(length) if length > 0 else b''

            try:
                if parsed.path == '/meta':
                    meta = json.loads(data.decode('utf-8'))
                    state.meta = meta
                    if state.mode == 'raw':
                        state.start_ffmpeg(int(meta['width']), int(meta['height']), int(meta['fps']))
                    self._send_ok()
                elif parsed.path == '/frame':
                    state.write_frame(data)
                    self._send_ok()
                elif parsed.path == '/chunk':
                    w_idx = int(qs.get('worker', ['0'])[0])
                    n_frames = int(qs.get('frames', ['0'])[0])
                    state.save_chunk(w_idx, n_frames, data)
                    self._send_ok()
                elif parsed.path == '/done':
                    done_mode = qs.get('mode', ['raw'])[0]
                    self._send_ok()
                    if done_mode == 'meta':
                        state.meta_event.set()
                    else:
                        state.done_event.set()
                elif parsed.path == '/error':
                    payload = json.loads(data.decode('utf-8')) if data else {}
                    state.error = payload.get('error', 'Unknown browser error')
                    self._send_ok()
                    state.meta_event.set()
                    state.done_event.set()
                else:
                    self.send_response(404)
                    self.send_header('Content-Length', '0')
                    self.end_headers()
            except Exception as exc:
                state.error = f'Server handler error on {parsed.path}: {exc}'
                state.meta_event.set()
                state.done_event.set()
                self.send_response(500)
                self.send_header('Content-Length', '0')
                self.end_headers()

        def _send_ok(self):
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', '2')
            self.end_headers()
            self.wfile.write(b'{}')

    return RecorderHTTPHandler


class ReusableTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def spawn_chrome(chrome_bin: str, profile_dir: Path, url: str, nice_val: int = 5) -> subprocess.Popen:
    cmd = [
        'nice', '-n', str(nice_val),
        chrome_bin,
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu-sandbox',
        '--mute-audio',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--autoplay-policy=no-user-gesture-required',
        f'--user-data-dir={profile_dir}',
        '--window-size=1200,900',
        url,
    ]
    return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def terminate_procs(procs: list[subprocess.Popen]):
    for p in procs:
        if p and p.poll() is None:
            try:
                p.terminate()
            except Exception:
                pass
    for p in procs:
        if p and p.poll() is None:
            try:
                p.wait(timeout=4)
            except subprocess.TimeoutExpired:
                try:
                    p.kill()
                except Exception:
                    pass


def render_video(args) -> dict:
    chrome_bin = find_chrome()
    ffmpeg_bin = find_ffmpeg()

    team1 = parse_csv(args.p1)
    team2 = parse_csv(args.p2)
    if not team1 or not team2:
        raise ValueError('--p1 and --p2 must specify at least one ball ID each.')
    if len(team1) != len(team2) or len(team1) not in (1, 2):
        raise ValueError('--p1 and --p2 must both have 1 ball (1v1) or 2 balls (2v2).')

    if args.out:
        out_path = Path(args.out)
        if not out_path.is_absolute():
            out_path = REPO_ROOT / out_path
    else:
        slug = f"{'_'.join(team1)}_vs_{'_'.join(team2)}.mp4"
        out_path = REPO_ROOT / 'videos' / slug
    out_path.parent.mkdir(parents=True, exist_ok=True)

    custom_captions = None
    if args.captions_json:
        with open(args.captions_json, 'r', encoding='utf-8') as cf:
            custom_captions = json.load(cf)

    job = {
        'team1': team1,
        'team2': team2,
        'relics1': parse_csv(args.relics1),
        'relics2': parse_csv(args.relics2),
        'aspect': args.aspect,
        'fps': args.fps,
        'theme': args.theme,
        'trail': args.trail,
        'seed': args.seed,
        'baseSeed': args.base_seed,
        'scoutAttempts': args.scout,
        'preferWinner': args.prefer_winner,
        'suddenDeathStart': args.sudden_death,
        'customCaptions': custom_captions,
    }

    t0 = time.time()
    tmp_dir = Path(tempfile.mkdtemp(prefix='ballwar_vid_'))
    temp_video = str(tmp_dir / 'video_silent.mp4')
    temp_wav = str(tmp_dir / 'sfx.wav')

    encoder_mode = args.encoder
    state = PipelineState(job, ffmpeg_bin, tmp_dir, temp_video, threads=args.threads, mode=encoder_mode)
    server = ReusableTCPServer(('127.0.0.1', 0), make_handler(state, REPO_ROOT))
    port = server.server_address[1]
    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    procs: list[subprocess.Popen] = []
    try:
        timeout_sec = max(60, args.timeout)

        if encoder_mode == 'webcodecs':
            # Phase 1: Lightweight metadata + scouting pass (~1-2s)
            meta_proc = spawn_chrome(chrome_bin, tmp_dir / 'prof_meta', f'http://127.0.0.1:{port}/recorder.html?mode=meta')
            procs.append(meta_proc)
            if not state.meta_event.wait(timeout=min(90, timeout_sec)):
                raise TimeoutError('Metadata/scouting pass timed out.')
            terminate_procs([meta_proc])
            procs.clear()

            if state.error:
                raise RuntimeError(state.error)
            if not state.meta:
                raise RuntimeError('Meta pass finished without sending metadata.')

            meta = state.meta
            if not meta.get('webcodecsCodec'):
                # Automatic seamless fallback to raw RGBA mode if browser lacks WebCodecs H.264
                encoder_mode = 'raw'
                state.mode = 'raw'
                state.meta = None
                state.done_event.clear()
            else:
                total_frames = int(meta['totalFrames'])
                fps = int(meta['fps'])
                job['resolvedSeed'] = meta['seed']
                job['webcodecsCodec'] = meta['webcodecsCodec']

                requested_workers = max(1, min(8, int(args.workers)))
                num_workers = 1 if total_frames < 180 else min(requested_workers, total_frames)
                state.expected_chunks = num_workers

                # Partition [0, total_frames) evenly across num_workers parallel Chrome instances
                base_n = total_frames // num_workers
                rem = total_frames % num_workers
                cursor = 0
                for w_idx in range(num_workers):
                    seg_len = base_n + (1 if w_idx < rem else 0)
                    seg_start = cursor
                    seg_end = cursor + seg_len
                    cursor = seg_end
                    url = f'http://127.0.0.1:{port}/recorder.html?mode=worker&worker={w_idx}&start={seg_start}&end={seg_end}'
                    procs.append(spawn_chrome(chrome_bin, tmp_dir / f'prof_w{w_idx}', url))

                remaining = max(30, timeout_sec - (time.time() - t0))
                if not state.done_event.wait(timeout=remaining):
                    raise TimeoutError(
                        f'WebCodecs parallel render timed out after {timeout_sec}s '
                        f'(chunks={len(state.chunks)}/{num_workers}, frames={state.frames_written}/{total_frames})'
                    )
                if state.error:
                    raise RuntimeError(state.error)

                terminate_procs(procs)
                procs.clear()

                # Concatenate Annex-B H.264 chunks byte-for-byte
                combined_h264 = tmp_dir / 'combined.h264'
                with open(combined_h264, 'wb') as out_h264:
                    for w_idx in range(num_workers):
                        out_h264.write(state.chunks[w_idx].read_bytes())

                # Step 1: Wrap raw Annex-B H.264 into MP4 container with exact monotonic timestamps
                wrap_cmd = [
                    ffmpeg_bin, '-y', '-loglevel', 'error',
                    '-fflags', '+genpts', '-r', str(fps), '-f', 'h264', '-i', str(combined_h264),
                    '-c:v', 'copy',
                    temp_video,
                ]
                wrap_res = subprocess.run(wrap_cmd, capture_output=True, text=True)
                if wrap_res.returncode != 0:
                    raise RuntimeError(f'ffmpeg H.264 container wrap failed: {wrap_res.stderr}')

                if args.no_audio:
                    shutil.move(temp_video, str(out_path))
                else:
                    vid_dur = float(meta['totalVideoSec'])
                    synthesize_sfx_wav(meta.get('audioEvents', []), vid_dur, temp_wav)
                    mux_cmd = [
                        ffmpeg_bin, '-y', '-loglevel', 'error',
                        '-i', temp_video,
                        '-i', temp_wav,
                        '-map', '0:v:0', '-map', '1:a:0',
                        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
                        '-t', f'{vid_dur:.4f}',
                        '-movflags', '+faststart',
                        str(out_path),
                    ]
                    mux_res = subprocess.run(mux_cmd, capture_output=True, text=True)
                    if mux_res.returncode != 0:
                        raise RuntimeError(f'ffmpeg H.264 audio mux failed: {mux_res.stderr}')

        if encoder_mode == 'raw':
            raw_proc = spawn_chrome(chrome_bin, tmp_dir / 'prof_raw', f'http://127.0.0.1:{port}/recorder.html?mode=raw')
            procs.append(raw_proc)
            if not state.done_event.wait(timeout=timeout_sec):
                raise TimeoutError(f'Headless raw render timed out after {timeout_sec}s (frames={state.frames_written})')
            if state.error:
                raise RuntimeError(state.error)
            if not state.meta:
                raise RuntimeError('Recorder completed without sending metadata.')

            rc = state.finish_ffmpeg()
            if rc != 0:
                err_log = Path(state.ffmpeg_stderr_path).read_text(errors='ignore') if Path(state.ffmpeg_stderr_path).exists() else ''
                raise RuntimeError(f'ffmpeg exited with code {rc}: {err_log}')

            meta = state.meta
            if args.no_audio:
                shutil.move(temp_video, str(out_path))
            else:
                synthesize_sfx_wav(meta.get('audioEvents', []), float(meta['totalVideoSec']), temp_wav)
                mux_cmd = [
                    ffmpeg_bin, '-y', '-loglevel', 'error',
                    '-i', temp_video, '-i', temp_wav,
                    '-map', '0:v:0', '-map', '1:a:0',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
                    '-shortest', '-movflags', '+faststart',
                    str(out_path),
                ]
                mux_res = subprocess.run(mux_cmd, capture_output=True, text=True)
                if mux_res.returncode != 0:
                    raise RuntimeError(f'ffmpeg audio mux failed: {mux_res.stderr}')

        meta = state.meta
        srt_path = None
        if not args.no_srt and meta.get('srt'):
            srt_path = out_path.with_suffix('.srt')
            srt_path.write_text(meta['srt'], encoding='utf-8')

        elapsed = time.time() - t0
        return {
            'video': str(out_path),
            'srt': str(srt_path) if srt_path else None,
            'resolution': f"{meta['width']}x{meta['height']}",
            'fps': meta['fps'],
            'frames': state.frames_written,
            'duration_sec': meta['totalVideoSec'],
            'fight_duration_sec': meta['fightDurationSec'],
            'seed': meta['seed'],
            'drama_score': meta['dramaScore'],
            'winner': meta['winner'],
            'winner_hp': meta['winnerHp'],
            'captions_count': len(meta.get('captions', [])),
            'captions': meta.get('captions', []),
            'encoder': encoder_mode,
            'workers': state.expected_chunks or 1,
            'render_elapsed_sec': round(elapsed, 2),
        }
    finally:
        terminate_procs(procs)
        if state.ffmpeg_proc and state.ffmpeg_proc.poll() is None:
            state.ffmpeg_proc.kill()
        server.shutdown()
        server.server_close()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser(description='Render a headless BallsWar highlight video (zero PC interference).')
    parser.add_argument('--p1', required=True, help='Team 1 ball ID (or comma-separated 2v2 duo, e.g. verity or verity,blade)')
    parser.add_argument('--p2', required=True, help='Team 2 ball ID (or comma-separated 2v2 duo, e.g. spider or spider,hook)')
    parser.add_argument('--out', default='', help='Output MP4 path (default: videos/<p1>_vs_<p2>.mp4)')
    parser.add_argument('--aspect', choices=['9:16', '1:1', '16:9'], default='9:16', help='Video aspect ratio (default: 9:16 Shorts)')
    parser.add_argument('--fps', type=int, default=60, help='Frames per second (default: 60)')
    parser.add_argument('--seed', type=int, default=None, help='Explicit deterministic seed (skips auto-scouting)')
    parser.add_argument('--base-seed', type=int, default=20261208, help='Base seed for dramatic fight scouting')
    parser.add_argument('--scout', type=int, default=80, help='Number of seeds to scout for maximum drama (default: 80)')
    parser.add_argument('--prefer-winner', type=int, choices=[0, 1, 2], default=0, help='Optional winner bias (0=fair, 1=Blue, 2=Red)')
    parser.add_argument('--relics1', default='', help='Comma-separated Run Modifiers for Team 1')
    parser.add_argument('--relics2', default='', help='Comma-separated Run Modifiers for Team 2')
    parser.add_argument('--theme', default='classic', help='Arena theme (classic, neon_cyber, volcano, notebook, matrix, cosmic_omega)')
    parser.add_argument('--trail', default='default', help='Ball trail cosmetic (default, neon_cyan, solar_flare, void_lightning)')
    parser.add_argument('--sudden-death', type=int, default=30, help='Sudden Death start seconds (default: 30)')
    parser.add_argument('--captions-json', default='', help='Optional JSON file overriding captions [{startT,endT,text,subtext,accent}]')
    parser.add_argument('--no-audio', action='store_true', help='Output silent MP4 without synthesized SFX')
    parser.add_argument('--no-srt', action='store_true', help='Skip writing matching .srt subtitle file')
    parser.add_argument('--encoder', choices=['webcodecs', 'raw'], default='webcodecs', help='Encoder backend (default: webcodecs H.264)')
    parser.add_argument('--workers', type=int, default=4, help='Parallel headless workers for WebCodecs mode (default: 4)')
    parser.add_argument('--threads', type=int, default=4, help='ffmpeg encoder thread cap for raw mode (default: 4)')
    parser.add_argument('--timeout', type=int, default=240, help='Render timeout in seconds (default: 240)')
    args = parser.parse_args()

    res = render_video(args)
    print(f"VIDEO_OK path={res['video']}")
    if res['srt']:
        print(f"SRT_OK   path={res['srt']}")
    print(
        f"META     {res['resolution']}@{res['fps']}fps | video={res['duration_sec']}s (fight={res['fight_duration_sec']}s) "
        f"| seed={res['seed']} drama={res['drama_score']} | winner=Team{res['winner']} ({res['winner_hp']} HP left) "
        f"| captions={res['captions_count']} | mode={res['encoder']}x{res['workers']} | rendered_in={res['render_elapsed_sec']}s"
    )
    for c in res['captions']:
        sub = f" — {c['subtext']}" if c.get('subtext') else ''
        print(f"  [{c['startT']:5.2f}s -> {c['endT']:5.2f}s] {c['text']}{sub}")


if __name__ == '__main__':
    main()
