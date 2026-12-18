import { listAvailableDates } from './classifier';
import { DEFAULT_REDACTION_SETTINGS } from './redaction';
import { createSeedState } from './seed';
import type { ActivityWatchState } from './types';

export const STORAGE_KEY = 'activitywatch.nimi.v1.state';

export function loadActivityWatchState(): ActivityWatchState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createSeedState();
    }
    const parsed = JSON.parse(raw) as Partial<ActivityWatchState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.buckets ||
      typeof parsed.buckets !== 'object' ||
      !Array.isArray(parsed.rules)
    ) {
      return createSeedState();
    }

    const dates = listAvailableDates(parsed.buckets);
    const selectedDate =
      typeof parsed.selectedDate === 'string' && parsed.selectedDate.length === 10
        ? parsed.selectedDate
        : (dates[0] ?? createSeedState().selectedDate);

    return {
      buckets: parsed.buckets,
      rules: parsed.rules,
      redaction: {
        enabled: parsed.redaction?.enabled ?? DEFAULT_REDACTION_SETTINGS.enabled,
        redactEmails:
          parsed.redaction?.redactEmails ?? DEFAULT_REDACTION_SETTINGS.redactEmails,
        redactUrls: parsed.redaction?.redactUrls ?? DEFAULT_REDACTION_SETTINGS.redactUrls,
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
          typeof parsed.focusTimer?.label === 'string' && parsed.focusTimer.label.trim()
            ? parsed.focusTimer.label
            : 'Deep Focus Block',
        appTag:
          typeof parsed.focusTimer?.appTag === 'string' && parsed.focusTimer.appTag.trim()
            ? parsed.focusTimer.appTag
            : 'VS Code',
      },
    };
  } catch {
    return createSeedState();
  }
}

export function saveActivityWatchState(state: ActivityWatchState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues safely.
  }
}

export function resetActivityWatchState(): ActivityWatchState {
  const fresh = createSeedState();
  saveActivityWatchState(fresh);
  return fresh;
}
