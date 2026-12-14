#!/usr/bin/env python3
"""
Mix user-approved Mixkit / Freesound CC0 source SFX + original bubble pops
into public/sounds/*.mp3 while keeping ui_collapse.mp3 completely untouched.
"""

import math
import os
import random
import struct
import subprocess
import tempfile
import wave

SAMPLE_RATE = 44100
REPO_ROOT = os.path.dirname(os.path.dirname(__file__))
OUT_DIR = os.path.join(REPO_ROOT, "public", "sounds")
SRC_DIR = (
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "5538c7c3-cb28-4b56-9f84-6c721573ebd5/scratch/sfx_sources"
)


def clamp(v: float, lo: float = -1.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def pan_gains(pan: float) -> tuple[float, float]:
    angle = (clamp(pan, -1.0, 1.0) + 1.0) * 0.25 * math.pi
    return math.cos(angle), math.sin(angle)


def synth_bubble_pop(rng: random.Random, base_hz: float | None = None) -> list[float]:
    """Original user-approved bubble-pop synthesis."""
    dur = rng.uniform(0.065, 0.095)
    n = int(SAMPLE_RATE * dur)
    f0 = base_hz if base_hz is not None else rng.uniform(210.0, 420.0)
    f1 = f0 * rng.uniform(2.5, 3.4)
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = t / dur
        freq = f0 * ((f1 / f0) ** (u ** 0.72))
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        attack = min(1.0, t / 0.0035)
        decay = math.exp(-t * 38.0)
        pop_body = math.sin(phase) + 0.18 * math.sin(2.0 * phase)
        out[i] = pop_body * attack * decay
    return out


def render_bubbles_wav(wav_path: str, duration_sec: float, pop_count: int, seed: int, pop_gain: float) -> None:
    rng = random.Random(seed)
    n = int(SAMPLE_RATE * duration_sec)
    left = [0.0] * n
    right = [0.0] * n
    pop_bases = [220.0, 246.94, 293.66, 329.63, 392.0, 440.0]
    for p_idx in range(pop_count):
        t_pop = 0.22 + (p_idx / max(1, pop_count)) * (duration_sec - 0.75) + rng.uniform(-0.08, 0.08)
        t_pop = max(0.14, min(duration_sec - 0.22, t_pop))
        base_hz = rng.choice(pop_bases) * rng.uniform(0.95, 1.08)
        sig = synth_bubble_pop(rng, base_hz=base_hz)
        lg, rg = pan_gains(rng.uniform(-0.78, 0.78))
        lg *= pop_gain
        rg *= pop_gain
        s_idx = int(t_pop * SAMPLE_RATE)
        for i, v in enumerate(sig):
            idx = s_idx + i
            if 0 <= idx < n:
                left[idx] += v * lg
                right[idx] += v * rg

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        frames = bytearray(n * 4)
        for i in range(n):
            lv = int(clamp(math.tanh(left[i])) * 32767)
            rv = int(clamp(math.tanh(right[i])) * 32767)
            struct.pack_into("<hh", frames, i * 4, lv, rv)
        wf.writeframes(frames)


def run_ffmpeg(cmd: list[str], out_name: str) -> None:
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *cmd], check=True)
    out_path = os.path.join(OUT_DIR, out_name)
    dur = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            out_path,
        ]
    ).decode().strip()
    kb = os.path.getsize(out_path) / 1024.0
    print(f"Mixed {out_name:24s} -> {float(dur):5.2f}s ({kb:5.1f} KB)")


def src(name: str) -> str:
    return os.path.join(SRC_DIR, name)


def out(name: str) -> str:
    return os.path.join(OUT_DIR, name)


def build_ui_expand() -> None:
    # Trim leading 0.105s silence from 1H_903 so click response has 0ms delay + subtle 1A cushion
    run_ffmpeg(
        [
            "-i", src("1H_903.mp3"),
            "-i", src("1A_2618.mp3"),
            "-filter_complex",
            (
                "[0:a]atrim=0.105:0.70,asetpts=PTS-STARTPTS,silenceremove=start_periods=1:start_threshold=-42dB,volume=1.08,afade=t=out:st=0.46:d=0.12[a0];"
                "[1:a]atrim=0.02:0.55,asetpts=PTS-STARTPTS,volume=0.22,afade=t=out:st=0.35:d=0.18[a1];"
                "[a0][a1]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "-map", "[out]",
            "-codec:a", "libmp3lame", "-b:a", "128k",
            out("ui_expand.mp3"),
        ],
        "ui_expand.mp3",
    )


def build_order_accept() -> None:
    # Trim leading 0.035s silence from 2D_254 + subtle 2C sci-fi positive tucked behind
    run_ffmpeg(
        [
            "-i", src("2D_254.mp3"),
            "-i", src("2C_266.mp3"),
            "-filter_complex",
            (
                "[0:a]atrim=0.035:1.65,asetpts=PTS-STARTPTS,volume=1.0,afade=t=out:st=1.32:d=0.30[a0];"
                "[1:a]atrim=0.02:1.10,asetpts=PTS-STARTPTS,adelay=100|100,volume=0.26,afade=t=out:st=0.78:d=0.30[a1];"
                "[a0][a1]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[out]"
            ),
            "-map", "[out]",
            "-codec:a", "libmp3lame", "-b:a", "128k",
            out("order_accept_1bar.mp3"),
        ],
        "order_accept_1bar.mp3",
    )


def build_order_complete() -> None:
    # 3K Heavenly swell (4.6s) balanced slightly softer so applause/chatter celebration sits clearly above
    run_ffmpeg(
        [
            "-i", src("3K_2674.mp3"),
            "-i", src("1B_890.mp3"),
            "-filter_complex",
            (
                "[0:a]atrim=0:4.60,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.08,afade=t=out:st=3.20:d=1.40,volume=0.74[a0];"
                "[1:a]atrim=0:1.60,asetpts=PTS-STARTPTS,highpass=f=450,lowpass=f=4200,volume=0.11,afade=t=out:st=1.00:d=0.60[a1];"
                "[a0][a1]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.90[out]"
            ),
            "-map", "[out]",
            "-codec:a", "libmp3lame", "-b:a", "128k",
            out("order_complete_2bar.mp3"),
        ],
        "order_complete_2bar.mp3",
    )


def build_cheers() -> None:
    # Boost applause & warm chatter relative to completion music, with smooth loop-friendly fades
    # LV.3: sparse 4A (One man clapping)
    run_ffmpeg(
        [
            "-i", src("4A_482.mp3"),
            "-filter_complex",
            "[0:a]atrim=0:2.30,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.08,afade=t=out:st=2.05:d=0.25,volume=0.82,alimiter=limit=0.94[out]",
            "-map", "[out]",
            "-codec:a", "libmp3lame", "-b:a", "128k",
            out("cheer_lv03.mp3"),
        ],
        "cheer_lv03.mp3",
    )

    # LV.4: 4C (Small group light applause)
    run_ffmpeg(
        [
            "-i", src("4C_517.mp3"),
            "-filter_complex",
            "[0:a]atrim=0:3.00,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.10,afade=t=out:st=2.70:d=0.30,volume=0.92,alimiter=limit=0.94[out]",
            "-map", "[out]",
            "-codec:a", "libmp3lame", "-b:a", "128k",
            out("cheer_lv04.mp3"),
        ],
        "cheer_lv04.mp3",
    )

    # LV.5: 4D (Small group moderate applause)
    run_ffmpeg(
        [
            "-i", src("4D_505.mp3"),
            "-filter_complex",
            "[0:a]atrim=0:3.40,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.10,afade=t=out:st=3.05:d=0.35,volume=1.08,alimiter=limit=0.95[out]",
            "-map", "[out]",
            "-codec:a", "libmp3lame", "-b:a", "128k",
            out("cheer_lv05.mp3"),
        ],
        "cheer_lv05.mp3",
    )

    # LV.6 - LV.8: fuller applause + original procedural bubble pops
    bubble_configs = [
        (6, "4D_505.mp3", 3.6, 1.05, 6, 0.58),
        (7, "4F_485.mp3", 4.0, 1.12, 12, 0.66),
        (8, "4F_485.mp3", 4.4, 1.24, 19, 0.74),
    ]
    for lv, applause_file, dur, app_vol, pops, pop_gain in bubble_configs:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
            bwav = tf.name
        try:
            render_bubbles_wav(bwav, dur, pops, seed=6000 + lv * 31, pop_gain=pop_gain)
            fade_st = dur - 0.35
            run_ffmpeg(
                [
                    "-i", src(applause_file),
                    "-i", bwav,
                    "-filter_complex",
                    (
                        f"[0:a]atrim=0:{dur},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.12,"
                        f"afade=t=out:st={fade_st}:d=0.35,volume={app_vol}[app];"
                        f"[1:a]volume=0.92[bub];"
                        "[app][bub]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[out]"
                    ),
                    "-map", "[out]",
                    "-codec:a", "libmp3lame", "-b:a", "128k",
                    out(f"cheer_lv{lv:02d}.mp3"),
                ],
                f"cheer_lv{lv:02d}.mp3",
            )
        finally:
            if os.path.exists(bwav):
                os.remove(bwav)

    # LV.9: stronger 4H applause + 20 bubbles + 5E/5G cheers (kept balanced) + clearer warm-EQ 6E chatter
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf9:
        bwav9 = tf9.name
    try:
        dur9 = 5.0
        render_bubbles_wav(bwav9, dur9, 20, seed=6909, pop_gain=0.68)
        run_ffmpeg(
            [
                "-i", src("4H_502.mp3"),
                "-i", bwav9,
                "-i", src("5E_264499.mp3"),
                "-i", src("5G_324892.mp3"),
                "-i", src("6E_455.mp3"),
                "-filter_complex",
                (
                    "[0:a]atrim=0:5.00,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.14,afade=t=out:st=4.60:d=0.40,volume=1.10[app];"
                    "[1:a]volume=0.82[bub];"
                    "[2:a]atrim=2.25:4.15,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.10,afade=t=out:st=1.45:d=0.45,adelay=320|320,volume=0.52[ooh];"
                    "[3:a]atrim=0.52:3.30,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.12,afade=t=out:st=2.10:d=0.68,adelay=820|820,volume=0.36[chr];"
                    "[4:a]atrim=2.00:6.70,asetpts=PTS-STARTPTS,highpass=f=340,lowpass=f=3400,afade=t=in:st=0:d=0.30,afade=t=out:st=4.20:d=0.50,adelay=250|250,volume=0.56[cht];"
                    "[app][bub][ooh][chr][cht]amix=inputs=5:duration=first:normalize=0,alimiter=limit=0.95[out]"
                ),
                "-map", "[out]",
                "-codec:a", "libmp3lame", "-b:a", "128k",
                out("cheer_lv09.mp3"),
            ],
            "cheer_lv09.mp3",
        )
    finally:
        if os.path.exists(bwav9):
            os.remove(bwav9)

    # LV.10: grand 4H applause + 28 bubbles + 5E/5G/5H cheers + clearer warm-EQ 6E/6F stereo chatter
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf10:
        bwav10 = tf10.name
    try:
        dur10 = 5.6
        render_bubbles_wav(bwav10, dur10, 28, seed=7010, pop_gain=0.76)
        run_ffmpeg(
            [
                "-i", src("4H_502.mp3"),
                "-i", bwav10,
                "-i", src("5E_264499.mp3"),
                "-i", src("5G_324892.mp3"),
                "-i", src("5H_2012.mp3"),
                "-i", src("6E_455.mp3"),
                "-i", src("6F_456.mp3"),
                "-filter_complex",
                (
                    "[0:a]atrim=0:5.60,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.14,afade=t=out:st=5.15:d=0.45,volume=1.28[app];"
                    "[1:a]volume=0.90[bub];"
                    "[2:a]asplit=2[ooh1_in][ooh2_in];"
                    "[ooh1_in]atrim=2.25:4.15,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.08,afade=t=out:st=1.45:d=0.45,adelay=240|240,volume=0.56[ooh1];"
                    "[ooh2_in]atrim=6.05:7.58,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.08,afade=t=out:st=1.15:d=0.38,adelay=2100|2100,volume=0.52[ooh2];"
                    "[3:a]atrim=0.52:4.30,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.12,afade=t=out:st=3.00:d=0.78,adelay=560|560,volume=0.44[chr];"
                    "[4:a]atrim=0:1.05,asetpts=PTS-STARTPTS,afade=t=out:st=0.85:d=0.20,adelay=1180|1180,volume=0.44[yes];"
                    "[5:a]atrim=2.00:7.30,asetpts=PTS-STARTPTS,highpass=f=340,lowpass=f=3400,afade=t=in:st=0:d=0.30,afade=t=out:st=4.75:d=0.55,adelay=220|220,volume=0.58[cht1];"
                    "[6:a]atrim=3.00:8.30,asetpts=PTS-STARTPTS,highpass=f=360,lowpass=f=3400,afade=t=in:st=0:d=0.35,afade=t=out:st=4.75:d=0.55,adelay=380|380,volume=0.48[cht2];"
                    "[app][bub][ooh1][ooh2][chr][yes][cht1][cht2]amix=inputs=8:duration=first:normalize=0,alimiter=limit=0.96[out]"
                ),
                "-map", "[out]",
                "-codec:a", "libmp3lame", "-b:a", "128k",
                out("cheer_lv10.mp3"),
            ],
            "cheer_lv10.mp3",
        )
    finally:
        if os.path.exists(bwav10):
            os.remove(bwav10)


def main() -> None:
    build_ui_expand()
    build_order_accept()
    build_order_complete()
    build_cheers()
    print("Kept ui_collapse.mp3 untouched as requested.")


if __name__ == "__main__":
    main()
