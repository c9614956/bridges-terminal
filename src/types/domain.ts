export type OrderStatus =
  | 'scheduled'
  | 'available'
  | 'accepted'
  | 'completed'
  | 'failed'
  | 'expired';

export type ActiveBoardStatus =
  | 'available'
  | 'accepted'
  | 'completed'
  | 'failed'
  | 'expired';

export type BonusMode = 'none' | 'early_per_day' | 'decay_from_release';

export type SortField = 'createdAt' | 'endTime' | 'difficulty';

export type SortDirection = 'asc' | 'desc';

export type DataMode = 'supabase' | 'local';

export type AppView = 'board' | 'personas' | 'ledger' | 'settings';

export interface Unit {
  id: string;
  name: string;
  createdAt: string;
}

export interface Persona {
  id: string;
  unitId: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface OrderType {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface Order {
  id: string;
  orderCode: string;
  personaId: string;
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  baseLikes: number;
  status: OrderStatus;
  isTimed: boolean;
  autoAccept: boolean;
  createdAt: string;
  releaseAt: string | null;
  deadlineAt: string | null;
  acceptedAt: string | null;
  endedAt: string | null;
  bonusMode: BonusMode;
  bonusPerDay: number;
  bonusInitial: number;
  bonusDecayPerDay: number;
  awardedBaseLikes: number;
  awardedBonusLikes: number;
  seriesId: string | null;
  seriesPosition: number | null;
  releaseNextOnFailOrExpire: boolean;
  recurringRuleId: string | null;
  clonedFromOrderId: string | null;
  currentVersion: number;
}

export interface LikesLedgerEntry {
  id: string;
  orderId: string;
  personaId: string;
  baseLikes: number;
  bonusLikes: number;
  totalLikes: number;
  awardedAt: string;
}

export interface CreateOrderInput {
  personaId: string;
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  isTimed: boolean;
  autoAccept: boolean;
  deadlineDate?: string;
  deadlineTime?: string;
  clonedFromOrderId?: string | null;
}

export interface PersonaStats {
  personaId: string;
  counts: Record<ActiveBoardStatus, number>;
  totalOrders: number;
  baseLikesGiven: number;
  bonusLikesGiven: number;
  totalLikesGiven: number;
}

export interface TerminalSnapshot {
  units: Unit[];
  personas: Persona[];
  orderTypes: OrderType[];
  orders: Order[];
  ledger: LikesLedgerEntry[];
}
