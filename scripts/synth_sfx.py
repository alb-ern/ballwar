#!/usr/bin/env python3
"""
Offline WebAudio-style SFX synthesizer for Ball VS Ball videos.
Mirrors src/audio/soundEngine.js completely offline into a 44.1 kHz 16-bit stereo WAV
so the user's speakers stay completely silent during rendering.
"""
import array
import math
import wave

SAMPLE_RATE = 44100


def _osc_sample(wave_type: str, phase: float) -> float:
    # phase is in [0, 1)
    if wave_type == 'sine':
        return math.sin(2.0 * math.pi * phase)
    if wave_type == 'triangle':
        return 4.0 * abs(phase - 0.5) - 1.0
    if wave_type == 'square':
        return 1.0 if phase < 0.5 else -1.0
    if wave_type == 'sawtooth':
        return 2.0 * phase - 1.0
    return math.sin(2.0 * math.pi * phase)


def _add_tone(buf, total_samples: int, start_sec: float, freq: float, end_freq: float,
              duration: float, wave_type: str = 'sine', gain: float = 0.25):
    if duration <= 0.002 or gain <= 0:
        return
    start_idx = int(round(start_sec * SAMPLE_RATE))
    n_samples = int(round(duration * SAMPLE_RATE))
    if start_idx >= total_samples or start_idx + n_samples <= 0:
        return

    f0 = max(25.0, float(freq))
    f1 = max(25.0, float(end_freq))
    use_exp = abs(f1 - f0) > 1e-3
    ratio = (f1 / f0) if use_exp else 1.0
    log_ratio = math.log(ratio) if use_exp else 0.0

    # Exponential decay envelope down to 0.008 of initial gain with brief 3ms attack
    attack_n = max(1, int(0.003 * SAMPLE_RATE))
    decay_k = math.log(0.008) / max(1, n_samples)

    phase = 0.0
    i0 = max(0, -start_idx)
    i1 = min(n_samples, total_samples - start_idx)
    inv_sr = 1.0 / SAMPLE_RATE

    for i in range(i0, i1):
        frac = i / n_samples
        inst_freq = f0 * math.exp(log_ratio * frac) if use_exp else f0
        phase = (phase + inst_freq * inv_sr) % 1.0
        env = math.exp(decay_k * i)
        if i < attack_n:
            env *= i / attack_n
        sample = _osc_sample(wave_type, phase) * gain * env
        buf[start_idx + i] += sample


def synthesize_sfx_wav(audio_events: list, duration_sec: float, out_wav_path: str) -> None:
    """Render timestamped simulation SFX events into a stereo 16-bit WAV file."""
    total_samples = max(1, int(math.ceil((duration_sec + 0.15) * SAMPLE_RATE)))
    mono = array.array('f', [0.0]) * total_samples

    last_wall_t = -1.0
    last_dmg_t = -1.0

    for ev in audio_events or []:
        t = float(ev.get('videoT', ev.get('simT', 0.0)))
        if t < 0 or t > duration_sec + 0.05:
            continue
        etype = ev.get('type', '')

        if etype == 'launch':
            _add_tone(mono, total_samples, t, 260, 520, 0.16, 'triangle', 0.34)
        elif etype == 'wall':
            if t - last_wall_t >= 0.055:
                last_wall_t = t
                _add_tone(mono, total_samples, t, 190, 120, 0.065, 'sine', 0.17)
        elif etype == 'clash':
            _add_tone(mono, total_samples, t, 155, 68, 0.115, 'square', 0.24)
        elif etype == 'damage':
            amt = float(ev.get('amount', 0))
            if amt >= 20:
                last_dmg_t = t
                _add_tone(mono, total_samples, t, 260, 65, 0.20, 'sawtooth', 0.36)
                _add_tone(mono, total_samples, t, 110, 42, 0.22, 'triangle', 0.32)
            elif amt >= 10:
                last_dmg_t = t
                _add_tone(mono, total_samples, t, 220, 90, 0.13, 'sawtooth', 0.26)
            elif t - last_dmg_t >= 0.065:
                last_dmg_t = t
                _add_tone(mono, total_samples, t, 280, 140, 0.065, 'triangle', 0.15)
        elif etype == 'heal':
            _add_tone(mono, total_samples, t, 520, 740, 0.095, 'sine', 0.18)
        elif etype == 'levelUp':
            _add_tone(mono, total_samples, t, 523, 784, 0.15, 'triangle', 0.34)
            _add_tone(mono, total_samples, t + 0.09, 784, 1046, 0.22, 'triangle', 0.36)
        elif etype == 'suddenDeath':
            _add_tone(mono, total_samples, t, 220, 175, 0.38, 'sawtooth', 0.30)
            _add_tone(mono, total_samples, t + 0.18, 175, 130, 0.32, 'sawtooth', 0.26)
        elif etype == 'ability':
            kind = ev.get('kind', '')
            if kind in ('train', 'beamFire', 'explode'):
                _add_tone(mono, total_samples, t, 440, 130, 0.22, 'sawtooth', 0.26)
            elif kind == 'shatter':
                _add_tone(mono, total_samples, t, 880, 320, 0.11, 'triangle', 0.22)
            elif kind in ('shot', 'knife'):
                _add_tone(mono, total_samples, t, 620, 240, 0.05, 'square', 0.11)
            elif kind in ('shackleSnap', 'harpoon'):
                _add_tone(mono, total_samples, t, 310, 115, 0.14, 'square', 0.25)
        elif etype == 'roundEnd':
            _add_tone(mono, total_samples, t, 392, 523, 0.24, 'triangle', 0.32)
        elif etype == 'matchEnd':
            # Impact punch + victory arpeggio
            _add_tone(mono, total_samples, t, 140, 42, 0.28, 'triangle', 0.42)
            _add_tone(mono, total_samples, t + 0.04, 523, 659, 0.16, 'triangle', 0.34)
            _add_tone(mono, total_samples, t + 0.17, 659, 784, 0.16, 'triangle', 0.34)
            _add_tone(mono, total_samples, t + 0.30, 784, 1046, 0.32, 'triangle', 0.38)

    # Convert to stereo 16-bit PCM with smooth tanh soft limiter
    pcm = array.array('h')
    pcm_append = pcm.append
    for s in mono:
        v = math.tanh(s * 1.15)
        iv = max(-32767, min(32767, int(v * 31000.0)))
        pcm_append(iv)
        pcm_append(iv)

    with wave.open(out_wav_path, 'wb') as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())


if __name__ == '__main__':
    import json
    import sys
    if len(sys.argv) < 4:
        print('Usage: synth_sfx.py <events.json> <duration_sec> <out.wav>')
        sys.exit(1)
    with open(sys.argv[1], 'r', encoding='utf-8') as f:
        evts = json.load(f)
    synthesize_sfx_wav(evts, float(sys.argv[2]), sys.argv[3])
    print(f'Wrote {sys.argv[3]}')
