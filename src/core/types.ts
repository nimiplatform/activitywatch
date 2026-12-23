export type BucketType =
  | 'currentwindow'
  | 'afkstatus'
  | 'web.tab.current'
  | 'focus.session';

export interface AwEvent {
  readonly id: string;
  /** ISO-8601 timestamp marking event start. */
  readonly timestamp: string;
  /** Duration in seconds (>= 0). */
  readonly duration: number;
  /** ActivityWatch event payload fields (app, title, url, status, label, note, etc.). */
  readonly data: Readonly<Record<string, string | number | boolean>>;
}

export interface AwBucket {
  readonly id: string;
  readonly type: BucketType;
  readonly client: string;
  readonly hostname: string;
  readonly created: string;
  readonly events: readonly AwEvent[];
}

export interface AwServerInfo {
  readonly hostname: string;
  readonly version: string;
  readonly testing: boolean;
  readonly device_id?: string;
}

export type AwDataSource =
  | 'disconnected'
  | 'live-server'
  | 'imported-export'
  | 'isolated-sample-export';

export interface AwConnectionMetadata {
  readonly serverUrl: string;
  readonly allowPrivateHost: boolean;
  readonly proxyBaseUrl: string | null;
  readonly connectionId: string | null;
  readonly info: AwServerInfo | null;
  readonly connectedAt: string | null;
}

export interface CategoryRule {
  readonly id: string;
  /** Hierarchical category segments, e.g. ["Work", "Coding"] -> "Work > Coding". */
  readonly name: readonly string[];
  /** JavaScript RegExp pattern string applied against event app/title/url/label. */
  readonly pattern: string;
  readonly ignoreCase: boolean;
  readonly color: string;
  /** Higher priority wins when multiple rules match an event (1..100). */
  readonly priority: number;
  /** Whether time matching this category counts toward Deep Focus Score %. */
  readonly isDeepFocus: boolean;
  readonly enabled: boolean;
}

export interface RedactionSettings {
  readonly enabled: boolean;
  readonly redactEmails: boolean;
  readonly redactUrls: boolean;
  readonly redactTokensAndKeys: boolean;
  readonly customPatterns: readonly string[];
}

export interface ActiveFocusTimer {
  readonly running: boolean;
  readonly startedAt: string | null;
  readonly elapsedSeconds: number;
  readonly label: string;
  readonly appTag: string;
}

export interface ActivityWatchState {
  readonly buckets: Readonly<Record<string, AwBucket>>;
  readonly rules: readonly CategoryRule[];
  readonly redaction: RedactionSettings;
  readonly selectedDate: string;
  readonly focusTimer: ActiveFocusTimer;
  readonly dataSource: AwDataSource;
  readonly serverUrl: string;
  readonly allowPrivateHost: boolean;
}

export interface CategoryClassification {
  readonly ruleId: string | null;
  readonly categoryPath: string;
  readonly color: string;
  readonly isDeepFocus: boolean;
}

export interface ClassifiedTimelineEvent {
  readonly bucketId: string;
  readonly bucketType: BucketType;
  readonly event: AwEvent;
  readonly startMs: number;
  readonly endMs: number;
  readonly classification: CategoryClassification;
}

export interface CategoryBreakdownItem {
  readonly id: string;
  readonly path: string;
  readonly color: string;
  readonly seconds: number;
  readonly percent: number;
  readonly eventCount: number;
  readonly isDeepFocus: boolean;
}

export interface HourlyActivityBucket {
  readonly hour: number;
  readonly activeSeconds: number;
  readonly deepFocusSeconds: number;
  readonly dominantColor: string;
  readonly dominantCategory: string;
}

export interface DayAnalytics {
  readonly date: string;
  readonly activeSeconds: number;
  readonly afkSeconds: number;
  readonly deepFocusSeconds: number;
  readonly deepFocusScore: number;
  readonly contextSwitches: number;
  readonly longestFocusStreakSeconds: number;
  readonly topCategory: CategoryBreakdownItem | null;
  readonly categoryBreakdown: readonly CategoryBreakdownItem[];
  readonly hourlyBuckets: readonly HourlyActivityBucket[];
  readonly windowEventCount: number;
  readonly webEventCount: number;
  readonly focusSessionCount: number;
  readonly totalEventCount: number;
}

export const UNCATEGORIZED_ID = 'uncategorized';
export const UNCATEGORIZED_PATH = 'Uncategorized';
export const UNCATEGORIZED_COLOR = '#64748b';

export const WINDOW_BUCKET_ID = 'aw-watcher-window_local';
export const AFK_BUCKET_ID = 'aw-watcher-afk_local';
export const WEB_BUCKET_ID = 'aw-watcher-web-chrome_local';
export const FOCUS_BUCKET_ID = 'aw-focus-sessions_local';
