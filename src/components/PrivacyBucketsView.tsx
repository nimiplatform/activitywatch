import React, { useMemo, useState } from 'react';
import {
  Database,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import {
  classifyEvent,
  compileRuleRegex,
  formatDurationShort,
  formatTimeOfDay,
  toLocalDateKey,
} from '@/core/classifier';
import { countBucketRedactions, redactEvent } from '@/core/redaction';
import type {
  AwBucket,
  CategoryRule,
  RedactionSettings,
} from '@/core/types';

interface PrivacyBucketsViewProps {
  readonly buckets: Readonly<Record<string, AwBucket>>;
  readonly rules: readonly CategoryRule[];
  readonly redaction: RedactionSettings;
  readonly selectedDate: string;
  readonly onUpdateRedaction: (next: RedactionSettings) => void;
  readonly onDeleteEvent: (bucketId: string, eventId: string) => void;
  readonly onPurgeTimeRange: (
    bucketId: string,
    fromTime: string,
    toTime: string,
  ) => number;
  readonly onClearBucket: (bucketId: string) => void;
  readonly onClearAllLoadedBuckets: () => void;
}

export const PrivacyBucketsView: React.FC<PrivacyBucketsViewProps> = ({
  buckets,
  rules,
  redaction,
  selectedDate,
  onUpdateRedaction,
  onDeleteEvent,
  onPurgeTimeRange,
  onClearBucket,
  onClearAllLoadedBuckets,
}) => {
  const bucketList = useMemo(() => Object.values(buckets), [buckets]);
  const [activeBucketId, setActiveBucketId] = useState<string>(
    bucketList[0]?.id ?? '',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [previewRedacted, setPreviewRedacted] = useState(true);
  const [newPattern, setNewPattern] = useState('');
  const [patternError, setPatternError] = useState<string | null>(null);
  const [purgeFrom, setPurgeFrom] = useState('12:00');
  const [purgeTo, setPurgeTo] = useState('13:00');
  const [purgeNotice, setPurgeNotice] = useState<string | null>(null);

  const selectedBucket =
    buckets[activeBucketId] ?? bucketList[0] ?? null;

  const totalRedactions = useMemo(
    () => countBucketRedactions(buckets, redaction),
    [buckets, redaction],
  );

  const visibleEvents = useMemo(() => {
    if (!selectedBucket) return [];
    const q = searchQuery.trim().toLowerCase();
    return selectedBucket.events.filter((ev) => {
      if (toLocalDateKey(ev.timestamp) !== selectedDate) return false;
      if (!q) return true;
      const haystack = JSON.stringify(ev.data).toLowerCase();
      return haystack.includes(q);
    });
  }, [selectedBucket, searchQuery, selectedDate]);

  const handleAddCustomPattern = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = newPattern.trim();
    if (!trimmed) return;
    const check = compileRuleRegex(trimmed, true);
    if (check.error) {
      setPatternError(check.error);
      return;
    }
    setPatternError(null);
    if (!redaction.customPatterns.includes(trimmed)) {
      onUpdateRedaction({
        ...redaction,
        customPatterns: [...redaction.customPatterns, trimmed],
      });
    }
    setNewPattern('');
  };

  const handleRemoveCustomPattern = (pattern: string) => {
    onUpdateRedaction({
      ...redaction,
      customPatterns: redaction.customPatterns.filter((p) => p !== pattern),
    });
  };

  const handlePurgeRange = () => {
    if (!selectedBucket) return;
    const removed = onPurgeTimeRange(selectedBucket.id, purgeFrom, purgeTo);
    setPurgeNotice(
      removed > 0
        ? `Purged ${removed} event${removed === 1 ? '' : 's'} between ${purgeFrom} and ${purgeTo} from ${selectedBucket.id}.`
        : `No events matched ${purgeFrom}–${purgeTo} in ${selectedBucket.id}.`,
    );
  };

  return (
    <div className="space-y-5">
      {/* Privacy & PII Redaction Engine Card */}
      <section className="aw-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Shield className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
              <span>Local PII &amp; Window-Title Redaction Filter</span>
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--aw-text-muted)' }}>
              Scrubs emails, sensitive URL query/path segments, API tokens, and custom private terms locally before JSON export or on-device AI analysis.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              className="aw-mono rounded-full border px-2.5 py-1 text-xs font-semibold"
              style={{
                borderColor: 'var(--aw-accent-border)',
                backgroundColor: 'var(--aw-accent-soft)',
                color: 'var(--aw-accent)',
              }}
              data-testid="aw-redaction-count"
            >
              {totalRedactions} fields scrubbed
            </span>
            <button
              type="button"
              onClick={() => setPreviewRedacted((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
              style={{ borderColor: 'var(--aw-border-strong)' }}
            >
              {previewRedacted ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Preview: Redacted</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Preview: Raw Local</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <label
              className="flex items-center gap-2 rounded-lg border px-3 py-2"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={redaction.enabled}
                onChange={(e) =>
                  onUpdateRedaction({ ...redaction, enabled: e.target.checked })
                }
              />
              <span className="font-medium">Enable Export Redaction</span>
            </label>

            <label
              className="flex items-center gap-2 rounded-lg border px-3 py-2"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={redaction.redactEmails}
                onChange={(e) =>
                  onUpdateRedaction({ ...redaction, redactEmails: e.target.checked })
                }
              />
              <span>Scrub Email Addresses</span>
            </label>

            <label
              className="flex items-center gap-2 rounded-lg border px-3 py-2"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={redaction.redactUrls}
                onChange={(e) =>
                  onUpdateRedaction({ ...redaction, redactUrls: e.target.checked })
                }
              />
              <span>Strip URL Paths &amp; Queries</span>
            </label>

            <label
              className="flex items-center gap-2 rounded-lg border px-3 py-2"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={redaction.redactTokensAndKeys}
                onChange={(e) =>
                  onUpdateRedaction({
                    ...redaction,
                    redactTokensAndKeys: e.target.checked,
                  })
                }
              />
              <span>Scrub API Keys &amp; Tokens</span>
            </label>
          </div>

          <div className="space-y-2 text-xs">
            <form onSubmit={handleAddCustomPattern} className="flex items-center gap-2">
              <input
                type="text"
                value={newPattern}
                onChange={(e) => setNewPattern(e.target.value)}
                placeholder="Add custom redaction regex (e.g. client-x|medical)"
                aria-label="Custom redaction regex pattern"
                data-testid="aw-custom-redaction-input"
                className="aw-input aw-mono flex-1 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--aw-accent)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
            {patternError && (
              <p className="text-[11px]" style={{ color: 'var(--aw-danger)' }}>
                {patternError}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {redaction.customPatterns.map((pattern) => (
                <span
                  key={pattern}
                  className="aw-mono inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: 'var(--aw-border-strong)',
                    backgroundColor: 'var(--aw-surface-muted)',
                  }}
                >
                  <span>/{pattern}/i</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomPattern(pattern)}
                    aria-label={`Remove redaction pattern ${pattern}`}
                    className="hover:opacity-75"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Raw Local Event Bucket Inspector */}
      <section className="aw-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
            <h3 className="text-sm font-semibold">Raw Local Event Buckets</h3>
          </div>

          <button
            type="button"
            onClick={onClearAllLoadedBuckets}
            data-testid="aw-clear-loaded-buckets-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:border-[var(--aw-danger)]"
            style={{ borderColor: 'var(--aw-border-strong)' }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Clear Loaded Buckets</span>
          </button>
        </div>

        {/* Bucket Selector Tabs */}
        <div className="mb-3 flex flex-wrap gap-2">
          {bucketList.map((bucket) => {
            const isActive = selectedBucket?.id === bucket.id;
            const dayCount = bucket.events.filter(
              (ev) => toLocalDateKey(ev.timestamp) === selectedDate,
            ).length;
            return (
              <button
                key={bucket.id}
                type="button"
                onClick={() => {
                  setActiveBucketId(bucket.id);
                  setPurgeNotice(null);
                }}
                className="rounded-lg border px-3 py-1.5 text-left text-xs transition"
                style={{
                  borderColor: isActive ? 'var(--aw-accent)' : 'var(--aw-border)',
                  backgroundColor: isActive
                    ? 'var(--aw-accent-soft)'
                    : 'var(--aw-surface-muted)',
                }}
              >
                <div className="aw-mono font-semibold">{bucket.id}</div>
                <div className="text-[10px]" style={{ color: 'var(--aw-text-subtle)' }}>
                  {bucket.type} · {dayCount} events today
                </div>
              </button>
            );
          })}
        </div>

        {/* Search & Time-Range Purge Toolbar */}
        {selectedBucket && (
          <div
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs"
            style={{
              borderColor: 'var(--aw-border)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--aw-text-subtle)' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter bucket events by app, title, or URL..."
                aria-label="Filter bucket events"
                className="aw-input w-full py-1.5 pr-3 pl-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px]" style={{ color: 'var(--aw-text-muted)' }}>
                Purge range:
              </span>
              <input
                type="time"
                value={purgeFrom}
                onChange={(e) => setPurgeFrom(e.target.value)}
                aria-label="Purge start time"
                className="aw-input aw-mono px-2 py-1 text-xs"
              />
              <span>–</span>
              <input
                type="time"
                value={purgeTo}
                onChange={(e) => setPurgeTo(e.target.value)}
                aria-label="Purge end time"
                className="aw-input aw-mono px-2 py-1 text-xs"
              />
              <button
                type="button"
                onClick={handlePurgeRange}
                data-testid="aw-purge-range-btn"
                className="rounded-lg border px-2.5 py-1 text-xs font-medium"
                style={{
                  borderColor: 'var(--aw-danger)',
                  color: 'var(--aw-danger)',
                  backgroundColor: 'var(--aw-danger-soft)',
                }}
              >
                Purge Window
              </button>
              <button
                type="button"
                onClick={() => onClearBucket(selectedBucket.id)}
                className="rounded-lg border px-2.5 py-1 text-xs font-medium"
                style={{
                  borderColor: 'var(--aw-border-strong)',
                  color: 'var(--aw-text-muted)',
                }}
              >
                Clear Bucket
              </button>
            </div>
          </div>
        )}

        {purgeNotice && (
          <div
            className="mb-3 rounded-lg border px-3 py-2 text-xs"
            style={{
              borderColor: 'var(--aw-accent-border)',
              backgroundColor: 'var(--aw-accent-soft)',
              color: 'var(--aw-accent)',
            }}
          >
            {purgeNotice}
          </div>
        )}

        {/* Events Table */}
        <div className="aw-scrollbar overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr
                className="border-b text-[11px] uppercase tracking-wide"
                style={{
                  borderColor: 'var(--aw-border)',
                  color: 'var(--aw-text-subtle)',
                }}
              >
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Duration</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3">App / Status</th>
                <th className="py-2 pr-3">Title / URL</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleEvents.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-6 text-center"
                    style={{ color: 'var(--aw-text-subtle)' }}
                  >
                    No local events in this bucket for {selectedDate}.
                  </td>
                </tr>
              ) : (
                visibleEvents.map((ev) => {
                  const redacted = redactEvent(ev, redaction);
                  const shown = previewRedacted ? redacted.event : ev;
                  const cls =
                    selectedBucket?.type === 'afkstatus'
                      ? {
                          categoryPath:
                            ev.data.status === 'afk' ? 'AFK' : 'Active',
                          color:
                            ev.data.status === 'afk' ? '#64748b' : '#10b981',
                        }
                      : classifyEvent(ev, rules);
                  const appOrStatus = String(
                    shown.data.app ?? shown.data.status ?? '—',
                  );
                  const titleOrUrl = String(
                    shown.data.title ??
                      shown.data.label ??
                      shown.data.url ??
                      '—',
                  );

                  return (
                    <tr
                      key={ev.id}
                      className="border-b transition hover:bg-[var(--aw-surface-muted)]"
                      style={{ borderColor: 'var(--aw-border)' }}
                    >
                      <td className="aw-mono whitespace-nowrap py-2 pr-3 font-medium">
                        {formatTimeOfDay(ev.timestamp)}
                      </td>
                      <td className="aw-mono whitespace-nowrap py-2 pr-3">
                        {formatDurationShort(ev.duration)}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: cls.color }}
                          />
                          <span>{cls.categoryPath}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 font-medium">
                        {appOrStatus}
                      </td>
                      <td className="max-w-md py-2 pr-3">
                        <div className="truncate" title={titleOrUrl}>
                          {titleOrUrl}
                        </div>
                        {typeof shown.data.url === 'string' && shown.data.url && (
                          <div
                            className="aw-mono truncate text-[10px]"
                            style={{ color: 'var(--aw-text-subtle)' }}
                          >
                            {shown.data.url}
                          </div>
                        )}
                        {redacted.redactionsCount > 0 && (
                          <span
                            className="mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{
                              backgroundColor: 'var(--aw-accent-soft)',
                              color: 'var(--aw-accent)',
                            }}
                          >
                            {redacted.redactionsCount} PII match
                            {redacted.redactionsCount === 1 ? '' : 'es'} scrubbed
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            selectedBucket && onDeleteEvent(selectedBucket.id, ev.id)
                          }
                          aria-label={`Delete event ${ev.id}`}
                          className="rounded-md border p-1 transition hover:border-[var(--aw-danger)]"
                          style={{
                            borderColor: 'var(--aw-border)',
                            color: 'var(--aw-danger)',
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
