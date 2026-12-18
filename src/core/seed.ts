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

export function createSeedState(referenceDate: Date = new Date()): ActivityWatchState {
  const created = atLocalTime(referenceDate, 8, 0);
  const selectedDate = toLocalDateKey(referenceDate);

  const windowEvents: AwEvent[] = [
    {
      id: 'win-01',
      timestamp: atLocalTime(referenceDate, 8, 35),
      duration: 21 * 60,
      data: {
        app: 'Thunderbird',
        title: 'Inbox — invoice-draft-alice@example.test · Morning Triage',
      },
    },
    {
      id: 'win-02',
      timestamp: atLocalTime(referenceDate, 8, 56),
      duration: 64 * 60,
      data: {
        app: 'VS Code',
        title: 'classifier.ts — activitywatch-local-studio (TypeScript)',
      },
    },
    {
      id: 'win-03',
      timestamp: atLocalTime(referenceDate, 10, 0),
      duration: 28 * 60,
      data: {
        app: 'Ghostty Terminal',
        title: 'vitest run — local regex benchmark & cargo test',
      },
    },
    {
      id: 'win-04',
      timestamp: atLocalTime(referenceDate, 10, 28),
      duration: 18 * 60,
      data: {
        app: 'Zulip',
        title: '#engineering-standup — Daily Sync & PR Reviews',
      },
    },
    {
      id: 'win-05',
      timestamp: atLocalTime(referenceDate, 10, 52),
      duration: 54 * 60,
      data: {
        app: 'Obsidian',
        title: 'Privacy Architecture RFC.md — Local Vault Notes',
      },
    },
    {
      id: 'win-06',
      timestamp: atLocalTime(referenceDate, 11, 46),
      duration: 22 * 60,
      data: {
        app: 'Penpot',
        title: 'Timeline Scrubber SVG Wireframe — Design System',
      },
    },
    {
      id: 'win-07',
      timestamp: atLocalTime(referenceDate, 12, 55),
      duration: 19 * 60,
      data: {
        app: 'Firefox',
        title: 'YouTube — Local-First Software Systems Talk',
      },
    },
    {
      id: 'win-08',
      timestamp: atLocalTime(referenceDate, 13, 16),
      duration: 72 * 60,
      data: {
        app: 'VS Code',
        title: 'TimelineScrubber.tsx — activitywatch-local-studio',
      },
    },
    {
      id: 'win-09',
      timestamp: atLocalTime(referenceDate, 14, 28),
      duration: 16 * 60,
      data: {
        app: 'Slack',
        title: 'product-review — Q2 milestone check-in',
      },
    },
    {
      id: 'win-10',
      timestamp: atLocalTime(referenceDate, 14, 50),
      duration: 48 * 60,
      data: {
        app: 'Obsidian',
        title: 'Release Notes & User Guide Spec.md',
      },
    },
    {
      id: 'win-11',
      timestamp: atLocalTime(referenceDate, 15, 42),
      duration: 14 * 60,
      data: {
        app: 'Spotify',
        title: 'Ambient Focus Playlist — Music',
      },
    },
    {
      id: 'win-12',
      timestamp: atLocalTime(referenceDate, 15, 58),
      duration: 58 * 60,
      data: {
        app: 'VS Code',
        title: 'redaction.ts — PII Filter & Bucket Portability',
      },
    },
    {
      id: 'win-13',
      timestamp: atLocalTime(referenceDate, 17, 0),
      duration: 17 * 60,
      data: {
        app: 'LedgerApp',
        title: 'Personal Monthly Budget Scratchpad (Uncategorized Demo)',
      },
    },
    {
      id: 'win-14',
      timestamp: atLocalTime(referenceDate, 17, 20),
      duration: 24 * 60,
      data: {
        app: 'ActivityWatch',
        title: 'Daily Focus Retrospective & Bucket Verification',
      },
    },
  ];

  const afkEvents: AwEvent[] = [
    {
      id: 'afk-01',
      timestamp: atLocalTime(referenceDate, 8, 35),
      duration: 127 * 60,
      data: { status: 'not-afk' },
    },
    {
      id: 'afk-02',
      timestamp: atLocalTime(referenceDate, 10, 42),
      duration: 10 * 60,
      data: { status: 'afk' },
    },
    {
      id: 'afk-03',
      timestamp: atLocalTime(referenceDate, 10, 52),
      duration: 76 * 60,
      data: { status: 'not-afk' },
    },
    {
      id: 'afk-04',
      timestamp: atLocalTime(referenceDate, 12, 8),
      duration: 47 * 60,
      data: { status: 'afk' },
    },
    {
      id: 'afk-05',
      timestamp: atLocalTime(referenceDate, 12, 55),
      duration: 165 * 60,
      data: { status: 'not-afk' },
    },
    {
      id: 'afk-06',
      timestamp: atLocalTime(referenceDate, 15, 40),
      duration: 18 * 60,
      data: { status: 'afk' },
    },
    {
      id: 'afk-07',
      timestamp: atLocalTime(referenceDate, 15, 58),
      duration: 106 * 60,
      data: { status: 'not-afk' },
    },
  ];

  const webEvents: AwEvent[] = [
    {
      id: 'web-01',
      timestamp: atLocalTime(referenceDate, 9, 15),
      duration: 24 * 60,
      data: {
        app: 'Chrome',
        title: 'RegExp — MDN Web Docs',
        url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions',
      },
    },
    {
      id: 'web-02',
      timestamp: atLocalTime(referenceDate, 9, 45),
      duration: 18 * 60,
      data: {
        app: 'Chrome',
        title: 'ActivityWatch/activitywatch — GitHub PR #1632',
        url: 'https://github.com/ActivityWatch/activitywatch/pull/1632?token=sk-demoSecretToken9821',
      },
    },
    {
      id: 'web-03',
      timestamp: atLocalTime(referenceDate, 11, 5),
      duration: 22 * 60,
      data: {
        app: 'Chrome',
        title: 'Confidential Q2 Architecture RFC — Internal Docs',
        url: 'https://docs.example.test/confidential/rfc-42?session=abc123xyz',
      },
    },
    {
      id: 'web-04',
      timestamp: atLocalTime(referenceDate, 12, 55),
      duration: 19 * 60,
      data: {
        app: 'Chrome',
        title: 'YouTube — Ink & Switch Local-First Talk',
        url: 'https://www.youtube.com/watch?v=localfirst2026',
      },
    },
    {
      id: 'web-05',
      timestamp: atLocalTime(referenceDate, 13, 50),
      duration: 26 * 60,
      data: {
        app: 'Chrome',
        title: 'Vitest & Tailwind v4 Documentation',
        url: 'https://vitest.dev/guide/features.html',
      },
    },
    {
      id: 'web-06',
      timestamp: atLocalTime(referenceDate, 15, 10),
      duration: 15 * 60,
      data: {
        app: 'Chrome',
        title: 'Hacker News — Privacy-Preserving Telemetry Discussion',
        url: 'https://news.ycombinator.com/item?id=4410021',
      },
    },
  ];

  const focusEvents: AwEvent[] = [
    {
      id: 'focus-01',
      timestamp: atLocalTime(referenceDate, 9, 0),
      duration: 50 * 60,
      data: {
        app: 'Focus Timer',
        label: 'Deep Coding Sprint — Regex Classifier Engine',
        title: 'VS Code · Deep Coding Sprint — Regex Classifier Engine',
      },
    },
    {
      id: 'focus-02',
      timestamp: atLocalTime(referenceDate, 13, 20),
      duration: 45 * 60,
      data: {
        app: 'Focus Timer',
        label: 'Timeline SVG Scrubber Implementation',
        title: 'VS Code · Timeline SVG Scrubber Implementation',
      },
    },
  ];

  const buckets: Record<string, AwBucket> = {
    [WINDOW_BUCKET_ID]: {
      id: WINDOW_BUCKET_ID,
      type: 'currentwindow',
      client: 'aw-watcher-window',
      hostname: 'local-workstation',
      created,
      events: windowEvents,
    },
    [AFK_BUCKET_ID]: {
      id: AFK_BUCKET_ID,
      type: 'afkstatus',
      client: 'aw-watcher-afk',
      hostname: 'local-workstation',
      created,
      events: afkEvents,
    },
    [WEB_BUCKET_ID]: {
      id: WEB_BUCKET_ID,
      type: 'web.tab.current',
      client: 'aw-watcher-web-chrome',
      hostname: 'local-workstation',
      created,
      events: webEvents,
    },
    [FOCUS_BUCKET_ID]: {
      id: FOCUS_BUCKET_ID,
      type: 'focus.session',
      client: 'aw-focus-timer',
      hostname: 'local-workstation',
      created,
      events: focusEvents,
    },
  };

  return {
    buckets,
    rules: DEFAULT_CATEGORY_RULES.map((rule) => ({ ...rule, name: [...rule.name] })),
    redaction: {
      ...DEFAULT_REDACTION_SETTINGS,
      customPatterns: [...DEFAULT_REDACTION_SETTINGS.customPatterns],
    },
    selectedDate,
    focusTimer: {
      running: false,
      startedAt: null,
      elapsedSeconds: 0,
      label: 'Deep Focus Block',
      appTag: 'VS Code',
    },
  };
}
