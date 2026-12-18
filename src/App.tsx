import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Calendar,
  Moon,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { ActivityWatchLogo } from '@/components/ActivityWatchLogo';
import { CategoryRulesView } from '@/components/CategoryRulesView';
import { FocusCoachDrawer } from '@/components/FocusCoachDrawer';
import { PrivacyBucketsView } from '@/components/PrivacyBucketsView';
import { TimelineDashboard } from '@/components/TimelineDashboard';
import {
  computeDayAnalytics,
  listAvailableDates,
  toLocalDateKey,
} from '@/core/classifier';
import {
  exportBucketsJson,
  mergeImportedBuckets,
  parseImportedBucketsJson,
} from '@/core/portability';
import {
  loadActivityWatchState,
  resetActivityWatchState,
  saveActivityWatchState,
} from '@/core/storage';
import {
  FOCUS_BUCKET_ID,
  type ActiveFocusTimer,
  type ActivityWatchState,
  type AwEvent,
  type CategoryRule,
  type RedactionSettings,
} from '@/core/types';
import { attachActivityWatchFocusProvider } from '@/nimi/focus-provider';
import {
  attachPassiveNimiLifecycle,
  type RequireRuntimeFn,
} from '@/nimi/runtime';

type ActiveTab = 'timeline' | 'rules' | 'buckets';

export interface AppProps {
  readonly initialState?: ActivityWatchState;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export const App: React.FC<AppProps> = ({ initialState, requireRuntimeFn }) => {
  const [state, setState] = useState<ActivityWatchState>(
    () => initialState ?? loadActivityWatchState(),
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('timeline');
  const [coachOpen, setCoachOpen] = useState(false);
  const [themeOverride, setThemeOverride] = useState<'auto' | 'light' | 'dark'>(
    'auto',
  );
  const [importNotice, setImportNotice] = useState<{
    readonly type: 'ok' | 'error';
    readonly message: string;
  } | null>(null);

  const stateRef = useRef<ActivityWatchState>(state);
  stateRef.current = state;

  // Persist local state to localStorage cleanly
  useEffect(() => {
    saveActivityWatchState(state);
  }, [state]);

  // Apply explicit theme override if chosen, otherwise honor `surface_tone: auto`
  useEffect(() => {
    const root = document.documentElement;
    if (themeOverride === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themeOverride);
    }
  }, [themeOverride]);

  // Passive Nimi v2 lifecycle & privacy-safe integration provider
  // NEVER calls requireNimiRuntime on boot; retains all local data across transient disconnects.
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle();
    const detachProvider = attachActivityWatchFocusProvider({
      reader: {
        readState: () => stateRef.current,
      },
    });
    return () => {
      detachLifecycle();
      detachProvider();
    };
  }, []);

  // Local Focus Session Timer ticker
  useEffect(() => {
    if (!state.focusTimer.running) return;
    const id = window.setInterval(() => {
      setState((prev) =>
        prev.focusTimer.running
          ? {
              ...prev,
              focusTimer: {
                ...prev.focusTimer,
                elapsedSeconds: prev.focusTimer.elapsedSeconds + 1,
              },
            }
          : prev,
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.focusTimer.running]);

  const availableDates = useMemo(() => {
    const dates = listAvailableDates(state.buckets);
    if (!dates.includes(state.selectedDate)) {
      return [state.selectedDate, ...dates];
    }
    return dates;
  }, [state.buckets, state.selectedDate]);

  const analytics = useMemo(
    () => computeDayAnalytics(state.buckets, state.rules, state.selectedDate),
    [state.buckets, state.rules, state.selectedDate],
  );

  const handleUpdateFocusTimer = (patch: Partial<ActiveFocusTimer>) => {
    setState((prev) => ({
      ...prev,
      focusTimer: {
        ...prev.focusTimer,
        ...patch,
      },
    }));
  };

  const handleLogFocusSession = (
    durationSeconds: number,
    label: string,
    appTag: string,
  ) => {
    const now = new Date();
    const [yyyy, mm, dd] = state.selectedDate.split('-').map(Number);
    const base =
      yyyy && mm && dd
        ? new Date(yyyy, mm - 1, dd, now.getHours(), now.getMinutes(), 0, 0)
        : now;
    const startMs = base.getTime() - durationSeconds * 1000;
    const startDate = new Date(Math.max(new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0).getTime(), startMs));

    const newEvent: AwEvent = {
      id: `focus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: startDate.toISOString(),
      duration: Math.max(60, Math.round(durationSeconds)),
      data: {
        app: appTag,
        label,
        title: `${appTag} · ${label}`,
      },
    };

    setState((prev) => {
      const existingBucket = prev.buckets[FOCUS_BUCKET_ID] ?? {
        id: FOCUS_BUCKET_ID,
        type: 'focus.session' as const,
        client: 'aw-focus-timer',
        hostname: 'local-workstation',
        created: new Date().toISOString(),
        events: [],
      };
      const nextEvents = [...existingBucket.events, newEvent].sort(
        (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
      );
      return {
        ...prev,
        buckets: {
          ...prev.buckets,
          [FOCUS_BUCKET_ID]: {
            ...existingBucket,
            events: nextEvents,
          },
        },
        focusTimer: {
          ...prev.focusTimer,
          running: false,
          startedAt: null,
          elapsedSeconds: 0,
        },
      };
    });
  };

  const handleSaveRule = (rule: CategoryRule) => {
    setState((prev) => {
      const exists = prev.rules.some((r) => r.id === rule.id);
      const nextRules = exists
        ? prev.rules.map((r) => (r.id === rule.id ? rule : r))
        : [...prev.rules, rule];
      return {
        ...prev,
        rules: nextRules,
      };
    });
  };

  const handleDeleteRule = (ruleId: string) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== ruleId),
    }));
  };

  const handleToggleRule = (ruleId: string) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled } : r,
      ),
    }));
  };

  const handleUpdateRedaction = (nextRedaction: RedactionSettings) => {
    setState((prev) => ({
      ...prev,
      redaction: nextRedaction,
    }));
  };

  const handleDeleteEvent = (bucketId: string, eventId: string) => {
    setState((prev) => {
      const bucket = prev.buckets[bucketId];
      if (!bucket) return prev;
      return {
        ...prev,
        buckets: {
          ...prev.buckets,
          [bucketId]: {
            ...bucket,
            events: bucket.events.filter((e) => e.id !== eventId),
          },
        },
      };
    });
  };

  const handlePurgeTimeRange = (
    bucketId: string,
    fromTime: string,
    toTime: string,
  ): number => {
    const [fromH, fromM] = fromTime.split(':').map(Number);
    const [toH, toM] = toTime.split(':').map(Number);
    if (
      Number.isNaN(fromH) ||
      Number.isNaN(fromM) ||
      Number.isNaN(toH) ||
      Number.isNaN(toM)
    ) {
      return 0;
    }
    const startMin = fromH * 60 + fromM;
    const endMin = toH * 60 + toM;

    const bucket = stateRef.current.buckets[bucketId];
    if (!bucket) return 0;

    let removedCount = 0;
    const kept = bucket.events.filter((ev) => {
      if (toLocalDateKey(ev.timestamp) !== stateRef.current.selectedDate) {
        return true;
      }
      const d = new Date(ev.timestamp);
      const mins = d.getHours() * 60 + d.getMinutes();
      const inRange = mins >= startMin && mins <= endMin;
      if (inRange) removedCount += 1;
      return !inRange;
    });

    if (removedCount > 0) {
      setState((prev) => {
        const current = prev.buckets[bucketId];
        if (!current) return prev;
        return {
          ...prev,
          buckets: {
            ...prev.buckets,
            [bucketId]: {
              ...current,
              events: kept,
            },
          },
        };
      });
    }
    return removedCount;
  };

  const handleClearBucket = (bucketId: string) => {
    setState((prev) => {
      const bucket = prev.buckets[bucketId];
      if (!bucket) return prev;
      return {
        ...prev,
        buckets: {
          ...prev.buckets,
          [bucketId]: {
            ...bucket,
            events: bucket.events.filter(
              (ev) => toLocalDateKey(ev.timestamp) !== prev.selectedDate,
            ),
          },
        },
      };
    });
  };

  const handleResetDemoData = () => {
    const fresh = resetActivityWatchState();
    setState(fresh);
    setImportNotice(null);
  };

  const handleExportBuckets = () => {
    const { json, redactionsApplied } = exportBucketsJson(
      state.buckets,
      state.redaction,
    );
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'aw-buckets-export.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setImportNotice({
        type: 'ok',
        message: `Exported aw-buckets-export.json (${redactionsApplied} PII fields scrubbed).`,
      });
    } catch {
      setImportNotice({
        type: 'error',
        message: 'Could not trigger browser download for aw-buckets-export.json.',
      });
    }
  };

  const handleImportBucketsFile = (jsonText: string) => {
    const result = parseImportedBucketsJson(jsonText);
    if (!result.ok) {
      setImportNotice({ type: 'error', message: result.error });
      return;
    }

    setState((prev) => {
      const merged = mergeImportedBuckets(prev.buckets, result.buckets);
      const dates = listAvailableDates(merged);
      return {
        ...prev,
        buckets: merged,
        selectedDate: dates.includes(prev.selectedDate)
          ? prev.selectedDate
          : (dates[0] ?? prev.selectedDate),
      };
    });
    setImportNotice({
      type: 'ok',
      message: `Imported ${result.importedEvents} events across ${result.importedBuckets} bucket${result.importedBuckets === 1 ? '' : 's'}.`,
    });
  };

  const toggleTheme = () => {
    setThemeOverride((prev) => {
      if (prev === 'auto') return 'dark';
      if (prev === 'dark') return 'light';
      return 'auto';
    });
  };

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--aw-bg)', color: 'var(--aw-text)' }}
    >
      {/* Clean ActivityWatch Top Bar — Zero permanent Nimi status bars or login cards */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--aw-border)',
          backgroundColor: 'color-mix(in srgb, var(--aw-surface) 92%, transparent)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand Identity */}
          <div className="flex items-center gap-2.5">
            <ActivityWatchLogo size={32} />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight">
                  ActivityWatch
                </span>
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                  style={{
                    backgroundColor: 'var(--aw-accent-soft)',
                    color: 'var(--aw-accent)',
                  }}
                >
                  Local Observatory
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
                Privacy-first local time &amp; focus analytics
              </p>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav
            aria-label="Primary observatory views"
            className="flex items-center gap-1 rounded-xl border p-1"
            style={{
              borderColor: 'var(--aw-border)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <button
              type="button"
              data-testid="aw-nav-timeline"
              onClick={() => setActiveTab('timeline')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeTab === 'timeline'
                  ? { backgroundColor: 'var(--aw-accent)', color: '#ffffff' }
                  : { color: 'var(--aw-text-muted)' }
              }
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Timeline &amp; Focus</span>
            </button>

            <button
              type="button"
              data-testid="aw-nav-rules"
              onClick={() => setActiveTab('rules')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeTab === 'rules'
                  ? { backgroundColor: 'var(--aw-accent)', color: '#ffffff' }
                  : { color: 'var(--aw-text-muted)' }
              }
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Category Rules</span>
            </button>

            <button
              type="button"
              data-testid="aw-nav-buckets"
              onClick={() => setActiveTab('buckets')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeTab === 'buckets'
                  ? { backgroundColor: 'var(--aw-accent)', color: '#ffffff' }
                  : { color: 'var(--aw-text-muted)' }
              }
            >
              <Shield className="h-3.5 w-3.5" />
              <span>Privacy &amp; Buckets</span>
            </button>
          </nav>

          {/* Right Controls: Date Selector, Surface Tone Toggle, On-Demand Local Focus Coach */}
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs" style={{ borderColor: 'var(--aw-border)', backgroundColor: 'var(--aw-surface-muted)' }}>
              <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--aw-text-subtle)' }} />
              <select
                value={state.selectedDate}
                onChange={(e) =>
                  setState((prev) => ({ ...prev, selectedDate: e.target.value }))
                }
                aria-label="Select activity date"
                className="aw-mono bg-transparent text-xs outline-none"
                style={{ color: 'var(--aw-text)' }}
              >
                {availableDates.map((date) => (
                  <option key={date} value={date}>
                    {date}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch theme (current: ${themeOverride})`}
              title={`Theme: ${themeOverride}`}
              className="rounded-lg border p-2 transition hover:border-[var(--aw-accent)]"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              {themeOverride === 'dark' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setCoachOpen(true)}
              data-testid="aw-open-ai-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:opacity-95"
              style={{
                borderColor: 'var(--aw-accent-border)',
                backgroundColor: 'var(--aw-accent-soft)',
                color: 'var(--aw-accent)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Focus Coach</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Body */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6">
        {activeTab === 'timeline' && (
          <TimelineDashboard
            buckets={state.buckets}
            rules={state.rules}
            redaction={state.redaction}
            selectedDate={state.selectedDate}
            analytics={analytics}
            focusTimer={state.focusTimer}
            onNavigateToRules={() => setActiveTab('rules')}
            onUpdateFocusTimer={handleUpdateFocusTimer}
            onLogFocusSession={handleLogFocusSession}
            onExportBuckets={handleExportBuckets}
            onImportBucketsFile={handleImportBucketsFile}
            importNotice={importNotice}
          />
        )}

        {activeTab === 'rules' && (
          <CategoryRulesView
            buckets={state.buckets}
            rules={state.rules}
            selectedDate={state.selectedDate}
            onSaveRule={handleSaveRule}
            onDeleteRule={handleDeleteRule}
            onToggleRule={handleToggleRule}
          />
        )}

        {activeTab === 'buckets' && (
          <PrivacyBucketsView
            buckets={state.buckets}
            rules={state.rules}
            redaction={state.redaction}
            selectedDate={state.selectedDate}
            onUpdateRedaction={handleUpdateRedaction}
            onDeleteEvent={handleDeleteEvent}
            onPurgeTimeRange={handlePurgeTimeRange}
            onClearBucket={handleClearBucket}
            onResetDemoData={handleResetDemoData}
          />
        )}
      </main>

      {/* On-Demand Local-Only Focus Coach Slide-Over Drawer */}
      <FocusCoachDrawer
        open={coachOpen}
        state={state}
        analytics={analytics}
        onClose={() => setCoachOpen(false)}
        onSaveSuggestedRule={handleSaveRule}
        requireRuntimeFn={requireRuntimeFn}
      />
    </div>
  );
};
