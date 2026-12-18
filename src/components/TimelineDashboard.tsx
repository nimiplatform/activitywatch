import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Clock,
  Download,
  Flame,
  Layers,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Upload,
} from 'lucide-react';
import {
  formatClockTimer,
  formatDurationShort,
  formatTimeOfDay,
  getClassifiedEventsForDate,
} from '@/core/classifier';
import { redactText } from '@/core/redaction';
import type {
  ActiveFocusTimer,
  AwBucket,
  BucketType,
  CategoryRule,
  ClassifiedTimelineEvent,
  DayAnalytics,
  RedactionSettings,
} from '@/core/types';

interface TimelineDashboardProps {
  readonly buckets: Readonly<Record<string, AwBucket>>;
  readonly rules: readonly CategoryRule[];
  readonly redaction: RedactionSettings;
  readonly selectedDate: string;
  readonly analytics: DayAnalytics;
  readonly focusTimer: ActiveFocusTimer;
  readonly onNavigateToRules: () => void;
  readonly onUpdateFocusTimer: (patch: Partial<ActiveFocusTimer>) => void;
  readonly onLogFocusSession: (durationSeconds: number, label: string, appTag: string) => void;
  readonly onExportBuckets: () => void;
  readonly onImportBucketsFile: (jsonText: string) => void;
  readonly importNotice: { readonly type: 'ok' | 'error'; readonly message: string } | null;
}

const TRACK_CONFIG: readonly {
  readonly type: BucketType;
  readonly label: string;
  readonly subtitle: string;
}[] = [
  { type: 'currentwindow', label: 'Window Activity', subtitle: 'aw-watcher-window' },
  { type: 'afkstatus', label: 'AFK / Active', subtitle: 'aw-watcher-afk' },
  { type: 'web.tab.current', label: 'Browser Tabs', subtitle: 'aw-watcher-web' },
  { type: 'focus.session', label: 'Focus Sessions', subtitle: 'aw-focus-timer' },
];

export const TimelineDashboard: React.FC<TimelineDashboardProps> = ({
  buckets,
  rules,
  redaction,
  selectedDate,
  analytics,
  focusTimer,
  onNavigateToRules,
  onUpdateFocusTimer,
  onLogFocusSession,
  onExportBuckets,
  onImportBucketsFile,
  importNotice,
}) => {
  const [zoomMode, setZoomMode] = useState<'workday' | 'fullday'>('workday');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<ClassifiedTimelineEvent | null>(null);
  const [scrubMinutes, setScrubMinutes] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const classifiedEvents = useMemo(
    () => getClassifiedEventsForDate(buckets, rules, selectedDate),
    [buckets, rules, selectedDate],
  );

  const activeRuleCount = useMemo(
    () => rules.filter((r) => r.enabled).length,
    [rules],
  );

  // Timeline coordinate window in local minutes from midnight
  const { startHour, endHour } = useMemo(() => {
    if (zoomMode === 'fullday') {
      return { startHour: 0, endHour: 24 };
    }
    if (classifiedEvents.length === 0) {
      return { startHour: 8, endHour: 19 };
    }
    let minH = 8;
    let maxH = 19;
    for (const ev of classifiedEvents) {
      const sh = new Date(ev.startMs).getHours();
      const eh = Math.min(24, new Date(ev.endMs).getHours() + 1);
      if (sh < minH) minH = sh;
      if (eh > maxH) maxH = eh;
    }
    return { startHour: Math.max(0, minH), endHour: Math.min(24, Math.max(minH + 4, maxH)) };
  }, [zoomMode, classifiedEvents]);

  const spanMinutes = (endHour - startHour) * 60;
  const svgWidth = 920;
  const labelMargin = 148;
  const plotWidth = svgWidth - labelMargin - 16;
  const trackHeight = 30;
  const trackGap = 12;
  const topAxisHeight = 26;
  const svgHeight =
    topAxisHeight + TRACK_CONFIG.length * (trackHeight + trackGap) + 12;

  const toX = (ms: number): number => {
    const d = new Date(ms);
    const mins = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    const clamped = Math.max(startHour * 60, Math.min(endHour * 60, mins));
    return labelMargin + ((clamped - startHour * 60) / spanMinutes) * plotWidth;
  };

  const hourTicks = useMemo(() => {
    const step = spanMinutes > 720 ? 2 : 1;
    const ticks: number[] = [];
    for (let h = startHour; h <= endHour; h += step) {
      ticks.push(h);
    }
    return ticks;
  }, [startHour, endHour, spanMinutes]);

  const handleSvgMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = ((event.clientX - rect.left) / rect.width) * svgWidth;
    if (relX < labelMargin || relX > labelMargin + plotWidth) {
      setScrubMinutes(null);
      return;
    }
    const mins = startHour * 60 + ((relX - labelMargin) / plotWidth) * spanMinutes;
    setScrubMinutes(Math.round(mins));
  };

  // Donut Chart geometry
  const donutSegments = useMemo(() => {
    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return analytics.categoryBreakdown.map((item) => {
      const fraction =
        analytics.activeSeconds > 0 ? item.seconds / analytics.activeSeconds : 0;
      const length = fraction * circumference;
      const seg = {
        ...item,
        radius,
        circumference,
        dashArray: `${Math.max(0, length - 1.5)} ${circumference}`,
        dashOffset: -offset,
      };
      offset += length;
      return seg;
    });
  }, [analytics]);

  const maxHourlySeconds = useMemo(
    () => Math.max(1800, ...analytics.hourlyBuckets.map((h) => h.activeSeconds)),
    [analytics.hourlyBuckets],
  );

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBucketsFile(reader.result);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const inspectedEvent = selectedEvent ?? classifiedEvents[0] ?? null;

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="aw-card p-4">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--aw-text-muted)' }}>
            <span>Active Time</span>
            <Clock className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
          </div>
          <div className="aw-mono mt-1.5 text-2xl font-bold tracking-tight">
            {formatDurationShort(analytics.activeSeconds)}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
            <span>AFK {formatDurationShort(analytics.afkSeconds)}</span>
            <span>·</span>
            <span>{analytics.contextSwitches} switches</span>
          </div>
        </div>

        <div className="aw-card p-4">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--aw-text-muted)' }}>
            <span>Deep Focus Score</span>
            <Flame className="h-4 w-4" style={{ color: 'var(--aw-emerald)' }} />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className="aw-mono text-2xl font-bold tracking-tight"
              style={{ color: 'var(--aw-emerald)' }}
              data-testid="aw-focus-score"
            >
              {analytics.deepFocusScore}%
            </span>
            <span className="text-xs" style={{ color: 'var(--aw-text-muted)' }}>
              ({formatDurationShort(analytics.deepFocusSeconds)})
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
            Longest streak: {formatDurationShort(analytics.longestFocusStreakSeconds)}
          </div>
        </div>

        <div className="aw-card p-4">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--aw-text-muted)' }}>
            <span>Top Category</span>
            <Layers className="h-4 w-4" style={{ color: analytics.topCategory?.color ?? 'var(--aw-accent)' }} />
          </div>
          <div className="mt-1.5 flex items-center gap-2 truncate">
            {analytics.topCategory && (
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: analytics.topCategory.color }}
              />
            )}
            <span className="truncate text-lg font-bold tracking-tight">
              {analytics.topCategory ? analytics.topCategory.path : 'No Activity'}
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
            {analytics.topCategory
              ? `${formatDurationShort(analytics.topCategory.seconds)} · ${analytics.topCategory.percent}% of active time`
              : 'Log a focus block or import buckets'}
          </div>
        </div>

        <button
          type="button"
          onClick={onNavigateToRules}
          className="aw-card p-4 text-left transition hover:border-[var(--aw-accent)]"
        >
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--aw-text-muted)' }}>
            <span>Active Category Rules</span>
            <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className="aw-mono text-2xl font-bold tracking-tight"
              style={{ color: 'var(--aw-accent)' }}
              data-testid="aw-rule-count"
            >
              {activeRuleCount}
            </span>
            <span className="text-xs" style={{ color: 'var(--aw-text-muted)' }}>
              of {rules.length} regex rules
            </span>
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
            Click to edit RegExp classification rules
          </div>
        </button>
      </div>

      {/* Interactive Multi-Track Day Timeline SVG Scrubber */}
      <section className="aw-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
              <span>Multi-Track Day Timeline ({selectedDate})</span>
            </h2>
            <p className="text-xs" style={{ color: 'var(--aw-text-muted)' }}>
              Hover to scrub time across local watchers · Click any block to inspect its classification
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {categoryFilter && (
              <button
                type="button"
                onClick={() => setCategoryFilter(null)}
                className="rounded-md border px-2.5 py-1 text-xs font-medium"
                style={{
                  borderColor: 'var(--aw-accent-border)',
                  backgroundColor: 'var(--aw-accent-soft)',
                  color: 'var(--aw-accent)',
                }}
              >
                Filter: {categoryFilter} ×
              </button>
            )}
            <div
              className="inline-flex rounded-lg border p-0.5 text-xs"
              style={{ borderColor: 'var(--aw-border)', backgroundColor: 'var(--aw-surface-muted)' }}
            >
              <button
                type="button"
                onClick={() => setZoomMode('workday')}
                className="rounded-md px-2.5 py-1 font-medium transition"
                style={
                  zoomMode === 'workday'
                    ? { backgroundColor: 'var(--aw-accent)', color: '#ffffff' }
                    : { color: 'var(--aw-text-muted)' }
                }
              >
                Workday
              </button>
              <button
                type="button"
                onClick={() => setZoomMode('fullday')}
                className="rounded-md px-2.5 py-1 font-medium transition"
                style={
                  zoomMode === 'fullday'
                    ? { backgroundColor: 'var(--aw-accent)', color: '#ffffff' }
                    : { color: 'var(--aw-text-muted)' }
                }
              >
                24h Full
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[640px] select-none"
            role="img"
            aria-label="ActivityWatch multi-track day timeline scrubber"
            onMouseMove={handleSvgMouseMove}
            onMouseLeave={() => setScrubMinutes(null)}
          >
            {/* Hour Grid Lines & Labels */}
            {hourTicks.map((hour) => {
              const x = labelMargin + (((hour - startHour) * 60) / spanMinutes) * plotWidth;
              return (
                <g key={hour}>
                  <line
                    x1={x}
                    y1={topAxisHeight - 4}
                    x2={x}
                    y2={svgHeight - 6}
                    stroke="var(--aw-grid-line)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={x}
                    y={15}
                    textAnchor="middle"
                    fill="var(--aw-text-subtle)"
                    fontSize="10"
                    className="aw-mono"
                  >
                    {String(hour).padStart(2, '0')}:00
                  </text>
                </g>
              );
            })}

            {/* Watcher Tracks */}
            {TRACK_CONFIG.map((track, idx) => {
              const y = topAxisHeight + idx * (trackHeight + trackGap);
              const trackEvents = classifiedEvents.filter(
                (ev) => ev.bucketType === track.type,
              );

              return (
                <g key={track.type}>
                  <text
                    x={6}
                    y={y + 13}
                    fill="var(--aw-text)"
                    fontSize="11.5"
                    fontWeight="600"
                  >
                    {track.label}
                  </text>
                  <text
                    x={6}
                    y={y + 25}
                    fill="var(--aw-text-subtle)"
                    fontSize="9.5"
                    className="aw-mono"
                  >
                    {track.subtitle}
                  </text>

                  <rect
                    x={labelMargin}
                    y={y}
                    width={plotWidth}
                    height={trackHeight}
                    rx={6}
                    fill="var(--aw-track-bg)"
                  />

                  {trackEvents.map((item) => {
                    const x1 = toX(item.startMs);
                    const x2 = toX(item.endMs);
                    const width = Math.max(4, x2 - x1);
                    const dimmed =
                      categoryFilter !== null &&
                      track.type !== 'afkstatus' &&
                      item.classification.categoryPath !== categoryFilter;
                    const isSelected = inspectedEvent?.event.id === item.event.id;
                    const displayTitle = redactText(
                      String(
                        item.event.data.title ??
                          item.event.data.label ??
                          item.event.data.status ??
                          item.event.data.app ??
                          '',
                      ),
                      redaction,
                    ).text;

                    return (
                      <rect
                        key={`${item.bucketId}-${item.event.id}`}
                        x={x1}
                        y={y + 3}
                        width={width}
                        height={trackHeight - 6}
                        rx={4}
                        fill={item.classification.color}
                        fillOpacity={dimmed ? 0.2 : isSelected ? 1 : 0.86}
                        stroke={isSelected ? 'var(--aw-text)' : 'transparent'}
                        strokeWidth={isSelected ? 1.6 : 0}
                        className="cursor-pointer transition-opacity"
                        onClick={() => setSelectedEvent(item)}
                      >
                        <title>
                          {`${formatTimeOfDay(item.startMs)}–${formatTimeOfDay(item.endMs)} (${formatDurationShort(item.event.duration)}) · ${item.classification.categoryPath}: ${displayTitle}`}
                        </title>
                      </rect>
                    );
                  })}
                </g>
              );
            })}

            {/* Interactive Scrubber Cursor */}
            {scrubMinutes !== null && (
              <g pointerEvents="none">
                {(() => {
                  const sx =
                    labelMargin +
                    ((scrubMinutes - startHour * 60) / spanMinutes) * plotWidth;
                  const hh = String(Math.floor(scrubMinutes / 60)).padStart(2, '0');
                  const mm = String(scrubMinutes % 60).padStart(2, '0');
                  return (
                    <>
                      <line
                        x1={sx}
                        y1={topAxisHeight - 6}
                        x2={sx}
                        y2={svgHeight - 4}
                        stroke="var(--aw-accent)"
                        strokeWidth="1.5"
                      />
                      <rect
                        x={Math.min(svgWidth - 52, Math.max(labelMargin, sx - 22))}
                        y={1}
                        width="44"
                        height="17"
                        rx="4"
                        fill="var(--aw-accent)"
                      />
                      <text
                        x={Math.min(svgWidth - 30, Math.max(labelMargin + 22, sx))}
                        y={12.5}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="9.5"
                        fontWeight="600"
                        className="aw-mono"
                      >
                        {hh}:{mm}
                      </text>
                    </>
                  );
                })()}
              </g>
            )}
          </svg>
        </div>

        {/* Selected Timeline Event Inspector Bar */}
        {inspectedEvent && (
          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
            style={{
              borderColor: 'var(--aw-border)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: inspectedEvent.classification.color }}
              />
              <span className="aw-mono shrink-0 font-semibold">
                {formatTimeOfDay(inspectedEvent.startMs)}–{formatTimeOfDay(inspectedEvent.endMs)}
              </span>
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--aw-surface-elevated)',
                  color: 'var(--aw-text)',
                }}
              >
                {inspectedEvent.classification.categoryPath}
              </span>
              <span className="truncate" style={{ color: 'var(--aw-text-muted)' }}>
                {redactText(
                  String(
                    inspectedEvent.event.data.title ??
                      inspectedEvent.event.data.label ??
                      inspectedEvent.event.data.status ??
                      inspectedEvent.event.data.app ??
                      'Activity block',
                  ),
                  redaction,
                ).text}
              </span>
            </div>
            <span className="aw-mono shrink-0 font-semibold" style={{ color: 'var(--aw-accent)' }}>
              {formatDurationShort(inspectedEvent.event.duration)}
            </span>
          </div>
        )}
      </section>

      {/* Donut Category Breakdown + Hourly Heatmap Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Donut Category Breakdown SVG */}
        <section className="aw-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Category Breakdown</h3>
            <span className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
              Click a category to highlight timeline
            </span>
          </div>

          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <svg
              viewBox="0 0 180 180"
              className="h-44 w-44 shrink-0"
              role="img"
              aria-label="Category duration donut chart"
            >
              <circle
                cx="90"
                cy="90"
                r="64"
                fill="none"
                stroke="var(--aw-track-bg)"
                strokeWidth="22"
              />
              {donutSegments.map((seg) => (
                <circle
                  key={seg.id}
                  cx="90"
                  cy="90"
                  r={seg.radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={categoryFilter === seg.path ? 25 : 22}
                  strokeDasharray={seg.dashArray}
                  strokeDashoffset={seg.dashOffset}
                  transform="rotate(-90 90 90)"
                  className="cursor-pointer transition-all"
                  onClick={() =>
                    setCategoryFilter((prev) => (prev === seg.path ? null : seg.path))
                  }
                >
                  <title>
                    {`${seg.path}: ${formatDurationShort(seg.seconds)} (${seg.percent}%)`}
                  </title>
                </circle>
              ))}
              <text
                x="90"
                y="86"
                textAnchor="middle"
                fill="var(--aw-text)"
                fontSize="16"
                fontWeight="700"
                className="aw-mono"
              >
                {formatDurationShort(analytics.activeSeconds)}
              </text>
              <text
                x="90"
                y="104"
                textAnchor="middle"
                fill="var(--aw-text-subtle)"
                fontSize="10"
              >
                Active Total
              </text>
            </svg>

            <div className="w-full flex-1 space-y-1.5 text-xs">
              {analytics.categoryBreakdown.length === 0 ? (
                <p style={{ color: 'var(--aw-text-subtle)' }}>
                  No categorized events on {selectedDate}.
                </p>
              ) : (
                analytics.categoryBreakdown.map((cat) => {
                  const active = categoryFilter === cat.path;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() =>
                        setCategoryFilter((prev) => (prev === cat.path ? null : cat.path))
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition"
                      style={{
                        borderColor: active ? cat.color : 'transparent',
                        backgroundColor: active
                          ? 'var(--aw-surface-elevated)'
                          : 'var(--aw-surface-muted)',
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="truncate font-medium">{cat.path}</span>
                      </span>
                      <span className="aw-mono shrink-0 text-[11px]" style={{ color: 'var(--aw-text-muted)' }}>
                        {formatDurationShort(cat.seconds)} ({cat.percent}%)
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* 24-Hour Activity & Deep Focus Heatmap SVG */}
        <section className="aw-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Hourly Focus Intensity (00–23h)</h3>
            <span className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
              Solid = Deep Focus · Soft = Other Active
            </span>
          </div>

          <svg
            viewBox="0 0 520 185"
            className="h-44 w-full"
            role="img"
            aria-label="Hourly activity and deep focus heatmap"
          >
            {analytics.hourlyBuckets.map((slot) => {
              const colWidth = 19;
              const gap = 2.2;
              const x = 8 + slot.hour * (colWidth + gap);
              const maxBarH = 132;
              const totalH =
                slot.activeSeconds > 0
                  ? Math.max(4, (slot.activeSeconds / maxHourlySeconds) * maxBarH)
                  : 3;
              const focusH =
                slot.deepFocusSeconds > 0
                  ? Math.max(3, (slot.deepFocusSeconds / maxHourlySeconds) * maxBarH)
                  : 0;
              const baseline = 152;

              return (
                <g key={slot.hour}>
                  <rect
                    x={x}
                    y={baseline - totalH}
                    width={colWidth}
                    height={totalH}
                    rx={3}
                    fill={slot.activeSeconds > 0 ? slot.dominantColor : 'var(--aw-track-bg)'}
                    fillOpacity={slot.activeSeconds > 0 ? 0.35 : 0.7}
                  >
                    <title>
                      {`${String(slot.hour).padStart(2, '0')}:00 — Active ${formatDurationShort(slot.activeSeconds)}, Deep Focus ${formatDurationShort(slot.deepFocusSeconds)} (${slot.dominantCategory})`}
                    </title>
                  </rect>
                  {focusH > 0 && (
                    <rect
                      x={x}
                      y={baseline - focusH}
                      width={colWidth}
                      height={focusH}
                      rx={3}
                      fill={slot.dominantColor}
                      fillOpacity={0.95}
                    />
                  )}
                  {slot.hour % 3 === 0 && (
                    <text
                      x={x + colWidth / 2}
                      y={170}
                      textAnchor="middle"
                      fill="var(--aw-text-subtle)"
                      fontSize="9.5"
                      className="aw-mono"
                    >
                      {String(slot.hour).padStart(2, '0')}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </section>
      </div>

      {/* Live Local Focus Session Timer + ActivityWatch Bucket JSON Portability */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="aw-card p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Timer className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
              <span>Local Focus Session Timer</span>
            </h3>
            <span
              className="aw-mono rounded-lg px-2.5 py-1 text-base font-bold"
              style={{
                backgroundColor: focusTimer.running
                  ? 'var(--aw-emerald-soft)'
                  : 'var(--aw-surface-muted)',
                color: focusTimer.running ? 'var(--aw-emerald)' : 'var(--aw-text)',
              }}
              data-testid="aw-timer-display"
            >
              {formatClockTimer(focusTimer.elapsedSeconds)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              value={focusTimer.label}
              onChange={(e) => onUpdateFocusTimer({ label: e.target.value })}
              placeholder="Focus session title..."
              aria-label="Focus session title"
              className="aw-input px-3 py-2 text-xs sm:col-span-2"
            />
            <input
              type="text"
              value={focusTimer.appTag}
              onChange={(e) => onUpdateFocusTimer({ appTag: e.target.value })}
              placeholder="App tag (e.g. VS Code)"
              aria-label="Focus app tag"
              className="aw-input px-3 py-2 text-xs"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onUpdateFocusTimer({
                  running: !focusTimer.running,
                  startedAt: !focusTimer.running
                    ? (focusTimer.startedAt ?? new Date().toISOString())
                    : focusTimer.startedAt,
                })
              }
              data-testid="aw-timer-toggle-btn"
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-95"
              style={{ backgroundColor: 'var(--aw-accent)' }}
            >
              {focusTimer.running ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Start Focus</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={focusTimer.elapsedSeconds < 5}
              onClick={() =>
                onLogFocusSession(
                  Math.max(60, focusTimer.elapsedSeconds),
                  focusTimer.label.trim() || 'Deep Focus Block',
                  focusTimer.appTag.trim() || 'VS Code',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:opacity-50"
              style={{
                borderColor: 'var(--aw-accent-border)',
                backgroundColor: 'var(--aw-accent-soft)',
                color: 'var(--aw-accent)',
              }}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>Log Elapsed</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onLogFocusSession(
                  25 * 60,
                  focusTimer.label.trim() || '25m Deep Focus Sprint',
                  focusTimer.appTag.trim() || 'VS Code',
                )
              }
              data-testid="aw-log-25m-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition hover:border-[var(--aw-accent)]"
              style={{ borderColor: 'var(--aw-border-strong)' }}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>Log +25m Block</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateFocusTimer({ running: false, startedAt: null, elapsedSeconds: 0 })
              }
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-medium transition hover:opacity-80"
              style={{ borderColor: 'var(--aw-border)', color: 'var(--aw-text-muted)' }}
              aria-label="Reset focus timer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </section>

        {/* Bucket JSON Import / Export Card */}
        <section className="aw-card flex flex-col justify-between p-4">
          <div>
            <h3 className="text-sm font-semibold">ActivityWatch Bucket JSON</h3>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--aw-text-muted)' }}>
              Export or import authentic <code className="aw-mono">aw-buckets-export.json</code>{' '}
              files directly on this device. Active PII redaction is automatically applied on export.
            </p>
          </div>

          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportBuckets}
                data-testid="aw-export-json-btn"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition hover:border-[var(--aw-accent)]"
                style={{
                  borderColor: 'var(--aw-border-strong)',
                  backgroundColor: 'var(--aw-surface-muted)',
                }}
              >
                <Download className="h-3.5 w-3.5" style={{ color: 'var(--aw-accent)' }} />
                <span>Export JSON</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                data-testid="aw-import-json-btn"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition hover:border-[var(--aw-accent)]"
                style={{
                  borderColor: 'var(--aw-border-strong)',
                  backgroundColor: 'var(--aw-surface-muted)',
                }}
              >
                <Upload className="h-3.5 w-3.5" style={{ color: 'var(--aw-accent)' }} />
                <span>Import JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            {importNotice && (
              <div
                className="rounded-lg border px-2.5 py-1.5 text-[11px]"
                style={{
                  borderColor:
                    importNotice.type === 'ok'
                      ? 'var(--aw-accent-border)'
                      : 'var(--aw-danger)',
                  backgroundColor:
                    importNotice.type === 'ok'
                      ? 'var(--aw-accent-soft)'
                      : 'var(--aw-danger-soft)',
                  color:
                    importNotice.type === 'ok' ? 'var(--aw-accent)' : 'var(--aw-danger)',
                }}
              >
                {importNotice.message}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
