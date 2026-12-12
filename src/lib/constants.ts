import type { ActiveBoardStatus } from '../types/domain';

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
  status: ActiveBoardStatus;
  label: string;
  hudCode: string;
  description: string;
  endTimeLabel: string;
}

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

export const BOARD_STATUS_ORDER: ActiveBoardStatus[] = [
  'available',
  'accepted',
  'completed',
  'failed',
  'expired',
];
