import type { ActiveBoardStatus, BonusMode, OrderStatus } from '../types/domain';

export const DIFFICULTY_LIKES: Record<number, number> = {
  1: 5,
  2: 10,
  3: 20,
  4: 50,
  5: 100,
  6: 200,
  7: 400,
  8: 800,
  9: 1200,
  10: 1500,
};

export interface DifficultyLevelOption {
  level: number;
  label: string;
  likes: number;
}

export const DIFFICULTY_LEVELS: DifficultyLevelOption[] = [
  { level: 1, label: 'Lv.1', likes: 5 },
  { level: 2, label: 'Lv.2', likes: 10 },
  { level: 3, label: 'Lv.3', likes: 20 },
  { level: 4, label: 'Lv.4', likes: 50 },
  { level: 5, label: 'Lv.5', likes: 100 },
  { level: 6, label: 'Lv.6', likes: 200 },
  { level: 7, label: 'Lv.7', likes: 400 },
  { level: 8, label: 'Lv.8', likes: 800 },
  { level: 9, label: 'Lv.9', likes: 1200 },
  { level: 10, label: 'Lv.10', likes: 1500 },
];

export const DIFFICULTY_LEVEL_COLORS: Record<number, string> = {
  1: '#7dd3fc', // 淺藍
  2: '#2dd4bf', // 藍綠
  3: '#4ade80', // 鮮綠
  4: '#a3e635', // 黃綠
  5: '#eab308', // 金黃
  6: '#f59e0b', // 橘黃
  7: '#f97316', // 亮橘
  8: '#ef4444', // 烈紅
  9: '#e11d74', // 紅紫
  10: '#a855f7', // 紫色
};

export function getDifficultyColor(level: number): string {
  return DIFFICULTY_LEVEL_COLORS[level] ?? '#eaf1f8';
}

export const ORDER_TYPE_COLOR_PRESETS: string[] = [
  '#38d9f5', // Bridges Cyan
  '#f0a531', // Delivery Amber
  '#34d399', // Chiral Emerald
  '#60a5fa', // Steel Blue
  '#fb7185', // Alert Coral
  '#eab308', // Signal Ochre
  '#2dd4bf', // Terminal Teal
  '#f97316', // Cargo Orange
];

export interface StatusMetaInfo {
  status: OrderStatus;
  label: string;
  hudCode: string;
  description: string;
  endTimeLabel: string;
}

export const SCHEDULED_STATUS_META: StatusMetaInfo = {
  status: 'scheduled',
  label: '未來訂單',
  hudCode: 'SCHEDULED',
  description: '尚未到達釋出日期的排程訂單（預設隱藏）',
  endTimeLabel: '預計釋出',
};

export const STATUS_META: Record<ActiveBoardStatus, StatusMetaInfo> = {
  available: {
    status: 'available',
    label: '待承接',
    hudCode: 'POOL',
    description: '等待配送員承接的委託訂單',
    endTimeLabel: '截止時限',
  },
  accepted: {
    status: 'accepted',
    label: '已承接',
    hudCode: 'ACTIVE',
    description: '目前正在進行處理中的任務',
    endTimeLabel: '截止時限',
  },
  completed: {
    status: 'completed',
    label: '已結案',
    hudCode: 'DELIVERED',
    description: '已交付並完成領讚結算的歷史訂單',
    endTimeLabel: '完成時間',
  },
  failed: {
    status: 'failed',
    label: '失敗',
    hudCode: 'FAILED',
    description: '承接後逾時或手動宣告失敗的訂單',
    endTimeLabel: '失敗時間',
  },
  expired: {
    status: 'expired',
    label: '過期',
    hudCode: 'EXPIRED',
    description: '未於時限前承接而自動失效的訂單',
    endTimeLabel: '過期時間',
  },
};

export const ALL_STATUS_META: Record<OrderStatus, StatusMetaInfo> = {
  scheduled: SCHEDULED_STATUS_META,
  ...STATUS_META,
};

export const BOARD_STATUS_ORDER: ActiveBoardStatus[] = [
  'available',
  'accepted',
  'completed',
  'failed',
  'expired',
];

export const BONUS_MODE_LABELS: Record<BonusMode, string> = {
  none: '無額外讚',
  early_per_day: '提早完成加碼（限時）',
  decay_from_release: '釋出起算遞減',
};
