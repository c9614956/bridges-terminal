import { clampDifficultyLevel } from './celebrationConfig';

const MUTE_STORAGE_KEY = 'bridges_terminal_muted';

export type SoundAssetId =
  | 'ui_expand'
  | 'ui_collapse'
  | 'order_accept_1bar'
  | 'order_complete_2bar'
  | 'cheer_lv03'
  | 'cheer_lv04'
  | 'cheer_lv05'
  | 'cheer_lv06'
  | 'cheer_lv07'
  | 'cheer_lv08'
  | 'cheer_lv09'
  | 'cheer_lv10';

export interface SoundCatalogItem {
  id: SoundAssetId;
  fileName: string;
  label: string;
  category: 'ui' | 'music' | 'cheer';
  description: string;
}

export const SOUND_CATALOG: readonly SoundCatalogItem[] = [
  {
    id: 'ui_expand',
    fileName: 'ui_expand.mp3',
    label: '點開訂單（科幻提升感）',
    category: 'ui',
    description: '死亡擱淺風格全息展開上升掃頻音效',
  },
  {
    id: 'ui_collapse',
    fileName: 'ui_collapse.mp3',
    label: '縮小訂單（科幻降低感）',
    category: 'ui',
    description: '死亡擱淺風格全息收合下降掃頻音效',
  },
  {
    id: 'order_accept_1bar',
    fileName: 'order_accept_1bar.mp3',
    label: '承接訂單（1 小節遊戲樂句）',
    category: 'music',
    description: '接取任務時的 1 小節冒險遊戲感音樂',
  },
  {
    id: 'order_complete_2bar',
    fileName: 'order_complete_2bar.mp3',
    label: '完成結案（2 小節遊戲樂句）',
    category: 'music',
    description: '交付結案時的 2 小節凱旋遊戲感音樂',
  },
  {
    id: 'cheer_lv03',
    fileName: 'cheer_lv03.mp3',
    label: 'LV.3 慶祝層：零星掌聲',
    category: 'cheer',
    description: '非常零星輕柔的 1～2 人掌聲（LV.1–2 無額外歡呼）',
  },
  {
    id: 'cheer_lv04',
    fileName: 'cheer_lv04.mp3',
    label: 'LV.4 慶祝層：掌聲稍加強',
    category: 'cheer',
    description: '約 4～5 人的輕快掌聲',
  },
  {
    id: 'cheer_lv05',
    fileName: 'cheer_lv05.mp3',
    label: 'LV.5 慶祝層：掌聲更加強',
    category: 'cheer',
    description: '約 10 人規模的熱情掌聲',
  },
  {
    id: 'cheer_lv06',
    fileName: 'cheer_lv06.mp3',
    label: 'LV.6 慶祝層：掌聲＋輕量泡泡聲',
    category: 'cheer',
    description: '飽滿掌聲搭配清脆「波波波」泡泡破掉聲',
  },
  {
    id: 'cheer_lv07',
    fileName: 'cheer_lv07.mp3',
    label: 'LV.7 慶祝層：掌聲＋泡泡聲增強',
    category: 'cheer',
    description: '更熱烈的掌聲與較密集的立體聲泡泡聲',
  },
  {
    id: 'cheer_lv08',
    fileName: 'cheer_lv08.mp3',
    label: 'LV.8 慶祝層：掌聲＋泡泡聲再加強',
    category: 'cheer',
    description: '高能量掌聲與連發清脆泡泡破掉聲',
  },
  {
    id: 'cheer_lv09',
    fileName: 'cheer_lv09.mp3',
    label: 'LV.9 慶祝層：驚呼與交頭接耳',
    category: 'cheer',
    description: '熱烈掌聲＋泡泡聲＋人群驚呼與交頭接耳讚嘆聲',
  },
  {
    id: 'cheer_lv10',
    fileName: 'cheer_lv10.mp3',
    label: 'LV.10 慶祝層：盛大歡呼最高規格',
    category: 'cheer',
    description: 'LV.9 全面加強版：盛大掌聲、泡泡雨、強烈驚呼與熱烈喝采',
  },
];

let sharedAudioCtx: AudioContext | null = null;
const activeCelebrationAudios = new Set<HTMLAudioElement>();
const activeCelebrationTimers = new Set<number>();
let activePreviewAudio: HTMLAudioElement | null = null;

export function getSoundUrl(fileName: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}sounds/${fileName}`;
}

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
    if (muted) {
      stopCelebrationSounds();
      stopPreviewSound();
    }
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

const uiAudioBuffers = new Map<string, AudioBuffer>();
const uiBufferLoading = new Set<string>();

function preloadUiBuffer(fileName: string): void {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
  if (uiAudioBuffers.has(fileName) || uiBufferLoading.has(fileName)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  uiBufferLoading.add(fileName);
  void fetch(getSoundUrl(fileName))
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('not ok'))))
    .then((buf) => ctx.decodeAudioData(buf))
    .then((decoded) => {
      uiAudioBuffers.set(fileName, decoded);
    })
    .catch(() => {
      // Fallback to HTMLAudioElement on playback
    })
    .finally(() => {
      uiBufferLoading.delete(fileName);
    });
}

function playInstantUiSound(fileName: string, volume: number): void {
  if (isSoundMuted()) return;
  const ctx = getAudioContext();
  const cached = uiAudioBuffers.get(fileName);
  if (ctx && cached) {
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = cached;
      gain.gain.value = Math.max(0, Math.min(1, volume));
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      return;
    } catch {
      // Fallback below
    }
  }
  preloadUiBuffer(fileName);
  playAudioFile(fileName, volume, false, false);
}

function playAudioFile(
  fileName: string,
  volume: number,
  trackAsCelebration = false,
  loop = false,
): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (isSoundMuted()) return null;

  try {
    const audio = new Audio(getSoundUrl(fileName));
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.loop = loop;
    if (trackAsCelebration) {
      activeCelebrationAudios.add(audio);
      const cleanup = () => {
        activeCelebrationAudios.delete(audio);
      };
      if (!loop) {
        audio.addEventListener('ended', cleanup, { once: true });
      }
      audio.addEventListener('error', cleanup, { once: true });
    }
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (trackAsCelebration) {
          activeCelebrationAudios.delete(audio);
        }
      });
    }
    return audio;
  } catch {
    return null;
  }
}

export function stopCelebrationSounds(): void {
  for (const timerId of activeCelebrationTimers) {
    window.clearTimeout(timerId);
  }
  activeCelebrationTimers.clear();
  for (const audio of activeCelebrationAudios) {
    try {
      audio.loop = false;
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
  }
  activeCelebrationAudios.clear();
}

export function stopPreviewSound(): void {
  if (!activePreviewAudio) return;
  try {
    activePreviewAudio.pause();
    activePreviewAudio.currentTime = 0;
  } catch {
    // Ignore
  }
  activePreviewAudio = null;
}

/**
 * Play a single catalog sound in the Settings Sound Lab.
 */
export function playSoundById(soundId: SoundAssetId): void {
  const item = SOUND_CATALOG.find((s) => s.id === soundId);
  if (!item) return;
  stopPreviewSound();
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    const audio = new Audio(getSoundUrl(item.fileName));
    audio.volume = 0.88;
    activePreviewAudio = audio;
    audio.addEventListener(
      'ended',
      () => {
        if (activePreviewAudio === audio) {
          activePreviewAudio = null;
        }
      },
      { once: true },
    );
    void audio.play().catch(() => {});
  } catch {
    // Fail silently
  }
}

/**
 * Death Stranding holographic sci-fi ascending sound when expanding an order (0ms preloaded buffer).
 */
export function playOrderExpandSound(): void {
  playInstantUiSound('ui_expand.mp3', 0.78);
  preloadUiBuffer('ui_collapse.mp3');
}

/**
 * Death Stranding holographic sci-fi descending sound when collapsing an order (0ms preloaded buffer).
 */
export function playOrderCollapseSound(): void {
  playInstantUiSound('ui_collapse.mp3', 0.74);
  preloadUiBuffer('ui_expand.mp3');
}

/**
 * 1-bar game quest-accepted musical motif when accepting an order.
 */
export function playAcceptSound(): void {
  playAudioFile('order_accept_1bar.mp3', 0.82);
}

/**
 * 2-bar game mission-clear fanfare + LV.3..LV.10 progressive crowd celebration layer (loops until modal closes).
 * LV.1 and LV.2 play ONLY the 2-bar music with no extra cheer layer.
 */
export function playCompleteFanfare(difficulty = 1): void {
  stopCelebrationSounds();
  const lv = clampDifficultyLevel(difficulty);

  // Music is primary; crowd applause/chatter/cheers stay subtle in the background
  const musicVol = 0.88 + ((lv - 1) / 9) * 0.1;
  playAudioFile('order_complete_2bar.mp3', musicVol, true, false);

  if (lv >= 3) {
    const cheerFile = `cheer_lv${String(lv).padStart(2, '0')}.mp3`;
    const cheerVol = 0.24 + ((lv - 3) / 7) * 0.2;
    const timerId = window.setTimeout(() => {
      activeCelebrationTimers.delete(timerId);
      playAudioFile(cheerFile, cheerVol, true, true);
    }, 120);
    activeCelebrationTimers.add(timerId);
  }
}

/**
 * Soft pitched chime during accelerating Likes counter roll-up, scaled to LV.1..LV.10.
 */
export function playLikeTickSound(progress: number, difficulty = 5): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const lv = clampDifficultyLevel(difficulty);
    const clamped = Math.max(0, Math.min(1, progress));
    const lvNorm = (lv - 1) / 9;
    const freq = 620 + lvNorm * 140 + clamped * (280 + lvNorm * 240);
    const peakGain = 0.024 + lvNorm * 0.044;
    scheduleTone(ctx, freq, 0, 0.055, lv >= 6 ? 'triangle' : 'sine', peakGain);
  } catch {
    // Fail silently
  }
}

/**
 * Crisp resonant chord when Likes counter reaches its final total, scaled to LV.1..LV.10.
 */
export function playSettlementFinishSound(difficulty = 5): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const lv = clampDifficultyLevel(difficulty);
    const lvNorm = (lv - 1) / 9;
    const gain = 0.065 + lvNorm * 0.065;
    scheduleTone(ctx, 880, 0, 0.24 + lvNorm * 0.14, 'triangle', gain);
    scheduleTone(ctx, 1318.51, 0.03, 0.28 + lvNorm * 0.16, 'sine', gain);
    if (lv >= 6) {
      scheduleTone(ctx, 1760, 0.06, 0.32, 'sine', gain * 0.72);
    }
  } catch {
    // Fail silently
  }
}
