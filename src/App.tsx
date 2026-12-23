import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { ServerConnectionBar } from '@/components/ServerConnectionBar';
import { TimelineDashboard } from '@/components/TimelineDashboard';
import {
  establishAwEndpoint,
  getActivityWatchElectronHost,
  syncAwBucketsForDay,
  type AwEndpointConfig,
} from '@/core/aw-client';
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
import { createIsolatedSampleExportJson } from '@/core/seed';
import {
  clearLoadedActivityState,
  loadActivityWatchState,
  saveActivityWatchState,
} from '@/core/storage';
import {
  FOCUS_BUCKET_ID,
  type ActiveFocusTimer,
  type ActivityWatchState,
  type AwEvent,
  type AwServerInfo,
  type CategoryRule,
  type RedactionSettings,
} from '@/core/types';
import { attachActivityWatchFocusProvider } from '@/nimi/focus-provider';
import {
  createPassiveNimiLifecycleController,
  getAccountEpoch,
  type NimiShellElement,
  type RequireRuntimeFn,
} from '@/nimi/runtime';

type ActiveTab = 'timeline' | 'rules' | 'buckets';

export interface AppProps {
  readonly initialState?: ActivityWatchState;
  readonly requireRuntimeFn?: RequireRuntimeFn;
  readonly shell?: NimiShellElement | null;
  readonly fetchImpl?: typeof fetch;
}

export const App: React.FC<AppProps> = ({
  initialState,
  requireRuntimeFn,
  shell,
  fetchImpl,
}) => {
  const [state, setState] = useState<ActivityWatchState>(
    () => initialState ?? loadActivityWatchState(),
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('timeline');
  const [coachOpen, setCoachOpen] = useState(false);
  const [aiResetNonce, setAiResetNonce] = useState(0);
  const [themeOverride, setThemeOverride] = useState<'auto' | 'light' | 'dark'>(
    'auto',
  );
  const [importNotice, setImportNotice] = useState<{
    readonly type: 'ok' | 'error';
    readonly message: string;
  } | null>(null);

  // Live aw-server connection state
  const [serverInfo, setServerInfo] = useState<AwServerInfo | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const activeEndpointRef = useRef<AwEndpointConfig | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);

  const stateRef = useRef<ActivityWatchState>(state);
  stateRef.current = state;

  // Persist user preferences cleanly (never caches live aw-server events into localStorage)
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

  const syncLiveEndpoint = useCallback(
    async (endpoint: AwEndpointConfig, info: AwServerInfo, targetDate: string) => {
      syncAbortRef.current?.abort();
      const controller = new AbortController();
      syncAbortRef.current = controller;
      const epoch = getAccountEpoch();

      setSyncing(true);
      setConnectionError(null);
      try {
        const result = await syncAwBucketsForDay(endpoint, {
          date: targetDate,
          signal: controller.signal,
        });
        if (controller.signal.aborted || epoch !== getAccountEpoch()) {
          return;
        }
        activeEndpointRef.current = endpoint;
        setServerInfo(info);
        setState((prev) => {
          const dates = listAvailableDates(result.buckets);
          return {
            ...prev,
            buckets: result.buckets,
            dataSource: 'live-server',
            serverUrl: endpoint.serverUrl,
            allowPrivateHost: endpoint.allowPrivateHost,
            selectedDate: dates.includes(targetDate)
              ? targetDate
              : (dates[0] ?? targetDate),
          };
        });
        setImportNotice({
          type: 'ok',
          message: `Synced ${result.eventCount} live events across ${result.bucketCount} buckets from ${info.hostname} (aw-server ${info.version}).`,
        });
      } catch (error) {
        if (controller.signal.aborted || epoch !== getAccountEpoch()) {
          return;
        }
        setConnectionError(
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
        setSyncing(false);
      }
    },
    [],
  );

  // Restore previously authorized native Electron aw-server connection if active
  useEffect(() => {
    const host = getActivityWatchElectronHost();
    if (!host) return;
    let cancelled = false;
    const epoch = getAccountEpoch();
    void host
      .getConnection()
      .then((saved) => {
        if (cancelled || !saved || epoch !== getAccountEpoch()) return;
        const endpoint: AwEndpointConfig = {
          fetchBaseUrl: saved.proxyBaseUrl,
          serverUrl: saved.serverUrl,
          allowPrivateHost: saved.allowPrivateHost,
          connectionId: saved.connectionId,
          fetchImpl,
        };
        const info: AwServerInfo = {
          hostname: saved.hostname,
          version: saved.version,
          testing: saved.testing,
        };
        void syncLiveEndpoint(endpoint, info, stateRef.current.selectedDate);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [fetchImpl, syncLiveEndpoint]);

  // Hard-cut App Shell 0.28.0 lifecycle & privacy-safe integration provider:
  // - Revocation (`snapshot.revoked`), sign-out, or account switch IMMEDIATELY aborts in-flight
  //   requests and clears all loaded activity events, bucket lists, and AI summaries while preserving serverUrl.
  // - Same-view transient disconnect preserves serverUrl, rules, and local drafts.
  useEffect(() => {
    const lifecycle = createPassiveNimiLifecycleController({
      shell,
      onAbortInFlightWork: () => {
        syncAbortRef.current?.abort();
        syncAbortRef.current = null;
      },
      onAccountSessionCleared: () => {
        syncAbortRef.current?.abort();
        syncAbortRef.current = null;
        activeEndpointRef.current = null;
        setServerInfo(null);
        setConnectionError(null);
        setSyncing(false);
        setImportNotice(null);
        setAiResetNonce((n) => n + 1);
        setState((prev) => clearLoadedActivityState(prev));
      },
    });
    const detachProvider = attachActivityWatchFocusProvider({
      shell,
      reader: {
        readState: () => stateRef.current,
      },
    });
    return () => {
      lifecycle.dispose();
      detachProvider();
      syncAbortRef.current?.abort();
    };
  }, [shell]);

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

  const handleConnectAndSync = async () => {
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;
    const epoch = getAccountEpoch();

    setSyncing(true);
    setConnectionError(null);
    try {
      const { endpoint, info } = await establishAwEndpoint({
        serverUrl: stateRef.current.serverUrl,
        allowPrivateHost: stateRef.current.allowPrivateHost,
        signal: controller.signal,
        fetchImpl,
      });
      if (controller.signal.aborted || epoch !== getAccountEpoch()) {
        return;
      }
      await syncLiveEndpoint(endpoint, info, stateRef.current.selectedDate);
    } catch (error) {
      if (controller.signal.aborted || epoch !== getAccountEpoch()) {
        return;
      }
      activeEndpointRef.current = null;
      setServerInfo(null);
      setConnectionError(
        error instanceof Error ? error.message : String(error),
      );
      setSyncing(false);
    }
  };

  const handleRefreshSync = () => {
    if (activeEndpointRef.current && serverInfo) {
      void syncLiveEndpoint(
        activeEndpointRef.current,
        serverInfo,
        stateRef.current.selectedDate,
      );
    } else {
      void handleConnectAndSync();
    }
  };

  const handleDisconnect = async () => {
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    activeEndpointRef.current = null;
    setServerInfo(null);
    setConnectionError(null);
    setSyncing(false);
    const host = getActivityWatchElectronHost();
    if (host) {
      await host.disconnect().catch(() => undefined);
    }
    setState((prev) => clearLoadedActivityState(prev));
    setImportNotice(null);
  };

  const handleDateChange = (nextDate: string) => {
    setState((prev) => ({ ...prev, selectedDate: nextDate }));
    if (activeEndpointRef.current && serverInfo) {
      void syncLiveEndpoint(activeEndpointRef.current, serverInfo, nextDate);
    }
  };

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
    const startDate = new Date(
      Math.max(
        new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0).getTime(),
        startMs,
      ),
    );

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
        dataSource:
          prev.dataSource === 'disconnected' ? 'imported-export' : prev.dataSource,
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

  const handleClearAllLoadedBuckets = () => {
    activeEndpointRef.current = null;
    setServerInfo(null);
    setConnectionError(null);
    setState((prev) => clearLoadedActivityState(prev));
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
        message: 'Could not trigger download for aw-buckets-export.json.',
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
        dataSource:
          prev.dataSource === 'live-server' ? 'live-server' : 'imported-export',
        selectedDate: dates.includes(prev.selectedDate)
          ? prev.selectedDate
          : (dates[0] ?? prev.selectedDate),
      };
    });
    setImportNotice({
      type: 'ok',
      message: `Imported ${result.importedEvents} events across ${result.importedBuckets} bucket${result.importedBuckets === 1 ? '' : 's'} from aw-buckets-export.json.`,
    });
  };

  const handleImportIsolatedSampleExport = () => {
    const jsonText = createIsolatedSampleExportJson();
    const result = parseImportedBucketsJson(jsonText);
    if (!result.ok) {
      setImportNotice({ type: 'error', message: result.error });
      return;
    }
    activeEndpointRef.current = null;
    setServerInfo(null);
    setConnectionError(null);
    const dates = listAvailableDates(result.buckets);
    setState((prev) => ({
      ...prev,
      buckets: result.buckets,
      dataSource: 'isolated-sample-export',
      selectedDate: dates[0] ?? prev.selectedDate,
    }));
    setImportNotice({
      type: 'ok',
      message: `Loaded Isolated Sample Export (${result.importedEvents} synthetic events across ${result.importedBuckets} buckets — clearly separated from live aw-server data).`,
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
                  Local Companion
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
                Privacy-first aw-server companion &amp; focus observatory
              </p>
            </div>
          </div>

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

          <div className="flex items-center gap-2">
            <label
              className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--aw-text-subtle)' }} />
              <select
                value={state.selectedDate}
                onChange={(e) => handleDateChange(e.target.value)}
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
        <ServerConnectionBar
          serverUrl={state.serverUrl}
          allowPrivateHost={state.allowPrivateHost}
          dataSource={state.dataSource}
          serverInfo={serverInfo}
          bucketCount={Object.keys(state.buckets).length}
          eventCount={analytics.totalEventCount}
          syncing={syncing}
          connectionError={connectionError}
          onServerUrlChange={(serverUrl) =>
            setState((prev) => ({ ...prev, serverUrl }))
          }
          onAllowPrivateHostChange={(allowPrivateHost) =>
            setState((prev) => ({ ...prev, allowPrivateHost }))
          }
          onConnectAndSync={() => void handleConnectAndSync()}
          onRefreshSync={handleRefreshSync}
          onDisconnect={() => void handleDisconnect()}
          onImportBucketsFile={handleImportBucketsFile}
          onImportIsolatedSampleExport={handleImportIsolatedSampleExport}
        />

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
            onClearAllLoadedBuckets={handleClearAllLoadedBuckets}
          />
        )}
      </main>

      {/* On-Demand Local-Only Focus Coach Slide-Over Drawer */}
      <FocusCoachDrawer
        open={coachOpen}
        state={state}
        analytics={analytics}
        resetNonce={aiResetNonce}
        onClose={() => setCoachOpen(false)}
        onSaveSuggestedRule={handleSaveRule}
        requireRuntimeFn={requireRuntimeFn}
      />
    </div>
  );
};
