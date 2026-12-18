import {
  UNCATEGORIZED_COLOR,
  UNCATEGORIZED_ID,
  UNCATEGORIZED_PATH,
  type AwBucket,
  type AwEvent,
  type CategoryBreakdownItem,
  type CategoryClassification,
  type CategoryRule,
  type ClassifiedTimelineEvent,
  type DayAnalytics,
  type HourlyActivityBucket,
} from './types';

export function formatCategoryPath(segments: readonly string[]): string {
  const clean = segments.map((s) => s.trim()).filter(Boolean);
  return clean.length > 0 ? clean.join(' > ') : UNCATEGORIZED_PATH;
}

export function parseCategoryPath(rawPath: string): string[] {
  const parts = rawPath
    .split(/\s*(?:>|\/)\s*/u)
    .map((segment) => segment.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [UNCATEGORIZED_PATH];
}

export function compileRuleRegex(
  pattern: string,
  ignoreCase: boolean = true,
): { readonly regex: RegExp | null; readonly error: string | null } {
  const trimmed = pattern.trim();
  if (!trimmed) {
    return { regex: null, error: 'RegExp pattern cannot be empty.' };
  }
  try {
    return {
      regex: new RegExp(trimmed, ignoreCase ? 'i' : ''),
      error: null,
    };
  } catch (cause) {
    return {
      regex: null,
      error: cause instanceof Error ? cause.message : 'Invalid regular expression.',
    };
  }
}

export function extractSearchableText(event: AwEvent): string {
  const fields: string[] = [];
  for (const key of ['app', 'title', 'url', 'label', 'category', 'note']) {
    const val = event.data[key];
    if (typeof val === 'string' && val.trim()) {
      fields.push(val.trim());
    }
  }
  return fields.join(' · ');
}

export function sortRulesByPrecedence(rules: readonly CategoryRule[]): CategoryRule[] {
  return [...rules].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.name.length !== a.name.length) return b.name.length - a.name.length;
    return formatCategoryPath(a.name).localeCompare(formatCategoryPath(b.name));
  });
}

export function classifyText(
  text: string,
  rules: readonly CategoryRule[],
): CategoryClassification {
  const ordered = sortRulesByPrecedence(rules);
  for (const rule of ordered) {
    if (!rule.enabled) continue;
    const { regex } = compileRuleRegex(rule.pattern, rule.ignoreCase);
    if (!regex) continue;
    if (regex.test(text)) {
      return {
        ruleId: rule.id,
        categoryPath: formatCategoryPath(rule.name),
        color: rule.color,
        isDeepFocus: rule.isDeepFocus,
      };
    }
  }
  return {
    ruleId: null,
    categoryPath: UNCATEGORIZED_PATH,
    color: UNCATEGORIZED_COLOR,
    isDeepFocus: false,
  };
}

export function classifyEvent(
  event: AwEvent,
  rules: readonly CategoryRule[],
): CategoryClassification {
  return classifyText(extractSearchableText(event), rules);
}

export interface RuleTestMatchResult {
  readonly rule: CategoryRule;
  readonly matched: boolean;
  readonly matchText: string | null;
  readonly isWinner: boolean;
  readonly error: string | null;
}

export function testRulesAgainstText(
  sampleText: string,
  rules: readonly CategoryRule[],
): readonly RuleTestMatchResult[] {
  const ordered = sortRulesByPrecedence(rules);
  let winnerFound = false;

  return ordered.map((rule) => {
    const { regex, error } = compileRuleRegex(rule.pattern, rule.ignoreCase);
    if (error || !regex) {
      return {
        rule,
        matched: false,
        matchText: null,
        isWinner: false,
        error,
      };
    }
    const execResult = sampleText ? regex.exec(sampleText) : null;
    const matched = Boolean(execResult);
    const isWinner = matched && rule.enabled && !winnerFound;
    if (isWinner) {
      winnerFound = true;
    }
    return {
      rule,
      matched,
      matchText: execResult ? execResult[0] : null,
      isWinner,
      error: null,
    };
  });
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function listAvailableDates(buckets: Readonly<Record<string, AwBucket>>): string[] {
  const dates = new Set<string>();
  for (const bucket of Object.values(buckets)) {
    for (const event of bucket.events) {
      if (event.timestamp) {
        dates.add(toLocalDateKey(event.timestamp));
      }
    }
  }
  return [...dates].sort((a, b) => b.localeCompare(a));
}

export function getClassifiedEventsForDate(
  buckets: Readonly<Record<string, AwBucket>>,
  rules: readonly CategoryRule[],
  dateKey?: string,
): ClassifiedTimelineEvent[] {
  const items: ClassifiedTimelineEvent[] = [];

  for (const bucket of Object.values(buckets)) {
    for (const event of bucket.events) {
      if (dateKey && toLocalDateKey(event.timestamp) !== dateKey) continue;
      const startMs = Date.parse(event.timestamp);
      if (Number.isNaN(startMs)) continue;
      const duration = Math.max(0, Number(event.duration) || 0);
      const endMs = startMs + duration * 1000;

      const classification: CategoryClassification =
        bucket.type === 'afkstatus'
          ? {
              ruleId: null,
              categoryPath: event.data.status === 'afk' ? 'AFK' : 'Active',
              color: event.data.status === 'afk' ? '#64748b' : '#10b981',
              isDeepFocus: false,
            }
          : classifyEvent(event, rules);

      items.push({
        bucketId: bucket.id,
        bucketType: bucket.type,
        event,
        startMs,
        endMs,
        classification,
      });
    }
  }

  return items.sort((a, b) => a.startMs - b.startMs);
}

/**
 * Computes full ActivityWatch Day Analytics across local buckets using live Category Rules.
 * Primary active duration comes from `currentwindow` events + non-overlapping `focus.session`
 * additions (or `web.tab.current` if no window bucket events exist).
 */
export function computeDayAnalytics(
  buckets: Readonly<Record<string, AwBucket>>,
  rules: readonly CategoryRule[],
  dateKey: string,
): DayAnalytics {
  const classified = getClassifiedEventsForDate(buckets, rules, dateKey);

  const windowEvents = classified.filter((c) => c.bucketType === 'currentwindow');
  const afkEvents = classified.filter((c) => c.bucketType === 'afkstatus');
  const webEvents = classified.filter((c) => c.bucketType === 'web.tab.current');
  const focusEvents = classified.filter((c) => c.bucketType === 'focus.session');

  // Primary activity events: window events + manually logged focus sessions (fallback to web if window empty)
  const primaryEvents =
    windowEvents.length > 0 || focusEvents.length > 0
      ? [...windowEvents, ...focusEvents].sort((a, b) => a.startMs - b.startMs)
      : [...webEvents].sort((a, b) => a.startMs - b.startMs);

  let activeSeconds = 0;
  let deepFocusSeconds = 0;
  let afkSeconds = 0;

  for (const afk of afkEvents) {
    if (afk.event.data.status === 'afk') {
      afkSeconds += Math.max(0, afk.event.duration);
    }
  }

  const categoryTotals = new Map<
    string,
    {
      id: string;
      path: string;
      color: string;
      seconds: number;
      eventCount: number;
      isDeepFocus: boolean;
    }
  >();

  const hourlyAcc = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    activeSeconds: 0,
    deepFocusSeconds: 0,
    byCategory: new Map<string, { seconds: number; color: string }>(),
  }));

  let contextSwitches = 0;
  let prevCategoryPath: string | null = null;
  let currentStreak = 0;
  let longestFocusStreakSeconds = 0;

  for (const item of primaryEvents) {
    const dur = Math.max(0, item.event.duration);
    if (dur <= 0) continue;

    activeSeconds += dur;
    const isDeep = item.classification.isDeepFocus || item.bucketType === 'focus.session';
    if (isDeep) {
      deepFocusSeconds += dur;
      currentStreak += dur;
      if (currentStreak > longestFocusStreakSeconds) {
        longestFocusStreakSeconds = currentStreak;
      }
    } else {
      currentStreak = 0;
    }

    if (prevCategoryPath !== null && prevCategoryPath !== item.classification.categoryPath) {
      contextSwitches += 1;
    }
    prevCategoryPath = item.classification.categoryPath;

    const key = item.classification.ruleId ?? UNCATEGORIZED_ID;
    const existing = categoryTotals.get(key);
    if (existing) {
      existing.seconds += dur;
      existing.eventCount += 1;
    } else {
      categoryTotals.set(key, {
        id: key,
        path: item.classification.categoryPath,
        color: item.classification.color,
        seconds: dur,
        eventCount: 1,
        isDeepFocus: isDeep,
      });
    }

    // Distribute event duration accurately across local clock hours
    let cursorMs = item.startMs;
    const endMs = item.endMs;
    while (cursorMs < endMs) {
      const cursorDate = new Date(cursorMs);
      const hour = cursorDate.getHours();
      const nextHourDate = new Date(cursorDate);
      nextHourDate.setMinutes(0, 0, 0);
      nextHourDate.setHours(hour + 1);
      const sliceEndMs = Math.min(endMs, nextHourDate.getTime());
      const sliceSec = Math.max(0, (sliceEndMs - cursorMs) / 1000);
      if (sliceSec <= 0) break;

      const slot = hourlyAcc[hour];
      if (slot) {
        slot.activeSeconds += sliceSec;
        if (isDeep) slot.deepFocusSeconds += sliceSec;
        const catEntry = slot.byCategory.get(item.classification.categoryPath);
        if (catEntry) {
          catEntry.seconds += sliceSec;
        } else {
          slot.byCategory.set(item.classification.categoryPath, {
            seconds: sliceSec,
            color: item.classification.color,
          });
        }
      }
      cursorMs = sliceEndMs;
    }
  }

  const categoryBreakdown: CategoryBreakdownItem[] = [...categoryTotals.values()]
    .sort((a, b) => b.seconds - a.seconds)
    .map((entry) => ({
      id: entry.id,
      path: entry.path,
      color: entry.color,
      seconds: Math.round(entry.seconds),
      percent:
        activeSeconds > 0 ? Math.round((entry.seconds / activeSeconds) * 1000) / 10 : 0,
      eventCount: entry.eventCount,
      isDeepFocus: entry.isDeepFocus,
    }));

  const hourlyBuckets: HourlyActivityBucket[] = hourlyAcc.map((slot) => {
    let dominantCategory = 'Idle';
    let dominantColor = '#334155';
    let bestSec = 0;
    for (const [catPath, info] of slot.byCategory.entries()) {
      if (info.seconds > bestSec) {
        bestSec = info.seconds;
        dominantCategory = catPath;
        dominantColor = info.color;
      }
    }
    return {
      hour: slot.hour,
      activeSeconds: Math.round(slot.activeSeconds),
      deepFocusSeconds: Math.round(slot.deepFocusSeconds),
      dominantColor,
      dominantCategory,
    };
  });

  // Deep Focus Score (0..100): 75% weight on deep-focus share + 25% weight on sustained streak (>= 45m) minus high-churn penalty
  let deepFocusScore = 0;
  if (activeSeconds > 0) {
    const deepShare = Math.min(1, deepFocusSeconds / activeSeconds);
    const streakFactor = Math.min(1, longestFocusStreakSeconds / (45 * 60));
    const switchesPerHour = contextSwitches / Math.max(1, activeSeconds / 3600);
    const churnPenalty = Math.max(0, Math.min(15, (switchesPerHour - 6) * 1.5));
    deepFocusScore = Math.max(
      0,
      Math.min(100, Math.round(deepShare * 75 + streakFactor * 25 - churnPenalty)),
    );
  }

  return {
    date: dateKey,
    activeSeconds: Math.round(activeSeconds),
    afkSeconds: Math.round(afkSeconds),
    deepFocusSeconds: Math.round(deepFocusSeconds),
    deepFocusScore,
    contextSwitches,
    longestFocusStreakSeconds: Math.round(longestFocusStreakSeconds),
    topCategory: categoryBreakdown[0] ?? null,
    categoryBreakdown,
    hourlyBuckets,
    windowEventCount: windowEvents.length,
    webEventCount: webEvents.length,
    focusSessionCount: focusEvents.length,
    totalEventCount: classified.length,
  };
}

export function formatDurationShort(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  return `${remSec}s`;
}

export function formatClockTimer(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(rem).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatTimeOfDay(isoOrMs: string | number): string {
  const date = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return '--:--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * Computes per-rule live matched seconds and event counts across all non-AFK events on a date.
 */
export function computeRuleMatchStats(
  buckets: Readonly<Record<string, AwBucket>>,
  rules: readonly CategoryRule[],
  dateKey?: string,
): Record<string, { readonly seconds: number; readonly eventCount: number }> {
  const stats: Record<string, { seconds: number; eventCount: number }> = {};
  for (const rule of rules) {
    stats[rule.id] = { seconds: 0, eventCount: 0 };
  }

  const classified = getClassifiedEventsForDate(buckets, rules, dateKey);
  for (const item of classified) {
    if (item.bucketType === 'afkstatus') continue;
    const ruleId = item.classification.ruleId;
    if (ruleId && stats[ruleId]) {
      stats[ruleId].seconds += Math.max(0, Math.round(item.event.duration));
      stats[ruleId].eventCount += 1;
    }
  }
  return stats;
}
