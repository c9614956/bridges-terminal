export const TAIWAN_TIMEZONE = 'Asia/Taipei';

const taiwanDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TAIWAN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const taiwanTimeInputFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TAIWAN_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const taiwanDateDisplayFormatter = new Intl.DateTimeFormat('zh-TW', {
  timeZone: TAIWAN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const taiwanDateTimeFormatter = new Intl.DateTimeFormat('zh-TW', {
  timeZone: TAIWAN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const taiwanClockFormatter = new Intl.DateTimeFormat('zh-TW', {
  timeZone: TAIWAN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Returns YYYY-MM-DD in Taiwan time (Asia/Taipei, UTC+8).
 */
export function getTaiwanDateString(date: Date = new Date()): string {
  return taiwanDateFormatter.format(date);
}

/**
 * Builds an ISO-8601 start-of-day timestamp in Taiwan time (00:00:00+08:00).
 */
export function buildTaiwanStartOfDayIso(dateStr: string): string {
  const cleanDate = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error(`Invalid Taiwan date format: "${dateStr}"`);
  }
  return `${cleanDate}T00:00:00+08:00`;
}

/**
 * Builds an ISO-8601 string explicitly anchored to UTC+08:00 (Asia/Taipei).
 * If timeStr is omitted or empty, defaults to 23:59:59+08:00.
 */
export function buildTaiwanDeadlineIso(dateStr: string, timeStr?: string): string {
  const cleanDate = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error(`Invalid Taiwan date format: "${dateStr}"`);
  }

  const cleanTime = (timeStr ?? '').trim();
  if (!cleanTime) {
    return `${cleanDate}T23:59:59+08:00`;
  }

  if (!/^\d{2}:\d{2}$/.test(cleanTime)) {
    throw new Error(`Invalid time format: "${timeStr}"`);
  }

  const [hourStr, minuteStr] = cleanTime.split(':');
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Time out of range: "${timeStr}"`);
  }

  return `${cleanDate}T${cleanTime}:00+08:00`;
}

export function formatTaiwanDate(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return taiwanDateDisplayFormatter.format(parsed);
}

export function formatTaiwanDateTime(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return taiwanDateTimeFormatter.format(parsed);
}

export function formatTaiwanClock(date: Date = new Date()): string {
  return taiwanClockFormatter.format(date);
}

export function extractTaiwanDateInput(iso: string | null): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return getTaiwanDateString(parsed);
}

export function extractTaiwanTimeInput(iso: string | null): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return taiwanTimeInputFormatter.format(parsed);
}

function parseTaiwanDateToEpochDay(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * Computes integer calendar day difference (toIso - fromIso) in Asia/Taipei timezone.
 * Example: 2026-12-08 to 2026-12-10 => 2 days.
 */
export function getTaiwanCalendarDayDiff(fromIso: string, toIso: string): number {
  const fromDate = getTaiwanDateString(new Date(fromIso));
  const toDate = getTaiwanDateString(new Date(toIso));
  return parseTaiwanDateToEpochDay(toDate) - parseTaiwanDateToEpochDay(fromDate);
}

export function formatReleaseCountdown(
  releaseIso: string,
  now: Date = new Date(),
): string {
  const days = getTaiwanCalendarDayDiff(now.toISOString(), releaseIso);
  if (days <= 0) {
    return '今日釋出';
  }
  return `距離釋出還有 ${days} 天`;
}

export interface CountdownHint {
  label: string;
  isUrgent: boolean;
  isOverdue: boolean;
}

export function formatCountdownHint(
  deadlineIso: string,
  now: Date = new Date(),
): CountdownHint {
  const diffMs = new Date(deadlineIso).getTime() - now.getTime();
  if (diffMs <= 0) {
    return {
      label: '已超過截止時限',
      isUrgent: true,
      isOverdue: true,
    };
  }

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return {
      label: `剩餘 ${days} 天 ${hours} 小時`,
      isUrgent: days < 1,
      isOverdue: false,
    };
  }

  if (hours > 0) {
    return {
      label: `剩餘 ${hours} 小時 ${minutes} 分`,
      isUrgent: true,
      isOverdue: false,
    };
  }

  return {
    label: `剩餘 ${Math.max(1, minutes)} 分鐘`,
    isUrgent: true,
    isOverdue: false,
  };
}
