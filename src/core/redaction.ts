import {
  formatCategoryPath,
  formatDurationShort,
  getClassifiedEventsForDate,
} from './classifier';
import type {
  ActivityWatchState,
  AwBucket,
  AwEvent,
  DayAnalytics,
  RedactionSettings,
} from './types';

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gu;
const URL_WITH_PATH_OR_QUERY_RE =
  /\b(https?:\/\/[A-Za-z0-9.-]+(?::\d+)?)(\/[^\s"'<>]*|\?[^\s"'<>]*)/giu;
const SECRET_TOKEN_RE =
  /\b(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:token|secret|apikey|api_key|bearer|passwd|password)[=:\s]+[A-Za-z0-9._-]{6,}|\d{3}-\d{2}-\d{4}|\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4})\b/giu;

export const DEFAULT_REDACTION_SETTINGS: RedactionSettings = {
  enabled: true,
  redactEmails: true,
  redactUrls: true,
  redactTokensAndKeys: true,
  customPatterns: ['confidential', 'payroll', 'invoice-draft'],
};

export interface RedactionResult {
  readonly text: string;
  readonly redactionsCount: number;
}

export function redactText(
  input: string,
  settings: RedactionSettings,
): RedactionResult {
  if (!settings.enabled || !input) {
    return { text: input, redactionsCount: 0 };
  }

  let text = input;
  let redactionsCount = 0;

  if (settings.redactTokensAndKeys) {
    text = text.replace(SECRET_TOKEN_RE, () => {
      redactionsCount += 1;
      return '[REDACTED_SECRET]';
    });
  }

  if (settings.redactEmails) {
    text = text.replace(EMAIL_RE, () => {
      redactionsCount += 1;
      return '[REDACTED_EMAIL]';
    });
  }

  if (settings.redactUrls) {
    text = text.replace(URL_WITH_PATH_OR_QUERY_RE, (_match, origin: string) => {
      redactionsCount += 1;
      return `${origin}/[REDACTED_PATH]`;
    });
  }

  for (const rawPattern of settings.customPatterns) {
    const trimmed = rawPattern.trim();
    if (!trimmed) continue;
    try {
      const re = new RegExp(trimmed, 'giu');
      text = text.replace(re, () => {
        redactionsCount += 1;
        return '[REDACTED_CUSTOM]';
      });
    } catch {
      // Ignore invalid user regex safely; UI validates before saving.
    }
  }

  return { text, redactionsCount };
}

export function redactEvent(
  event: AwEvent,
  settings: RedactionSettings,
): { readonly event: AwEvent; readonly redactionsCount: number } {
  if (!settings.enabled) {
    return { event, redactionsCount: 0 };
  }

  let redactionsCount = 0;
  const nextData: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(event.data)) {
    if (typeof value === 'string') {
      const result = redactText(value, settings);
      nextData[key] = result.text;
      redactionsCount += result.redactionsCount;
    } else {
      nextData[key] = value;
    }
  }

  return {
    event: redactionsCount > 0 ? { ...event, data: nextData } : event,
    redactionsCount,
  };
}

export function redactBuckets(
  buckets: Readonly<Record<string, AwBucket>>,
  settings: RedactionSettings,
): {
  readonly buckets: Record<string, AwBucket>;
  readonly totalRedactions: number;
} {
  let totalRedactions = 0;
  const nextBuckets: Record<string, AwBucket> = {};

  for (const [bucketId, bucket] of Object.entries(buckets)) {
    const nextEvents = bucket.events.map((event) => {
      const res = redactEvent(event, settings);
      totalRedactions += res.redactionsCount;
      return res.event;
    });
    nextBuckets[bucketId] = {
      ...bucket,
      events: nextEvents,
    };
  }

  return { buckets: nextBuckets, totalRedactions };
}

export function countBucketRedactions(
  buckets: Readonly<Record<string, AwBucket>>,
  settings: RedactionSettings,
): number {
  return redactBuckets(buckets, settings).totalRedactions;
}

export interface PrivacySafeCoachContext {
  readonly privacyContract: 'LOCAL_ONLY_REDACTED_AGGREGATES';
  readonly date: string;
  readonly activeTime: string;
  readonly deepFocusTime: string;
  readonly afkTime: string;
  readonly deepFocusScore: number;
  readonly contextSwitches: number;
  readonly longestFocusStreak: string;
  readonly categories: readonly {
    readonly path: string;
    readonly duration: string;
    readonly percent: number;
    readonly deepFocus: boolean;
  }[];
  readonly topApps: readonly {
    readonly app: string;
    readonly duration: string;
    readonly category: string;
  }[];
  readonly uncategorizedSamples: readonly string[];
  readonly existingRules: readonly {
    readonly path: string;
    readonly pattern: string;
  }[];
  readonly redactionsApplied: number;
}

/**
 * Builds a compact, strictly redacted activity digest safe for on-device small models.
 * Always enforces PII redaction even if the user paused preview redaction, so sensitive
 * emails, URL query strings, tokens, and custom private patterns never reach AI prompts.
 */
export function buildPrivacySafeCoachContext(
  state: ActivityWatchState,
  analytics: DayAnalytics,
): PrivacySafeCoachContext {
  const strictSettings: RedactionSettings = {
    enabled: true,
    redactEmails: true,
    redactUrls: true,
    redactTokensAndKeys: true,
    customPatterns: state.redaction.customPatterns,
  };

  const { buckets: safeBuckets, totalRedactions } = redactBuckets(
    state.buckets,
    strictSettings,
  );
  const classified = getClassifiedEventsForDate(
    safeBuckets,
    state.rules,
    analytics.date,
  );

  const appTotals = new Map<string, { seconds: number; category: string }>();
  const uncategorizedSet = new Set<string>();

  for (const item of classified) {
    if (item.bucketType === 'afkstatus') continue;
    const rawApp =
      typeof item.event.data.app === 'string' && item.event.data.app.trim()
        ? item.event.data.app.trim()
        : item.bucketType === 'web.tab.current'
          ? 'Browser'
          : 'Focus Timer';
    const appName = redactText(rawApp, strictSettings).text;
    const prev = appTotals.get(appName);
    if (prev) {
      prev.seconds += item.event.duration;
    } else {
      appTotals.set(appName, {
        seconds: item.event.duration,
        category: item.classification.categoryPath,
      });
    }

    if (item.classification.ruleId === null) {
      const sampleLabel =
        typeof item.event.data.app === 'string'
          ? item.event.data.app
          : typeof item.event.data.title === 'string'
            ? item.event.data.title.slice(0, 48)
            : '';
      if (sampleLabel.trim()) {
        uncategorizedSet.add(redactText(sampleLabel.trim(), strictSettings).text);
      }
    }
  }

  const topApps = [...appTotals.entries()]
    .sort((a, b) => b[1].seconds - a[1].seconds)
    .slice(0, 6)
    .map(([app, info]) => ({
      app,
      duration: formatDurationShort(info.seconds),
      category: info.category,
    }));

  return {
    privacyContract: 'LOCAL_ONLY_REDACTED_AGGREGATES',
    date: analytics.date,
    activeTime: formatDurationShort(analytics.activeSeconds),
    deepFocusTime: formatDurationShort(analytics.deepFocusSeconds),
    afkTime: formatDurationShort(analytics.afkSeconds),
    deepFocusScore: analytics.deepFocusScore,
    contextSwitches: analytics.contextSwitches,
    longestFocusStreak: formatDurationShort(analytics.longestFocusStreakSeconds),
    categories: analytics.categoryBreakdown.slice(0, 8).map((c) => ({
      path: c.path,
      duration: formatDurationShort(c.seconds),
      percent: c.percent,
      deepFocus: c.isDeepFocus,
    })),
    topApps,
    uncategorizedSamples: [...uncategorizedSet].slice(0, 5),
    existingRules: state.rules
      .filter((r) => r.enabled)
      .slice(0, 10)
      .map((r) => ({
        path: formatCategoryPath(r.name),
        pattern: r.pattern.slice(0, 80),
      })),
    redactionsApplied: totalRedactions,
  };
}
