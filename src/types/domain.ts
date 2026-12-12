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

export type BoardTabStatus = OrderStatus;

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
  title: string;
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
  acceptedUnread: boolean;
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

export interface OrderSeries {
  id: string;
  personaId: string;
  title: string;
  description: string;
  createdAt: string;
}

export interface OrderAttachment {
  id: string;
  orderId: string;
  filePath: string;
  publicUrl: string;
  fileName: string;
  createdAt: string;
}

export interface AttachmentInput {
  id?: string;
  filePath: string;
  publicUrl: string;
  fileName: string;
}

export interface SeriesSummary {
  series: OrderSeries;
  orders: Order[];
  totalCount: number;
  completedCount: number;
  isTimedSeries: boolean;
  finalDeadlineAt: string | null;
  finalDeadlineStepPosition: number | null;
  totalBaseLikes: number;
}

export interface CreateSeriesStepInput {
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  isTimed: boolean;
  autoAccept: boolean;
  releaseDate?: string;
  deadlineDate?: string;
  deadlineTime?: string;
  bonusMode?: BonusMode;
  bonusPerDay?: number;
  bonusInitial?: number;
  bonusDecayPerDay?: number;
  releaseNextOnFailOrExpire: boolean;
  attachments?: AttachmentInput[];
}

export interface CreateSeriesInput {
  personaId: string;
  title: string;
  description: string;
  steps: CreateSeriesStepInput[];
}

export interface CreateOrderInput {
  personaId: string;
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  isTimed: boolean;
  autoAccept: boolean;
  releaseDate?: string;
  deadlineDate?: string;
  deadlineTime?: string;
  bonusMode?: BonusMode;
  bonusPerDay?: number;
  bonusInitial?: number;
  bonusDecayPerDay?: number;
  releaseNextOnFailOrExpire?: boolean;
  attachments?: AttachmentInput[];
  clonedFromOrderId?: string | null;
}

export type UpdateOrderInput = Omit<CreateOrderInput, 'clonedFromOrderId'>;

export interface BonusEvaluation {
  bonusLikes: number;
  summary: string;
}

export interface SettlementPayload {
  order: Order;
  personaName: string;
  personaUnitName: string;
  personaAvatarUrl: string | null;
  baseLikes: number;
  bonusLikes: number;
  totalLikes: number;
  bonusSummary: string;
  previousTotalLikes: number;
  newTotalLikes: number;
  unlockedOrders?: Order[];
  personaTitle?: string;
}

export interface PersonaStats {
  personaId: string;
  counts: Record<OrderStatus, number>;
  totalOrders: number;
  baseLikesGiven: number;
  bonusLikesGiven: number;
  totalLikesGiven: number;
}

export interface TerminalSnapshot {
  units: Unit[];
  personas: Persona[];
  orderTypes: OrderType[];
  series: OrderSeries[];
  orders: Order[];
  attachments: OrderAttachment[];
  ledger: LikesLedgerEntry[];
}
