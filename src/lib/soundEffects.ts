const MUTE_STORAGE_KEY = 'bridges_terminal_muted';

let sharedAudioCtx: AudioContext | null = null;

export function isSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (isSoundMuted()) return null;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number,
): void {
  const startTime = ctx.currentTime + startOffsetSec;
  const endTime = startTime + durationSec;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(endTime + 0.02);
}

/**
 * Crisp ascending two-tone Bridges terminal chirp when accepting an order.
 */
export function playAcceptSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    scheduleTone(ctx, 523.25, 0, 0.09, 'triangle', 0.11);
    scheduleTone(ctx, 783.99, 0.085, 0.14, 'triangle', 0.12);
  } catch {
    // Fail silently if audio playback is blocked or unsupported
  }
}

/**
 * Warm ascending Bridges delivery completion chord arpeggio.
 */
export function playCompleteFanfare(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    scheduleTone(ctx, 523.25, 0, 0.11, 'sine', 0.11);
    scheduleTone(ctx, 659.25, 0.08, 0.11, 'sine', 0.11);
    scheduleTone(ctx, 783.99, 0.16, 0.12, 'sine', 0.12);
    scheduleTone(ctx, 1046.5, 0.24, 0.22, 'triangle', 0.13);
  } catch {
    // Fail silently
  }
}

/**
 * Soft pitched chime during accelerating Likes counter roll-up.
 */
export function playLikeTickSound(progress: number): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const clamped = Math.max(0, Math.min(1, progress));
    const freq = 680 + clamped * 440;
    scheduleTone(ctx, freq, 0, 0.06, 'sine', 0.055);
  } catch {
    // Fail silently
  }
}

/**
 * Crisp resonant chord when Likes counter reaches its final total.
 */
export function playSettlementFinishSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    scheduleTone(ctx, 880, 0, 0.28, 'triangle', 0.11);
    scheduleTone(ctx, 1318.51, 0.03, 0.34, 'sine', 0.12);
  } catch {
    // Fail silently
  }
}
