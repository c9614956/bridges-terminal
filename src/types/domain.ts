export type OrderStatus =
  | 'scheduled'
  | 'available'
  | 'accepted'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'cancelled';

export type ActiveBoardStatus =
  | 'available'
  | 'accepted'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'cancelled';

export type BoardTabStatus =
  | 'available'
  | 'accepted'
  | 'settlement'
  | 'completed'
  | 'closed'
  | 'paused'
  | 'scheduled'
  | 'deleted';

export type BonusMode = 'none' | 'early_per_day' | 'decay_from_release';

export type SortField = 'createdAt' | 'endTime' | 'difficulty' | 'unit';

export type SortDirection = 'asc' | 'desc';

export type DataMode = 'supabase' | 'local';

export type TerminalMode = 'porter' | 'admin';

export type AdminSubTab = 'personas' | 'orders';

export type AppView = 'board' | 'recurring' | 'personas' | 'ledger' | 'settings';

export type RecurrenceType =
  | 'daily'
  | 'weekly'
  | 'monthly_days'
  | 'yearly_dates'
  | 'specific_dates'
  | 'after_completion_days';

export type OverlapPolicy = 'stack' | 'skip_if_open';

export type RecurrenceEndMode = 'never' | 'until_date' | 'max_occurrences';

export type RecurringDeadlineMode = 'relative_days' | 'monthly_fixed_day';

export interface YearMonthDay {
  month: number;
  day: number;
}

export interface RecurrenceConfig {
  intervalDays?: number;
  intervalWeeks?: number;
  weekdays?: number[];
  intervalMonths?: number;
  monthDays?: number[];
  includeLastDay?: boolean;
  intervalYears?: number;
  yearDates?: YearMonthDay[];
  specificDates?: string[];
  afterCompletionDays?: number;
  deadlineMode?: RecurringDeadlineMode;
  deadlineOffsetDays?: number;
  deadlineDayOfMonth?: number;
  deadlineMonthOffset?: number;
  deadlineTime?: string;
}

export interface RecurringRule {
  id: string;
  personaId: string;
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  isTimed: boolean;
  autoAccept: boolean;
  bonusMode: BonusMode;
  bonusPerDay: number;
  bonusInitial: number;
  bonusDecayPerDay: number;
  recurrenceType: RecurrenceType;
  recurrenceConfig: RecurrenceConfig;
  overlapPolicy: OverlapPolicy;
  endMode: RecurrenceEndMode;
  endDate: string | null;
  maxOccurrences: number | null;
  generatedCount: number;
  anchorDate: string;
  lastGeneratedDate: string | null;
  nextRunDate: string | null;
  templateAttachments: AttachmentInput[];
  isActive: boolean;
  createdAt: string;
}

export interface CreateRecurringRuleInput {
  personaId: string;
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  isTimed: boolean;
  autoAccept: boolean;
  bonusMode?: BonusMode;
  bonusPerDay?: number;
  bonusInitial?: number;
  bonusDecayPerDay?: number;
  recurrenceType: RecurrenceType;
  recurrenceConfig: RecurrenceConfig;
  overlapPolicy: OverlapPolicy;
  endMode: RecurrenceEndMode;
  endDate?: string | null;
  maxOccurrences?: number | null;
  anchorDate: string;
  templateAttachments?: AttachmentInput[];
  isActive?: boolean;
}

export type UpdateRecurringRuleInput = CreateRecurringRuleInput;

export type UnitInnerSortMode = 'lv_desc' | 'lv_asc' | 'date_desc' | 'date_asc';

export interface Unit {
  id: string;
  name: string;
  logoUrl?: string | null;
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
  seriesBonusLikes: number;
  seriesId: string | null;
  seriesPosition: number | null;
  releaseNextOnFailOrExpire: boolean;
  recurringRuleId: string | null;
  recurringOccurrenceDate: string | null;
  clonedFromOrderId: string | null;
  currentVersion: number;
  availableUnread: boolean;
  acceptedUnread: boolean;
  deletedAt?: string | null;
}

export interface LikesLedgerEntry {
  id: string;
  orderId: string;
  personaId: string;
  baseLikes: number;
  bonusLikes: number;
  seriesBonusLikes: number;
  totalLikes: number;
  awardedAt: string;
}

export interface OrderSeries {
  id: string;
  personaId: string;
  title: string;
  description: string;
  completionBonusBase: number;
  completionBonusScaled: number;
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
  totalDifficulty: number;
}

export interface SeriesCompletionBonusResult {
  totalSeriesBonus: number;
  basePart: number;
  scaledPart: number;
  weightedRatio: number;
  hasBonusSteps: boolean;
  eligibleOrderCount: number;
  totalDifficultyWeight: number;
  summary: string;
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
  completionBonusBase?: number;
  completionBonusScaled?: number;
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
  orderBonusLikes: number;
  seriesBonusLikes: number;
  bonusLikes: number;
  totalLikes: number;
  bonusSummary: string;
  seriesBonusRatio?: number;
  seriesBonusSummary?: string;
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
  recurringRules: RecurringRule[];
  orders: Order[];
  attachments: OrderAttachment[];
  ledger: LikesLedgerEntry[];
}
