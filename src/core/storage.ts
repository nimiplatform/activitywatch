import { DEFAULT_AW_SERVER_URL } from './aw-client';
import { listAvailableDates } from './classifier';
import { DEFAULT_REDACTION_SETTINGS } from './redaction';
import { createEmptyWorkspaceState } from './seed';
import type { ActivityWatchState, AwDataSource } from './types';

export const STORAGE_KEY = 'activitywatch.nimi.v2.prefs';
const VALID_SOURCES: ReadonlySet<AwDataSource> = new Set([
  'disconnected',
  'live-server',
  'imported-export',
  'isolated-sample-export',
]);

interface PersistedPreferences {
  readonly rules?: ActivityWatchState['rules'];
  readonly redaction?: Partial<ActivityWatchState['redaction']>;
  readonly selectedDate?: string;
  readonly focusTimer?: Partial<ActivityWatchState['focusTimer']>;
  readonly serverUrl?: string;
  readonly allowPrivateHost?: boolean;
  /** Only persisted for offline-imported JSON or manually logged local focus blocks; NEVER caches live aw-server events. */
  readonly offlineBuckets?: ActivityWatchState['buckets'];
  readonly dataSource?: AwDataSource;
}

export function loadActivityWatchState(): ActivityWatchState {
  const empty = createEmptyWorkspaceState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return empty;
    }
    const parsed = JSON.parse(raw) as PersistedPreferences;
    if (!parsed || typeof parsed !== 'object') {
      return empty;
    }

    const offlineBuckets =
      parsed.offlineBuckets &&
      typeof parsed.offlineBuckets === 'object' &&
      !Array.isArray(parsed.offlineBuckets)
        ? parsed.offlineBuckets
        : {};
    const hasOfflineBuckets = Object.keys(offlineBuckets).length > 0;
    const dates = listAvailableDates(offlineBuckets);
    const selectedDate =
      typeof parsed.selectedDate === 'string' && parsed.selectedDate.length === 10
        ? parsed.selectedDate
        : (dates[0] ?? empty.selectedDate);

    const persistedSource =
      parsed.dataSource && VALID_SOURCES.has(parsed.dataSource)
        ? parsed.dataSource
        : 'disconnected';

    return {
      buckets: hasOfflineBuckets ? offlineBuckets : {},
      rules: Array.isArray(parsed.rules) ? parsed.rules : empty.rules,
      redaction: {
        enabled: parsed.redaction?.enabled ?? DEFAULT_REDACTION_SETTINGS.enabled,
        redactEmails:
          parsed.redaction?.redactEmails ?? DEFAULT_REDACTION_SETTINGS.redactEmails,
        redactUrls:
          parsed.redaction?.redactUrls ?? DEFAULT_REDACTION_SETTINGS.redactUrls,
        redactTokensAndKeys:
          parsed.redaction?.redactTokensAndKeys ??
          DEFAULT_REDACTION_SETTINGS.redactTokensAndKeys,
        customPatterns: Array.isArray(parsed.redaction?.customPatterns)
          ? parsed.redaction.customPatterns.map(String)
          : [...DEFAULT_REDACTION_SETTINGS.customPatterns],
      },
      selectedDate,
      focusTimer: {
        running: false,
        startedAt: null,
        elapsedSeconds:
          typeof parsed.focusTimer?.elapsedSeconds === 'number' &&
          Number.isFinite(parsed.focusTimer.elapsedSeconds)
            ? Math.max(0, Math.floor(parsed.focusTimer.elapsedSeconds))
            : 0,
        label:
          typeof parsed.focusTimer?.label === 'string' &&
          parsed.focusTimer.label.trim()
            ? parsed.focusTimer.label
            : 'Deep Focus Block',
        appTag:
          typeof parsed.focusTimer?.appTag === 'string' &&
          parsed.focusTimer.appTag.trim()
            ? parsed.focusTimer.appTag
            : 'VS Code',
      },
      dataSource:
        hasOfflineBuckets && persistedSource !== 'live-server'
          ? persistedSource
          : 'disconnected',
      serverUrl:
        typeof parsed.serverUrl === 'string' && parsed.serverUrl.trim()
          ? parsed.serverUrl.trim()
          : DEFAULT_AW_SERVER_URL,
      allowPrivateHost: parsed.allowPrivateHost === true,
    };
  } catch {
    return empty;
  }
}

export function saveActivityWatchState(state: ActivityWatchState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Privacy boundary: NEVER persist live-fetched aw-server activity events into browser localStorage.
    // Only persist user rules, redaction settings, server URL preference, timer draft, and explicit offline exports.
    const persistOfflineBuckets =
      state.dataSource === 'imported-export' ||
      state.dataSource === 'isolated-sample-export';

    const payload: PersistedPreferences = {
      rules: state.rules,
      redaction: state.redaction,
      selectedDate: state.selectedDate,
      focusTimer: state.focusTimer,
      serverUrl: state.serverUrl,
      allowPrivateHost: state.allowPrivateHost,
      dataSource: persistOfflineBuckets ? state.dataSource : 'disconnected',
      offlineBuckets: persistOfflineBuckets ? state.buckets : {},
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues safely.
  }
}

/**
 * Clears loaded activity buckets and resets source to disconnected while preserving
 * user-configured server URL, RegExp rules, and redaction preferences.
 */
export function clearLoadedActivityState(
  prev: ActivityWatchState,
): ActivityWatchState {
  const cleared: ActivityWatchState = {
    ...prev,
    buckets: {},
    dataSource: 'disconnected',
  };
  saveActivityWatchState(cleared);
  return cleared;
}
