import { describe, expect, it } from 'vitest';
import {
  classifyEvent,
  compileRuleRegex,
  computeDayAnalytics,
  computeRuleMatchStats,
  formatCategoryPath,
  parseCategoryPath,
  testRulesAgainstText,
} from './classifier';
import { createIsolatedSampleState, DEFAULT_CATEGORY_RULES } from './seed';
import {
  AFK_BUCKET_ID,
  UNCATEGORIZED_PATH,
  WINDOW_BUCKET_ID,
  type AwBucket,
  type AwEvent,
  type CategoryRule,
} from './types';

describe('ActivityWatch RegExp Category Classifier & Analytics', () => {
  it('compiles valid regexes and fails safely on invalid regex syntax', () => {
    const ok = compileRuleRegex('VS Code|Ghostty', true);
    expect(ok.error).toBeNull();
    expect(ok.regex?.test('vs code — main.ts')).toBe(true);

    const empty = compileRuleRegex('   ', true);
    expect(empty.regex).toBeNull();
    expect(empty.error).toBeTruthy();

    const invalid = compileRuleRegex('[unclosed(', true);
    expect(invalid.regex).toBeNull();
    expect(invalid.error).toBeTruthy();
  });

  it('parses and formats hierarchical category paths', () => {
    expect(parseCategoryPath('Work > Coding > Rust')).toEqual([
      'Work',
      'Coding',
      'Rust',
    ]);
    expect(formatCategoryPath(['Work', 'Writing & Docs'])).toBe(
      'Work > Writing & Docs',
    );
    expect(formatCategoryPath([])).toBe(UNCATEGORIZED_PATH);
  });

  it('classifies events by priority precedence and skips disabled rules', () => {
    const event: AwEvent = {
      id: 'ev-1',
      timestamp: '2026-05-10T09:00:00.000Z',
      duration: 1800,
      data: {
        app: 'Firefox',
        title: 'GitHub PR — YouTube player bugfix',
      },
    };

    const rules: CategoryRule[] = [
      {
        id: 'media',
        name: ['Media'],
        pattern: 'YouTube',
        ignoreCase: true,
        color: '#f43f5e',
        priority: 50,
        isDeepFocus: false,
        enabled: true,
      },
      {
        id: 'coding',
        name: ['Work', 'Coding'],
        pattern: 'GitHub',
        ignoreCase: true,
        color: '#0d9488',
        priority: 90,
        isDeepFocus: true,
        enabled: true,
      },
    ];

    const first = classifyEvent(event, rules);
    expect(first.categoryPath).toBe('Work > Coding');
    expect(first.isDeepFocus).toBe(true);

    // Disabling the higher-priority rule falls back to Media
    const disabledCoding = rules.map((r) =>
      r.id === 'coding' ? { ...r, enabled: false } : r,
    );
    const second = classifyEvent(event, disabledCoding);
    expect(second.categoryPath).toBe('Media');
    expect(second.isDeepFocus).toBe(false);
  });

  it('identifies winner and regex match text in testRulesAgainstText', () => {
    const results = testRulesAgainstText(
      'VS Code · classifier.ts — TypeScript',
      DEFAULT_CATEGORY_RULES,
    );
    const winner = results.find((r) => r.isWinner);
    expect(winner?.rule.id).toBe('rule-work-coding');
    expect(winner?.matched).toBe(true);
    expect(winner?.matchText).toBe('VS Code');

    const uncategorized = testRulesAgainstText(
      'LedgerApp · Monthly Budget',
      DEFAULT_CATEGORY_RULES,
    );
    expect(uncategorized.some((r) => r.isWinner)).toBe(false);
  });

  it('computes active time, AFK time, deep focus score, streak, and cross-hour heatmap splits accurately', () => {
    const d = new Date(2026, 4, 10, 9, 30, 0, 0); // local 09:30
    const dateKey = '2026-05-10';
    const buckets: Record<string, AwBucket> = {
      [WINDOW_BUCKET_ID]: {
        id: WINDOW_BUCKET_ID,
        type: 'currentwindow',
        client: 'aw-watcher-window',
        hostname: 'test-host',
        created: d.toISOString(),
        events: [
          {
            id: 'w1',
            timestamp: new Date(2026, 4, 10, 9, 30, 0, 0).toISOString(),
            duration: 3600, // 09:30 -> 10:30 (splits 30m in hour 9 and 30m in hour 10)
            data: { app: 'VS Code', title: 'engine.ts' },
          },
          {
            id: 'w2',
            timestamp: new Date(2026, 4, 10, 10, 30, 0, 0).toISOString(),
            duration: 1200, // 20m Communication
            data: { app: 'Slack', title: '#general' },
          },
        ],
      },
      [AFK_BUCKET_ID]: {
        id: AFK_BUCKET_ID,
        type: 'afkstatus',
        client: 'aw-watcher-afk',
        hostname: 'test-host',
        created: d.toISOString(),
        events: [
          {
            id: 'a1',
            timestamp: new Date(2026, 4, 10, 11, 0, 0, 0).toISOString(),
            duration: 900,
            data: { status: 'afk' },
          },
        ],
      },
    };

    const analytics = computeDayAnalytics(buckets, DEFAULT_CATEGORY_RULES, dateKey);
    expect(analytics.activeSeconds).toBe(4800);
    expect(analytics.deepFocusSeconds).toBe(3600);
    expect(analytics.afkSeconds).toBe(900);
    expect(analytics.contextSwitches).toBe(1);
    expect(analytics.longestFocusStreakSeconds).toBe(3600);
    expect(analytics.deepFocusScore).toBeGreaterThanOrEqual(80);
    expect(analytics.topCategory?.path).toBe('Work > Coding');
    expect(analytics.hourlyBuckets[9].activeSeconds).toBe(1800);
    expect(analytics.hourlyBuckets[10].activeSeconds).toBe(3000);
    expect(analytics.hourlyBuckets[10].deepFocusSeconds).toBe(1800);
  });

  it('reclassifies isolated sample events live when a new rule matches previously uncategorized LedgerApp', () => {
    const seed = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    const before = computeDayAnalytics(seed.buckets, seed.rules, seed.selectedDate);
    expect(
      before.categoryBreakdown.some((c) => c.path === UNCATEGORIZED_PATH),
    ).toBe(true);

    const financeRule: CategoryRule = {
      id: 'rule-finance',
      name: ['Personal', 'Finance'],
      pattern: 'LedgerApp|Budget',
      ignoreCase: true,
      color: '#10b981',
      priority: 85,
      isDeepFocus: true,
      enabled: true,
    };
    const nextRules = [...seed.rules, financeRule];
    const after = computeDayAnalytics(seed.buckets, nextRules, seed.selectedDate);
    expect(
      after.categoryBreakdown.some((c) => c.path === 'Personal > Finance'),
    ).toBe(true);

    const stats = computeRuleMatchStats(seed.buckets, nextRules, seed.selectedDate);
    expect(stats['rule-finance'].eventCount).toBe(1);
    expect(stats['rule-finance'].seconds).toBe(17 * 60);
  });
});
