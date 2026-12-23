import { DEFAULT_AW_SERVER_URL } from './aw-client';
import { toLocalDateKey } from './classifier';
import { DEFAULT_REDACTION_SETTINGS } from './redaction';
import {
  AFK_BUCKET_ID,
  FOCUS_BUCKET_ID,
  WEB_BUCKET_ID,
  WINDOW_BUCKET_ID,
  type ActivityWatchState,
  type AwBucket,
  type AwEvent,
  type CategoryRule,
} from './types';

export const DEFAULT_CATEGORY_RULES: readonly CategoryRule[] = [
  {
    id: 'rule-work-coding',
    name: ['Work', 'Coding'],
    pattern:
      'VS Code|Visual Studio Code|Ghostty|Terminal|iTerm|nvim|GitHub|localhost|cargo|vitest|TypeScript|Rust',
    ignoreCase: true,
    color: '#0d9488',
    priority: 90,
    isDeepFocus: true,
    enabled: true,
  },
  {
    id: 'rule-work-writing',
    name: ['Work', 'Writing & Docs'],
    pattern: 'Obsidian|Notion|Markdown|RFC|MDN|Documentation|README|LibreOffice|Spec',
    ignoreCase: true,
    color: '#6366f1',
    priority: 80,
    isDeepFocus: true,
    enabled: true,
  },
  {
    id: 'rule-work-design',
    name: ['Work', 'Design'],
    pattern: 'Figma|Penpot|Inkscape|SVG|Wireframe|Storyboard',
    ignoreCase: true,
    color: '#ec4899',
    priority: 75,
    isDeepFocus: true,
    enabled: true,
  },
  {
    id: 'rule-communication',
    name: ['Communication'],
    pattern: 'Slack|Zulip|Discord|Teams|Zoom|Meet|Thunderbird|Mail|Email|Standup',
    ignoreCase: true,
    color: '#f59e0b',
    priority: 70,
    isDeepFocus: false,
    enabled: true,
  },
  {
    id: 'rule-research',
    name: ['Research & Learning'],
    pattern: 'Wikipedia|Stack Overflow|arXiv|Hacker News|DevDocs|Tutorial|Docs',
    ignoreCase: true,
    color: '#0ea5e9',
    priority: 60,
    isDeepFocus: true,
    enabled: true,
  },
  {
    id: 'rule-media',
    name: ['Media & Breaks'],
    pattern: 'YouTube|Spotify|VLC|Reddit|Twitch|Podcast|Music|News',
    ignoreCase: true,
    color: '#f43f5e',
    priority: 50,
    isDeepFocus: false,
    enabled: true,
  },
  {
    id: 'rule-system',
    name: ['System & Utilities'],
    pattern: 'Finder|Explorer|Settings|ActivityWatch|Calendar|Monitor',
    ignoreCase: true,
    color: '#64748b',
    priority: 30,
    isDeepFocus: false,
    enabled: true,
  },
];

function atLocalTime(baseDate: Date, hour: number, minute: number): string {
  const d = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    hour,
    minute,
    0,
    0,
  );
  return d.toISOString();
}

/**
 * Creates a clean, honest disconnected initial workspace with ZERO fake activity events.
 * Real activity data arrives ONLY from connecting to a live local `aw-server`,
 * importing an authentic `aw-buckets-export.json` file, explicitly clicking
 * "Import Isolated Sample Export (JSON)", or manually logging local focus blocks.
 */
export function createEmptyWorkspaceState(
  referenceDate: Date = new Date(),
): ActivityWatchState {
  return {
    buckets: {},
    rules: DEFAULT_CATEGORY_RULES.map((rule) => ({ ...rule, name: [...rule.name] })),
    redaction: {
      ...DEFAULT_REDACTION_SETTINGS,
      customPatterns: [...DEFAULT_REDACTION_SETTINGS.customPatterns],
    },
    selectedDate: toLocalDateKey(referenceDate),
    focusTimer: {
      running: false,
      startedAt: null,
      elapsedSeconds: 0,
      label: 'Deep Focus Block',
      appTag: 'VS Code',
    },
    dataSource: 'disconnected',
    serverUrl: DEFAULT_AW_SERVER_URL,
    allowPrivateHost: false,
  };
}

/**
 * Explicitly labeled synthetic isolated sample export (`aw-buckets-export.json` format).
 * NEVER auto-loaded on startup; only imported when the user explicitly clicks
 * "Import Isolated Sample Export (JSON)" or used in isolated unit tests.
 */
export function createIsolatedSampleBuckets(
  referenceDate: Date = new Date(),
): Record<string, AwBucket> {
  const created = atLocalTime(referenceDate, 8, 0);

  const windowEvents: AwEvent[] = [
    {
      id: 'sample-win-01',
      timestamp: atLocalTime(referenceDate, 8, 35),
      duration: 21 * 60,
      data: {
        app: 'Thunderbird',
        title: '[Isolated Sample] Inbox — invoice-draft-alice@example.test · Morning Triage',
      },
    },
    {
      id: 'sample-win-02',
      timestamp: atLocalTime(referenceDate, 8, 56),
      duration: 64 * 60,
      data: {
        app: 'VS Code',
        title: '[Isolated Sample] classifier.ts — activitywatch-companion (TypeScript)',
      },
    },
    {
      id: 'sample-win-03',
      timestamp: atLocalTime(referenceDate, 10, 0),
      duration: 28 * 60,
      data: {
        app: 'Ghostty Terminal',
        title: '[Isolated Sample] vitest run — aw-server protocol tests',
      },
    },
    {
      id: 'sample-win-04',
      timestamp: atLocalTime(referenceDate, 10, 28),
      duration: 18 * 60,
      data: {
        app: 'Zulip',
        title: '[Isolated Sample] #engineering-standup — Daily Sync',
      },
    },
    {
      id: 'sample-win-05',
      timestamp: atLocalTime(referenceDate, 10, 52),
      duration: 54 * 60,
      data: {
        app: 'Obsidian',
        title: '[Isolated Sample] Privacy Architecture RFC.md',
      },
    },
    {
      id: 'sample-win-06',
      timestamp: atLocalTime(referenceDate, 13, 16),
      duration: 72 * 60,
      data: {
        app: 'VS Code',
        title: '[Isolated Sample] aw-client.ts — ActivityWatch REST client',
      },
    },
    {
      id: 'sample-win-07',
      timestamp: atLocalTime(referenceDate, 17, 0),
      duration: 17 * 60,
      data: {
        app: 'LedgerApp',
        title: '[Isolated Sample] Personal Budget Scratchpad (Uncategorized)',
      },
    },
  ];

  const afkEvents: AwEvent[] = [
    {
      id: 'sample-afk-01',
      timestamp: atLocalTime(referenceDate, 8, 35),
      duration: 127 * 60,
      data: { status: 'not-afk' },
    },
    {
      id: 'sample-afk-02',
      timestamp: atLocalTime(referenceDate, 10, 42),
      duration: 10 * 60,
      data: { status: 'afk' },
    },
    {
      id: 'sample-afk-03',
      timestamp: atLocalTime(referenceDate, 10, 52),
      duration: 76 * 60,
      data: { status: 'not-afk' },
    },
    {
      id: 'sample-afk-04',
      timestamp: atLocalTime(referenceDate, 12, 8),
      duration: 47 * 60,
      data: { status: 'afk' },
    },
    {
      id: 'sample-afk-05',
      timestamp: atLocalTime(referenceDate, 12, 55),
      duration: 165 * 60,
      data: { status: 'not-afk' },
    },
  ];

  const webEvents: AwEvent[] = [
    {
      id: 'sample-web-01',
      timestamp: atLocalTime(referenceDate, 9, 15),
      duration: 24 * 60,
      data: {
        app: 'Chrome',
        title: '[Isolated Sample] RegExp — MDN Web Docs',
        url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions',
      },
    },
    {
      id: 'sample-web-02',
      timestamp: atLocalTime(referenceDate, 9, 45),
      duration: 18 * 60,
      data: {
        app: 'Chrome',
        title: '[Isolated Sample] ActivityWatch/activitywatch — Authorization: Bearer sampleAuthSecret999',
        url: 'https://github.com/ActivityWatch/activitywatch/pull/1632?token=sk-demoSecretToken9821',
      },
    },
    {
      id: 'sample-web-03',
      timestamp: atLocalTime(referenceDate, 11, 5),
      duration: 22 * 60,
      data: {
        app: 'Chrome',
        title: '[Isolated Sample] Confidential Q2 Architecture RFC',
        url: 'https://docs.example.test/confidential/rfc-42?session=abc123xyz',
      },
    },
  ];

  const focusEvents: AwEvent[] = [
    {
      id: 'sample-focus-01',
      timestamp: atLocalTime(referenceDate, 9, 0),
      duration: 50 * 60,
      data: {
        app: 'Focus Timer',
        label: '[Isolated Sample] Deep Coding Sprint',
        title: 'VS Code · [Isolated Sample] Deep Coding Sprint',
      },
    },
  ];

  return {
    [WINDOW_BUCKET_ID]: {
      id: WINDOW_BUCKET_ID,
      type: 'currentwindow',
      client: 'aw-isolated-sample-export',
      hostname: 'isolated-sample-fixture',
      created,
      events: windowEvents,
    },
    [AFK_BUCKET_ID]: {
      id: AFK_BUCKET_ID,
      type: 'afkstatus',
      client: 'aw-isolated-sample-export',
      hostname: 'isolated-sample-fixture',
      created,
      events: afkEvents,
    },
    [WEB_BUCKET_ID]: {
      id: WEB_BUCKET_ID,
      type: 'web.tab.current',
      client: 'aw-isolated-sample-export',
      hostname: 'isolated-sample-fixture',
      created,
      events: webEvents,
    },
    [FOCUS_BUCKET_ID]: {
      id: FOCUS_BUCKET_ID,
      type: 'focus.session',
      client: 'aw-isolated-sample-export',
      hostname: 'isolated-sample-fixture',
      created,
      events: focusEvents,
    },
  };
}

export function createIsolatedSampleExportJson(referenceDate: Date = new Date()): string {
  return JSON.stringify(
    {
      buckets: createIsolatedSampleBuckets(referenceDate),
    },
    null,
    2,
  );
}

/**
 * Used ONLY in isolated unit tests that need a synthetic populated state fixture.
 * Production boot uses `createEmptyWorkspaceState()`.
 */
export function createIsolatedSampleState(
  referenceDate: Date = new Date(),
): ActivityWatchState {
  return {
    ...createEmptyWorkspaceState(referenceDate),
    buckets: createIsolatedSampleBuckets(referenceDate),
    dataSource: 'isolated-sample-export',
  };
}
