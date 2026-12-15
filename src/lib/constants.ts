import type {
  ActiveBoardStatus,
  BonusMode,
  BoardTabStatus,
  OrderStatus,
  RecurrenceType,
} from '../types/domain';

export const MAX_SERIES_STEPS = 20;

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
  1: '#85b8d4', // 淺灰藍
  2: '#5cb5ab', // 霧藍綠
  3: '#68b88c', // 柔和綠
  4: '#a0bd68', // 橄欖黃綠
  5: '#d1b254', // 霧金黃
  6: '#d49a4e', // 琥珀橘黃
  7: '#cf7d4e', // 陶橘
  8: '#c96262', // 霧紅
  9: '#be5b84', // 莓紅紫
  10: '#9c78c8', // 霧紫
};

export function getDifficultyColor(level: number): string {
  return DIFFICULTY_LEVEL_COLORS[level] ?? '#e4ebf2';
}

export function getDefaultDecayBonus(level: number): {
  baseLikes: number;
  initial: number;
  decayPerDay: number;
  maxBonus: number;
} {
  const baseLikes = DIFFICULTY_LIKES[level] ?? 5;
  return {
    baseLikes,
    initial: Math.floor(baseLikes / 2),
    decayPerDay: Math.max(1, Math.floor(baseLikes / 50)),
    maxBonus: baseLikes * 2,
  };
}

export const ORDER_TYPE_COLOR_PRESETS: string[] = [
  '#5eb8cc', // Ice Steel Cyan
  '#d49b4b', // Tactical Amber
  '#4ea885', // Sage Emerald
  '#6c96c7', // Slate Blue
  '#cf6a6a', // Muted Coral
  '#c9ad55', // Ochre Gold
  '#56a8a0', // Muted Teal
  '#cc8252', // Copper Orange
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
  paused: {
    status: 'paused',
    label: '已暫停',
    hudCode: 'PAUSED',
    description: '暫時擱置的任務或週期排程（恢復後才會消除紅點提醒）',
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
  cancelled: {
    status: 'cancelled',
    label: '已取消',
    hudCode: 'CANCELLED',
    description: '中途放棄或主動取消的訂單',
    endTimeLabel: '取消時間',
  },
  expired: {
    status: 'expired',
    label: '過期',
    hudCode: 'EXPIRED',
    description: '未於時限前承接而自動失效的訂單',
    endTimeLabel: '過期時間',
  },
};

export const CLOSED_TAB_META = {
  status: 'closed' as BoardTabStatus,
  label: '失敗／取消／過期',
  hudCode: 'CLOSED ARCHIVE',
  description: '已結束或異常關閉的訂單紀錄（底色：紅＝失敗、灰＝已取消、黃＝過期）',
  endTimeLabel: '結束時間',
};

export const SOFT_DELETE_RETENTION_DAYS = 7;
export const SOFT_DELETE_RETENTION_MS =
  SOFT_DELETE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const DELETED_TAB_META = {
  status: 'deleted' as BoardTabStatus,
  label: '已刪除',
  hudCode: 'TRASH (7D)',
  description: '已刪除的訂單會保留 7 天，期間可隨時恢復，超過 7 天自動永久清除',
  endTimeLabel: '刪除時間',
};

export const SETTLEMENT_TAB_META = {
  status: 'settlement' as BoardTabStatus,
  label: '結算',
  hudCode: 'SETTLEMENT',
  description: '累計、當日、本週與本月的結算成果、難度分布與讚數來源帳本',
  endTimeLabel: '結算時間',
};

export const BOARD_TAB_META: Record<
  BoardTabStatus,
  Omit<StatusMetaInfo, 'status'> & { status: BoardTabStatus }
> = {
  available: { ...STATUS_META.available, status: 'available' },
  accepted: { ...STATUS_META.accepted, status: 'accepted' },
  settlement: SETTLEMENT_TAB_META,
  completed: { ...STATUS_META.completed, status: 'completed' },
  closed: CLOSED_TAB_META,
  paused: { ...STATUS_META.paused, status: 'paused' },
  scheduled: { ...SCHEDULED_STATUS_META, status: 'scheduled' },
  deleted: DELETED_TAB_META,
};

export const ALL_STATUS_META: Record<OrderStatus, StatusMetaInfo> = {
  scheduled: SCHEDULED_STATUS_META,
  ...STATUS_META,
};

export const CLOSED_STATUSES: OrderStatus[] = ['failed', 'cancelled', 'expired'];

export const PORTER_TAB_ORDER: BoardTabStatus[] = [
  'available',
  'accepted',
  'settlement',
  'completed',
  'closed',
];

export const BOARD_TAB_ORDER: BoardTabStatus[] = [
  'available',
  'accepted',
  'completed',
  'closed',
  'paused',
];

export const BOARD_STATUS_ORDER: ActiveBoardStatus[] = [
  'available',
  'accepted',
  'paused',
  'completed',
  'failed',
  'cancelled',
  'expired',
];

export const BONUS_MODE_LABELS: Record<BonusMode, string> = {
  none: '無額外讚',
  early_per_day: '提早完成加碼（限時）',
  decay_from_release: '釋出起算遞減',
};

export const RECURRENCE_TYPE_LABELS: Record<RecurrenceType, string> = {
  daily: '每天 / 隔 X 天',
  weekly: '每週 / 隔 X 週（可選多天）',
  monthly_days: '每月 / 隔 X 月（含多日＆月底）',
  yearly_dates: '每年 / 隔 X 年（可選多日）',
  specific_dates: '指定複數日期',
  after_completion_days: '完成後隔 X 天重開',
};

export const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];
