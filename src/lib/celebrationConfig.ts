export interface CelebrationProfile {
  difficulty: number;
  durationMs: number;
  likeIntervalMs: number;
  likeScaleMin: number;
  likeScaleMax: number;
  tickIntervalMs: number;
  confettiIntervalMs: number;
  confettiBatch: number;
  heartIntervalMs: number;
  praiseIntervalMs: number;
  maxConcurrentPraise: number;
  praisePhrases: readonly string[];
  hasCheerAudio: boolean;
}

/** LV.9 稱讚語句：皆不超過 5 個字 */
export const LV9_PRAISE_PHRASES: readonly string[] = [
  '太厲害了',
  '不可思議',
  '太精彩了',
  '太棒了',
  '好強喔',
  '真有一套',
  '完美交付',
  '神速完成',
  '太優秀了',
  '佩服佩服',
  '超水準',
  '好厲害',
];

/** LV.10 專屬浮誇稱讚語句：最多 6 個字 */
export const LV10_EXTRA_PRAISE_PHRASES: readonly string[] = [
  '簡直是超人類',
  '明日之星',
  '我們都靠你了',
  '傳說級配送員',
  '這根本是奇蹟',
  '無人能敵',
  '史上最強表現',
  '神級操作',
  '全場起立鼓掌',
  '真正的大師',
];

export const LV10_PRAISE_PHRASES: readonly string[] = [
  ...LV10_EXTRA_PRAISE_PHRASES,
  ...LV9_PRAISE_PHRASES,
];

const PROFILES: Record<number, CelebrationProfile> = {
  1: {
    difficulty: 1,
    durationMs: 950,
    likeIntervalMs: 380,
    likeScaleMin: 0.74,
    likeScaleMax: 0.9,
    tickIntervalMs: 240,
    confettiIntervalMs: 0,
    confettiBatch: 0,
    heartIntervalMs: 0,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: false,
  },
  2: {
    difficulty: 2,
    durationMs: 1180,
    likeIntervalMs: 290,
    likeScaleMin: 0.8,
    likeScaleMax: 0.96,
    tickIntervalMs: 185,
    confettiIntervalMs: 0,
    confettiBatch: 0,
    heartIntervalMs: 0,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: false,
  },
  3: {
    difficulty: 3,
    durationMs: 1450,
    likeIntervalMs: 225,
    likeScaleMin: 0.84,
    likeScaleMax: 1.05,
    tickIntervalMs: 145,
    confettiIntervalMs: 380,
    confettiBatch: 1,
    heartIntervalMs: 0,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: true,
  },
  4: {
    difficulty: 4,
    durationMs: 1700,
    likeIntervalMs: 175,
    likeScaleMin: 0.88,
    likeScaleMax: 1.12,
    tickIntervalMs: 115,
    confettiIntervalMs: 250,
    confettiBatch: 1,
    heartIntervalMs: 0,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: true,
  },
  5: {
    difficulty: 5,
    durationMs: 1980,
    likeIntervalMs: 140,
    likeScaleMin: 0.92,
    likeScaleMax: 1.2,
    tickIntervalMs: 95,
    confettiIntervalMs: 175,
    confettiBatch: 2,
    heartIntervalMs: 0,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: true,
  },
  6: {
    difficulty: 6,
    durationMs: 2280,
    likeIntervalMs: 112,
    likeScaleMin: 0.96,
    likeScaleMax: 1.26,
    tickIntervalMs: 78,
    confettiIntervalMs: 140,
    confettiBatch: 2,
    heartIntervalMs: 320,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: true,
  },
  7: {
    difficulty: 7,
    durationMs: 2580,
    likeIntervalMs: 90,
    likeScaleMin: 1.0,
    likeScaleMax: 1.34,
    tickIntervalMs: 64,
    confettiIntervalMs: 108,
    confettiBatch: 2,
    heartIntervalMs: 220,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: true,
  },
  8: {
    difficulty: 8,
    durationMs: 2880,
    likeIntervalMs: 72,
    likeScaleMin: 1.04,
    likeScaleMax: 1.4,
    tickIntervalMs: 54,
    confettiIntervalMs: 84,
    confettiBatch: 3,
    heartIntervalMs: 155,
    praiseIntervalMs: 0,
    maxConcurrentPraise: 0,
    praisePhrases: [],
    hasCheerAudio: true,
  },
  9: {
    difficulty: 9,
    durationMs: 3180,
    likeIntervalMs: 56,
    likeScaleMin: 1.08,
    likeScaleMax: 1.48,
    tickIntervalMs: 46,
    confettiIntervalMs: 66,
    confettiBatch: 3,
    heartIntervalMs: 115,
    praiseIntervalMs: 1050,
    maxConcurrentPraise: 5,
    praisePhrases: LV9_PRAISE_PHRASES,
    hasCheerAudio: true,
  },
  10: {
    difficulty: 10,
    durationMs: 3500,
    likeIntervalMs: 42,
    likeScaleMin: 1.12,
    likeScaleMax: 1.56,
    tickIntervalMs: 38,
    confettiIntervalMs: 48,
    confettiBatch: 4,
    heartIntervalMs: 84,
    praiseIntervalMs: 760,
    maxConcurrentPraise: 7,
    praisePhrases: LV10_PRAISE_PHRASES,
    hasCheerAudio: true,
  },
};

export function clampDifficultyLevel(difficulty: number): number {
  if (!Number.isFinite(difficulty)) return 1;
  return Math.max(1, Math.min(10, Math.round(difficulty)));
}

export function getCelebrationProfile(difficulty: number): CelebrationProfile {
  return PROFILES[clampDifficultyLevel(difficulty)];
}
