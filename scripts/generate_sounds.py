#!/usr/bin/env python3
"""
Generate procedural MP3 sound effects for Bridges Terminal:
- ui_expand.mp3 / ui_collapse.mp3 (Death Stranding sci-fi holographic sweep)
- order_accept_1bar.mp3 (1-bar game quest accepted motif)
- order_complete_2bar.mp3 (2-bar game mission clear fanfare)
- cheer_lv03.mp3 .. cheer_lv10.mp3 (8 progressive celebration layers for LV.3-LV.10)
"""

import math
import os
import random
import struct
import subprocess
import tempfile
import wave

SAMPLE_RATE = 44100
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "public", "sounds")


def clamp(v: float, lo: float = -1.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def soft_clip(v: float, drive: float = 1.0) -> float:
    return math.tanh(v * drive)


def make_stereo_buf(duration_sec: float) -> tuple[list[float], list[float]]:
    n = int(SAMPLE_RATE * duration_sec)
    return [0.0] * n, [0.0] * n


def pan_gains(pan: float) -> tuple[float, float]:
    """Equal-power stereo pan: pan in [-1.0 (L), 1.0 (R)]."""
    angle = (clamp(pan, -1.0, 1.0) + 1.0) * 0.25 * math.pi
    return math.cos(angle), math.sin(angle)


def add_stereo(
    left: list[float],
    right: list[float],
    start_sec: float,
    samples: list[float],
    gain: float = 1.0,
    pan: float = 0.0,
) -> None:
    lg, rg = pan_gains(pan)
    lg *= gain
    rg *= gain
    start_idx = int(start_sec * SAMPLE_RATE)
    buf_len = len(left)
    for i, s in enumerate(samples):
        idx = start_idx + i
        if 0 <= idx < buf_len:
            left[idx] += s * lg
            right[idx] += s * rg


def biquad_bandpass(samples: list[float], center_hz: float, q: float) -> list[float]:
    w0 = 2.0 * math.pi * center_hz / SAMPLE_RATE
    alpha = math.sin(w0) / (2.0 * q)
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha

    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0

    out = [0.0] * len(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(samples):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def biquad_lowpass(samples: list[float], cutoff_hz: float, q: float = 0.707) -> list[float]:
    w0 = 2.0 * math.pi * cutoff_hz / SAMPLE_RATE
    cos_w0 = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * q)
    b0 = (1.0 - cos_w0) * 0.5
    b1 = 1.0 - cos_w0
    b2 = (1.0 - cos_w0) * 0.5
    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha

    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0

    out = [0.0] * len(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(samples):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def add_simple_reverb(
    left: list[float], right: list[float], wet: float = 0.22, decay: float = 0.42
) -> None:
    """Lightweight stereo comb-tap reverb for spatial polish."""
    taps_l = [int(SAMPLE_RATE * t) for t in (0.029, 0.047, 0.073, 0.113)]
    taps_r = [int(SAMPLE_RATE * t) for t in (0.031, 0.053, 0.079, 0.121)]
    n = len(left)
    wl = [0.0] * n
    wr = [0.0] * n
    for idx in range(n):
        acc_l = 0.0
        for ti, d in enumerate(taps_l):
            if idx >= d:
                acc_l += left[idx - d] * (decay ** (ti + 1))
        acc_r = 0.0
        for ti, d in enumerate(taps_r):
            if idx >= d:
                acc_r += right[idx - d] * (decay ** (ti + 1))
        wl[idx] = acc_l
        wr[idx] = acc_r
    for idx in range(n):
        left[idx] = left[idx] * (1.0 - wet * 0.35) + (wl[idx] * 0.7 + wr[idx] * 0.3) * wet
        right[idx] = right[idx] * (1.0 - wet * 0.35) + (wr[idx] * 0.7 + wl[idx] * 0.3) * wet


def synth_note(
    freq: float,
    duration_sec: float,
    kind: str = "bell",
    attack: float = 0.008,
    release: float = 0.12,
) -> list[float]:
    n = int(SAMPLE_RATE * duration_sec)
    out = [0.0] * n
    two_pi = 2.0 * math.pi
    for i in range(n):
        t = i / SAMPLE_RATE
        # Envelope
        if t < attack:
            env = t / max(attack, 1e-5)
        elif t > duration_sec - release:
            env = max(0.0, (duration_sec - t) / max(release, 1e-5))
        else:
            env = 1.0

        if kind == "bell":
            decay = math.exp(-t * 4.2)
            s = (
                0.62 * math.sin(two_pi * freq * t)
                + 0.25 * math.sin(two_pi * freq * 2.0 * t) * math.exp(-t * 6.0)
                + 0.12 * math.sin(two_pi * freq * 3.0 * t) * math.exp(-t * 9.0)
                + 0.06 * math.sin(two_pi * freq * 4.02 * t) * math.exp(-t * 14.0)
            ) * (0.35 + 0.65 * decay)
        elif kind == "brass":
            # Warm heroic game synth lead
            bright = 0.55 + 0.45 * math.exp(-t * 3.5)
            s = (
                0.55 * math.sin(two_pi * freq * t)
                + 0.28 * math.sin(two_pi * freq * 2.0 * t) * bright
                + 0.16 * math.sin(two_pi * freq * 3.0 * t) * bright
                + 0.09 * math.sin(two_pi * freq * 4.0 * t) * bright
                + 0.05 * math.sin(two_pi * freq * 5.0 * t) * bright
            )
            # Subtle vibrato after attack
            vib = 1.0 + 0.003 * math.sin(two_pi * 5.5 * t) * min(1.0, t / 0.18)
            s = 0.7 * s + 0.3 * math.sin(two_pi * freq * vib * t)
        elif kind == "pad":
            # Soft warm detuned chord pad
            s = (
                0.45 * math.sin(two_pi * freq * t)
                + 0.30 * math.sin(two_pi * freq * 1.003 * t)
                + 0.25 * math.sin(two_pi * freq * 0.997 * t)
                + 0.12 * math.sin(two_pi * freq * 2.0 * t)
            )
        elif kind == "bass":
            decay = math.exp(-t * 2.6)
            s = (
                0.75 * math.sin(two_pi * freq * t)
                + 0.25 * math.sin(two_pi * freq * 2.0 * t) * decay
            )
        else:
            s = math.sin(two_pi * freq * t)

        out[i] = s * env
    return out


def synth_kick(duration_sec: float = 0.18) -> list[float]:
    n = int(SAMPLE_RATE * duration_sec)
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        f = 48.0 + 115.0 * math.exp(-t * 32.0)
        phase += 2.0 * math.pi * f / SAMPLE_RATE
        env = math.exp(-t * 16.0)
        out[i] = math.sin(phase) * env
    return out


def synth_shaker(rng: random.Random, duration_sec: float = 0.055) -> list[float]:
    n = int(SAMPLE_RATE * duration_sec)
    raw = [rng.uniform(-1.0, 1.0) * math.exp(-(i / SAMPLE_RATE) * 55.0) for i in range(n)]
    return biquad_bandpass(raw, 7200.0, 1.4)


def synth_single_clap(rng: random.Random, pitch_scale: float = 1.0) -> list[float]:
    """Realistic multi-microburst hand clap via filtered noise bursts."""
    dur = 0.115
    n = int(SAMPLE_RATE * dur)
    raw = [0.0] * n
    # A real hand clap has 2-3 micro-slaps within 18ms plus a short tail
    micro_offsets = [0.0, rng.uniform(0.007, 0.013), rng.uniform(0.016, 0.023)]
    for m_idx, mo in enumerate(micro_offsets):
        m_start = int(mo * SAMPLE_RATE)
        m_amp = 0.65 if m_idx < 2 else 1.0
        m_decay = 165.0 if m_idx < 2 else 42.0
        for i in range(m_start, n):
            dt = (i - m_start) / SAMPLE_RATE
            raw[i] += rng.uniform(-1.0, 1.0) * m_amp * math.exp(-dt * m_decay)

    center = rng.uniform(1050.0, 1650.0) * pitch_scale
    bp1 = biquad_bandpass(raw, center, 1.6)
    bp2 = biquad_bandpass(raw, center * 1.95, 2.2)
    return [bp1[i] * 1.45 + bp2[i] * 0.65 for i in range(n)]


def synth_bubble_pop(rng: random.Random, base_hz: float | None = None) -> list[float]:
    """Crisp playful 'bo/pop' bubble-burst sound: fast upward pitch chirp with sharp resonant decay."""
    dur = rng.uniform(0.065, 0.095)
    n = int(SAMPLE_RATE * dur)
    f0 = base_hz if base_hz is not None else rng.uniform(210.0, 420.0)
    f1 = f0 * rng.uniform(2.5, 3.4)
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Exponential upward chirp creates the classic water/bubble "pop!"
        freq = f0 * ((f1 / f0) ** (u ** 0.72))
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        attack = min(1.0, t / 0.0035)
        decay = math.exp(-t * 38.0)
        # Tiny click transient at burst peak
        pop_body = math.sin(phase) + 0.18 * math.sin(2.0 * phase)
        out[i] = pop_body * attack * decay
    return out


def synth_crowd_gasp_and_chatter(
    rng: random.Random,
    duration_sec: float,
    intensity: float,  # 1.0 for LV.9, 1.65 for LV.10
) -> tuple[list[float], list[float]]:
    """
    Formant-filtered vocal crowd swells ("Whoa~! / Ohh~!") + overlapping murmuring/chatter
    textures for LV.9 & LV.10 celebration scenes.
    """
    left, right = make_stereo_buf(duration_sec)

    # 1. Surprised crowd exclamation swells ("Whoa~ / Ohh~ / Wow!")
    num_swells = int(round(4 * intensity))
    vowels = [
        (460.0, 860.0, 2650.0),   # /o/ ("Ohh!")
        (680.0, 1180.0, 2550.0),  # /a/ ("Ahh / Wow!")
        (380.0, 760.0, 2400.0),   # /u/ ("Ooh~")
        (540.0, 1750.0, 2600.0),  # /e/ ("Hey / Yeah!")
    ]
    for s_idx in range(num_swells):
        start_t = 0.25 + (s_idx / max(1, num_swells)) * (duration_sec - 1.55) + rng.uniform(-0.1, 0.15)
        start_t = max(0.15, min(duration_sec - 1.1, start_t))
        swell_dur = rng.uniform(0.75, 1.25)
        n = int(SAMPLE_RATE * swell_dur)
        f0_start = rng.uniform(145.0, 245.0)
        f0_peak = f0_start * rng.uniform(1.16, 1.32)
        src = [0.0] * n
        phase = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            u = t / swell_dur
            # Rising exclamation contour then gentle settle
            pitch_curve = math.sin(u * math.pi)
            f0 = f0_start + (f0_peak - f0_start) * pitch_curve
            phase += 2.0 * math.pi * f0 / SAMPLE_RATE
            # Glottal-like rich harmonic pulse + breathy noise
            glottal = (
                0.50 * math.sin(phase)
                + 0.35 * math.sin(2.0 * phase)
                + 0.24 * math.sin(3.0 * phase)
                + 0.16 * math.sin(4.0 * phase)
                + 0.10 * math.sin(5.0 * phase)
                + 0.22 * rng.uniform(-1.0, 1.0)
            )
            env = math.sin(u * math.pi) ** 1.4
            src[i] = glottal * env

        f1, f2, f3 = rng.choice(vowels)
        v1 = biquad_bandpass(src, f1, 4.5)
        v2 = biquad_bandpass(src, f2, 5.5)
        v3 = biquad_bandpass(src, f3, 6.5)
        voiced = [v1[i] * 1.1 + v2[i] * 0.75 + v3[i] * 0.35 for i in range(n)]
        pan = rng.uniform(-0.78, 0.78)
        add_stereo(left, right, start_t, voiced, gain=0.20 * min(1.3, intensity), pan=pan)

    # 2. Excited crowd murmuring / buzzing chatter ("交頭接耳")
    num_murmurs = int(round(18 * intensity))
    for _ in range(num_murmurs):
        start_t = rng.uniform(0.35, max(0.5, duration_sec - 0.85))
        syllables = rng.randint(2, 4)
        syll_dur = rng.uniform(0.11, 0.17)
        tot_dur = syllables * syll_dur
        n = int(SAMPLE_RATE * tot_dur)
        f0 = rng.uniform(135.0, 265.0)
        src = [0.0] * n
        phase = 0.0
        for i in range(n):
            t = i / SAMPLE_RATE
            local_u = (t % syll_dur) / syll_dur
            syll_env = math.sin(local_u * math.pi) ** 1.3
            overall_env = math.sin((t / tot_dur) * math.pi) ** 0.7
            pitch = f0 * (1.0 + 0.08 * math.sin(2.0 * math.pi * 3.0 * t))
            phase += 2.0 * math.pi * pitch / SAMPLE_RATE
            buzz = (
                0.45 * math.sin(phase)
                + 0.30 * math.sin(2.0 * phase)
                + 0.20 * math.sin(3.0 * phase)
                + 0.25 * rng.uniform(-1.0, 1.0)
            )
            src[i] = buzz * syll_env * overall_env

        f1, f2, _ = rng.choice(vowels)
        m1 = biquad_bandpass(src, f1 * rng.uniform(0.92, 1.08), 3.8)
        m2 = biquad_bandpass(src, f2 * rng.uniform(0.92, 1.08), 4.8)
        murmur = [m1[i] * 0.9 + m2[i] * 0.55 for i in range(n)]
        pan = rng.uniform(-0.88, 0.88)
        add_stereo(left, right, start_t, murmur, gain=0.11 * min(1.35, intensity), pan=pan)

    return left, right


def save_mp3(
    filename: str,
    left: list[float],
    right: list[float],
    target_peak: float = 0.88,
    fade_out_sec: float = 0.04,
) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    n = len(left)
    fade_n = min(n, int(fade_out_sec * SAMPLE_RATE))
    if fade_n > 0:
        for i in range(fade_n):
            mult = 1.0 - (i / fade_n)
            left[n - fade_n + i] *= mult
            right[n - fade_n + i] *= mult

    peak = max(
        max((abs(x) for x in left), default=1e-6),
        max((abs(x) for x in right), default=1e-6),
        1e-6,
    )
    scale = target_peak / peak if peak > target_peak else (target_peak / peak)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = tmp.name

    try:
        with wave.open(wav_path, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SAMPLE_RATE)
            frames = bytearray(n * 4)
            for i in range(n):
                l_val = int(clamp(soft_clip(left[i] * scale, 1.05)) * 32767)
                r_val = int(clamp(soft_clip(right[i] * scale, 1.05)) * 32767)
                struct.pack_into("<hh", frames, i * 4, l_val, r_val)
            wf.writeframes(frames)

        mp3_path = os.path.join(OUT_DIR, filename)
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                wav_path,
                "-codec:a",
                "libmp3lame",
                "-b:a",
                "128k",
                mp3_path,
            ],
            check=True,
        )
        size_kb = os.path.getsize(mp3_path) / 1024.0
        print(f"Generated {filename:26s} ({n / SAMPLE_RATE:.2f}s, {size_kb:.1f} KB)")
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)


def build_ui_expand() -> None:
    """Death Stranding holographic sci-fi ascending expand sound (~0.28s)."""
    dur = 0.28
    left, right = make_stereo_buf(dur)
    n = int(SAMPLE_RATE * dur)
    sweep = [0.0] * n
    phase1 = 0.0
    phase2 = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        # Crisp holographic pitch lift
        f1 = 360.0 * ((980.0 / 360.0) ** (u ** 0.65))
        f2 = f1 * 1.5  # fifth harmonic shimmer
        phase1 += 2.0 * math.pi * f1 / SAMPLE_RATE
        phase2 += 2.0 * math.pi * f2 / SAMPLE_RATE
        env = min(1.0, t / 0.012) * math.exp(-t * 11.5)
        sweep[i] = (0.68 * math.sin(phase1) + 0.32 * math.sin(phase2)) * env

    add_stereo(left, right, 0.0, sweep, gain=0.72, pan=-0.12)
    # Crystalline Bridges terminal confirmation ping at top of lift
    ping1 = synth_note(1046.5, 0.14, kind="bell", attack=0.004, release=0.09)
    ping2 = synth_note(1567.98, 0.17, kind="bell", attack=0.004, release=0.11)
    add_stereo(left, right, 0.045, ping1, gain=0.38, pan=0.18)
    add_stereo(left, right, 0.085, ping2, gain=0.42, pan=0.25)
    add_simple_reverb(left, right, wet=0.18, decay=0.32)
    save_mp3("ui_expand.mp3", left, right, target_peak=0.72, fade_out_sec=0.03)


def build_ui_collapse() -> None:
    """Death Stranding holographic sci-fi descending collapse sound (~0.25s)."""
    dur = 0.25
    left, right = make_stereo_buf(dur)
    n = int(SAMPLE_RATE * dur)
    sweep = [0.0] * n
    phase1 = 0.0
    phase2 = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        f1 = 840.0 * ((260.0 / 840.0) ** (u ** 0.7))
        f2 = f1 * 1.498
        phase1 += 2.0 * math.pi * f1 / SAMPLE_RATE
        phase2 += 2.0 * math.pi * f2 / SAMPLE_RATE
        env = min(1.0, t / 0.008) * math.exp(-t * 13.5)
        sweep[i] = (0.72 * math.sin(phase1) + 0.28 * math.sin(phase2)) * env

    add_stereo(left, right, 0.0, sweep, gain=0.74, pan=0.12)
    # Soft damped lower chime
    drop = synth_note(523.25, 0.11, kind="bell", attack=0.004, release=0.08)
    settle = synth_note(329.63, 0.14, kind="bell", attack=0.005, release=0.10)
    add_stereo(left, right, 0.02, drop, gain=0.34, pan=-0.16)
    add_stereo(left, right, 0.075, settle, gain=0.40, pan=-0.22)
    add_simple_reverb(left, right, wet=0.16, decay=0.28)
    save_mp3("ui_collapse.mp3", left, right, target_peak=0.68, fade_out_sec=0.03)


def build_order_accept_1bar() -> None:
    """
    1-bar (4 beats @ 120 BPM = 2.0s + 0.35s tail) RPG / Sci-Fi game quest-accepted motif in D Major.
    Beat 1: D5 (16th pickup A4->D5), Beat 2: F#5, Beat 3: A5-G5, Beat 4: D6 heroic resolve!
    """
    beat = 0.48  # ~125 BPM -> crisp energetic 1-bar (~1.92s + tail)
    dur = beat * 4.0 + 0.55
    left, right = make_stereo_buf(dur)
    rng = random.Random(101)

    # Warm pad chords: Dmaj -> A/C# -> Dmaj9
    for freq in (293.66, 440.0, 587.33):
        add_stereo(left, right, 0.0, synth_note(freq, beat * 2.0, "pad", 0.03, 0.2), gain=0.14, pan=-0.2)
    for freq in (329.63, 440.0, 554.37):
        add_stereo(left, right, beat * 2.0, synth_note(freq, beat * 1.0, "pad", 0.02, 0.15), gain=0.13, pan=0.2)
    for freq in (293.66, 369.99, 440.0, 659.25):
        add_stereo(left, right, beat * 3.0, synth_note(freq, beat * 1.8, "pad", 0.02, 0.45), gain=0.15, pan=0.0)

    # Bass pulse
    add_stereo(left, right, 0.0, synth_note(146.83, beat * 1.6, "bass", 0.008, 0.18), gain=0.34, pan=0.0)
    add_stereo(left, right, beat * 2.0, synth_note(110.0, beat * 0.9, "bass", 0.008, 0.12), gain=0.30, pan=0.0)
    add_stereo(left, right, beat * 3.0, synth_note(146.83, beat * 1.6, "bass", 0.008, 0.35), gain=0.36, pan=0.0)

    # Heroic game quest melody (1 bar)
    melody = [
        (0.0, 440.00, beat * 0.45, "brass", 0.34, -0.15),       # A4
        (beat * 0.5, 587.33, beat * 0.55, "brass", 0.38, -0.05), # D5
        (beat * 1.0, 739.99, beat * 0.95, "brass", 0.40, 0.08),  # F#5
        (beat * 2.0, 880.00, beat * 0.5, "brass", 0.42, 0.14),   # A5
        (beat * 2.5, 987.77, beat * 0.48, "brass", 0.42, 0.18),  # B5
        (beat * 3.0, 1174.66, beat * 1.75, "bell", 0.48, 0.0),   # D6 sparkle hold
        (beat * 3.0, 587.33, beat * 1.5, "brass", 0.34, -0.1),   # D5 support
    ]
    for st, freq, ln, kind, g, p in melody:
        add_stereo(left, right, st, synth_note(freq, ln, kind, 0.008, min(0.35, ln * 0.45)), gain=g, pan=p)

    # Subtle rhythmic drive (kick on 1 & 3, crisp shaker accents)
    add_stereo(left, right, 0.0, synth_kick(0.16), gain=0.32, pan=0.0)
    add_stereo(left, right, beat * 2.0, synth_kick(0.14), gain=0.26, pan=0.0)
    add_stereo(left, right, beat * 3.0, synth_kick(0.18), gain=0.34, pan=0.0)
    for b_idx in (0.5, 1.5, 2.5, 3.0):
        add_stereo(left, right, beat * b_idx, synth_shaker(rng, 0.05), gain=0.14, pan=0.25)

    add_simple_reverb(left, right, wet=0.24, decay=0.40)
    save_mp3("order_accept_1bar.mp3", left, right, target_peak=0.84, fade_out_sec=0.08)


def build_order_complete_2bar() -> None:
    """
    2-bar (8 beats @ ~126 BPM = 3.8s + tail) triumphant game mission-clear fanfare in C Major!
    Bar 1: C5 - E5 - G5 - E5 - F5 - G5 (uplifting buildup)
    Bar 2: A5 - G5 - B5 - C6! (glorious resolution + crystalline chime arpeggio)
    """
    beat = 0.47
    dur = beat * 8.0 + 0.65
    left, right = make_stereo_buf(dur)
    rng = random.Random(202)

    # Chord progression: C (2b) -> G/B (2b) -> Fmaj7 (2b) -> G7 -> Cmaj9 (2b+)
    chords = [
        (0.0, beat * 2.0, (261.63, 329.63, 392.00), 130.81),         # C
        (beat * 2.0, beat * 2.0, (246.94, 293.66, 392.00), 123.47),  # G/B
        (beat * 4.0, beat * 1.5, (261.63, 349.23, 440.00), 87.31),   # F
        (beat * 5.5, beat * 0.5, (293.66, 392.00, 493.88), 98.00),   # G
        (beat * 6.0, beat * 2.8, (261.63, 329.63, 392.00, 493.88, 587.33), 130.81),  # Cmaj9
    ]
    for st, ln, notes, bass_f in chords:
        for ni, nf in enumerate(notes):
            pan = -0.35 + (ni / max(1, len(notes) - 1)) * 0.70
            add_stereo(left, right, st, synth_note(nf, ln, "pad", 0.025, min(0.5, ln * 0.35)), gain=0.12, pan=pan)
        add_stereo(left, right, st, synth_note(bass_f, ln, "bass", 0.008, min(0.4, ln * 0.3)), gain=0.30, pan=0.0)

    # Triumphant 2-bar lead melody
    melody = [
        # Bar 1
        (0.0, 523.25, beat * 0.48, "brass", 0.36, -0.15),         # C5
        (beat * 0.5, 659.25, beat * 0.48, "brass", 0.38, -0.05),  # E5
        (beat * 1.0, 783.99, beat * 0.92, "brass", 0.42, 0.08),   # G5
        (beat * 2.0, 659.25, beat * 0.48, "brass", 0.36, 0.12),   # E5
        (beat * 2.5, 698.46, beat * 0.48, "brass", 0.38, 0.05),   # F5
        (beat * 3.0, 783.99, beat * 0.92, "brass", 0.42, -0.08),  # G5
        # Bar 2
        (beat * 4.0, 880.00, beat * 0.72, "brass", 0.44, -0.12),  # A5
        (beat * 4.75, 783.99, beat * 0.72, "brass", 0.42, 0.05),  # G5
        (beat * 5.5, 987.77, beat * 0.48, "brass", 0.45, 0.15),   # B5
        (beat * 6.0, 1046.50, beat * 2.6, "brass", 0.46, 0.0),    # C6!
        (beat * 6.0, 1046.50, beat * 2.8, "bell", 0.44, 0.18),    # C6 bell
    ]
    for st, freq, ln, kind, g, p in melody:
        add_stereo(left, right, st, synth_note(freq, ln, kind, 0.008, min(0.55, ln * 0.4)), gain=g, pan=p)

    # Final sparkling crystalline arpeggio shimmer on beat 6.5..7.5
    sparkle = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98]
    for si, sf in enumerate(sparkle):
        add_stereo(
            left,
            right,
            beat * 6.25 + si * 0.075,
            synth_note(sf, 0.55, "bell", 0.004, 0.35),
            gain=0.22,
            pan=-0.45 + si * 0.18,
        )

    # Rhythm accents
    for b_idx in (0.0, 2.0, 4.0, 5.5, 6.0):
        add_stereo(left, right, beat * b_idx, synth_kick(0.16), gain=0.28, pan=0.0)
    for b_idx in (0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.0, 6.5):
        add_stereo(left, right, beat * b_idx, synth_shaker(rng, 0.05), gain=0.12, pan=0.25)

    add_simple_reverb(left, right, wet=0.26, decay=0.44)
    save_mp3("order_complete_2bar.mp3", left, right, target_peak=0.84, fade_out_sec=0.12)


def build_cheer_level(level: int) -> None:
    """
    Build LV.3 .. LV.10 progressive celebration audio layers with strong dynamic contrast:
    - LV.3: very sparse applause (2 people, ~6 gentle claps)
    - LV.4: light applause (5 people, ~20 claps)
    - LV.5: fuller warm applause (11 people, ~48 claps)
    - LV.6: applause (14 people) + light bubble pops (6 pops)
    - LV.7: stronger applause (20 people) + medium bubble pops (11 pops)
    - LV.8: energetic applause (28 people) + lively bubble pops (18 pops)
    - LV.9: enthusiastic applause + lively bubble pops + crowd gasps ("Whoa~") & excited chatter
    - LV.10: grand ovation + abundant sparkling bubble pops + multi-layer gasps, cheers & lively chatter
    """
    configs = {
        3:  {"dur": 2.2, "clappers": 2,  "claps": 6,   "pops": 0,  "crowd": 0.0,  "peak": 0.42, "reverb": 0.12},
        4:  {"dur": 2.5, "clappers": 5,  "claps": 20,  "pops": 0,  "crowd": 0.0,  "peak": 0.54, "reverb": 0.16},
        5:  {"dur": 2.9, "clappers": 11, "claps": 48,  "pops": 0,  "crowd": 0.0,  "peak": 0.66, "reverb": 0.22},
        6:  {"dur": 3.2, "clappers": 14, "claps": 64,  "pops": 6,  "crowd": 0.0,  "peak": 0.72, "reverb": 0.24},
        7:  {"dur": 3.5, "clappers": 20, "claps": 96,  "pops": 11, "crowd": 0.0,  "peak": 0.78, "reverb": 0.26},
        8:  {"dur": 3.8, "clappers": 28, "claps": 135, "pops": 18, "crowd": 0.0,  "peak": 0.84, "reverb": 0.28},
        9:  {"dur": 4.4, "clappers": 34, "claps": 170, "pops": 20, "crowd": 1.0,  "peak": 0.88, "reverb": 0.30},
        10: {"dur": 5.0, "clappers": 44, "claps": 230, "pops": 28, "crowd": 1.65, "peak": 0.93, "reverb": 0.34},
    }
    cfg = configs[level]
    rng = random.Random(3000 + level * 97)
    dur = cfg["dur"]
    left, right = make_stereo_buf(dur)

    # 1. Staggered individual clappers (organic cadence rather than harsh white noise)
    claps_per_person = max(2, int(round(cfg["claps"] / cfg["clappers"])))
    for c_idx in range(cfg["clappers"]):
        pan = rng.uniform(-0.82, 0.82)
        pitch_scale = rng.uniform(0.84, 1.18)
        tempo = rng.uniform(0.22, 0.34) if level <= 4 else rng.uniform(0.17, 0.28)
        start_offset = rng.uniform(0.08, 0.55 if level <= 4 else 0.75)
        person_gain = (0.55 if level == 3 else 0.42 if level == 4 else 0.30) * rng.uniform(0.75, 1.2)
        if level >= 7:
            person_gain *= 0.78

        t = start_offset
        for k in range(claps_per_person):
            if t > dur - 0.35:
                break
            # Fade out gracefully near the end
            tail_env = 1.0 if t < dur * 0.72 else max(0.2, 1.0 - (t - dur * 0.72) / (dur * 0.28))
            clap = synth_single_clap(rng, pitch_scale=pitch_scale * rng.uniform(0.95, 1.05))
            add_stereo(left, right, t, clap, gain=person_gain * tail_env, pan=pan)
            t += tempo * rng.uniform(0.82, 1.24)

    # 2. Bubble pops ("波波波" for LV.6 .. LV.10)
    if cfg["pops"] > 0:
        pop_count = cfg["pops"]
        # Use pleasing pentatonic-inspired starting pitches so rapid pops sound delightful
        pop_bases = [220.0, 246.94, 293.66, 329.63, 392.0, 440.0]
        for p_idx in range(pop_count):
            t_pop = 0.22 + (p_idx / max(1, pop_count)) * (dur - 0.75) + rng.uniform(-0.08, 0.08)
            t_pop = max(0.15, min(dur - 0.25, t_pop))
            base_hz = rng.choice(pop_bases) * rng.uniform(0.95, 1.08)
            pop_sig = synth_bubble_pop(rng, base_hz=base_hz)
            pop_gain = 0.52 if level == 6 else (0.58 if level == 7 else 0.64)
            add_stereo(left, right, t_pop, pop_sig, gain=pop_gain, pan=rng.uniform(-0.78, 0.78))

    # 3. Crowd gasps & excited murmuring ("驚呼聲 + 交頭接耳" for LV.9 & LV.10)
    if cfg["crowd"] > 0.0:
        c_left, c_right = synth_crowd_gasp_and_chatter(rng, dur, cfg["crowd"])
        for i in range(len(left)):
            left[i] += c_left[i] * 1.15
            right[i] += c_right[i] * 1.15

    # Gentle high-cut polish on crowd layers so it never sounds shrill
    if level >= 5:
        left = biquad_lowpass(left, 6800.0, 0.707)
        right = biquad_lowpass(right, 6800.0, 0.707)

    add_simple_reverb(left, right, wet=cfg["reverb"], decay=0.40)
    save_mp3(
        f"cheer_lv{level:02d}.mp3",
        left,
        right,
        target_peak=cfg["peak"],
        fade_out_sec=0.22,
    )


def main() -> None:
    build_ui_expand()
    build_ui_collapse()
    build_order_accept_1bar()
    build_order_complete_2bar()
    for lv in range(3, 11):
        build_cheer_level(lv)


if __name__ == "__main__":
    main()
