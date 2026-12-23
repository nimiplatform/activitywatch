import React, { useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  RefreshCw,
  Server,
  Unplug,
  Upload,
} from 'lucide-react';
import type { AwDataSource, AwServerInfo } from '@/core/types';

interface ServerConnectionBarProps {
  readonly serverUrl: string;
  readonly allowPrivateHost: boolean;
  readonly dataSource: AwDataSource;
  readonly serverInfo: AwServerInfo | null;
  readonly bucketCount: number;
  readonly eventCount: number;
  readonly syncing: boolean;
  readonly connectionError: string | null;
  readonly onServerUrlChange: (value: string) => void;
  readonly onAllowPrivateHostChange: (allowed: boolean) => void;
  readonly onConnectAndSync: () => void;
  readonly onRefreshSync: () => void;
  readonly onDisconnect: () => void;
  readonly onImportBucketsFile: (jsonText: string) => void;
  readonly onImportIsolatedSampleExport: () => void;
}

export const ServerConnectionBar: React.FC<ServerConnectionBarProps> = ({
  serverUrl,
  allowPrivateHost,
  dataSource,
  serverInfo,
  bucketCount,
  eventCount,
  syncing,
  connectionError,
  onServerUrlChange,
  onAllowPrivateHostChange,
  onConnectAndSync,
  onRefreshSync,
  onDisconnect,
  onImportBucketsFile,
  onImportIsolatedSampleExport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  if (dataSource === 'live-server' && serverInfo) {
    return (
      <section
        data-testid="aw-live-connection-bar"
        className="aw-card mb-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--aw-emerald)' }} />
          <span className="font-semibold">Live aw-server Connected</span>
          <span
            className="aw-mono rounded-md px-2 py-0.5 text-[11px]"
            style={{
              backgroundColor: 'var(--aw-surface-muted)',
              color: 'var(--aw-text-muted)',
            }}
          >
            {serverUrl}
          </span>
          <span style={{ color: 'var(--aw-text-muted)' }}>
            Host <strong className="aw-mono">{serverInfo.hostname}</strong> · v{serverInfo.version}
          </span>
          {serverInfo.testing && (
            <span
              data-testid="aw-testing-mode-badge"
              className="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase"
              style={{
                borderColor: 'var(--aw-accent-border)',
                backgroundColor: 'var(--aw-accent-soft)',
                color: 'var(--aw-accent)',
              }}
            >
              Testing Server
            </span>
          )}
          <span className="aw-mono text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
            {bucketCount} buckets · {eventCount} events
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={onRefreshSync}
            data-testid="aw-sync-now-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:border-[var(--aw-accent)] disabled:opacity-60"
            style={{
              borderColor: 'var(--aw-border-strong)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
          </button>

          <button
            type="button"
            onClick={onDisconnect}
            data-testid="aw-disconnect-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:border-[var(--aw-danger)]"
            style={{
              borderColor: 'var(--aw-border)',
              color: 'var(--aw-text-muted)',
            }}
          >
            <Unplug className="h-3.5 w-3.5" />
            <span>Disconnect</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="aw-connection-panel"
      className="aw-card mb-5 p-4 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Server className="h-4 w-4 shrink-0" style={{ color: 'var(--aw-accent)' }} />
            <h2 className="text-sm font-semibold">
              {connectionError
                ? `ActivityWatch server not detected at ${serverUrl}`
                : 'Connect to Local ActivityWatch Server (aw-server)'}
            </h2>
            {dataSource === 'isolated-sample-export' && (
              <span
                data-testid="aw-sample-export-badge"
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  borderColor: '#f59e0b',
                  backgroundColor: 'rgba(245, 158, 11, 0.14)',
                  color: '#d97706',
                }}
              >
                <FlaskConical className="h-3 w-3" />
                <span>Isolated Sample Export (Synthetic — Not Live aw-server)</span>
              </span>
            )}
            {dataSource === 'imported-export' && (
              <span
                data-testid="aw-imported-export-badge"
                className="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  borderColor: 'var(--aw-accent-border)',
                  backgroundColor: 'var(--aw-accent-soft)',
                  color: 'var(--aw-accent)',
                }}
              >
                Offline aw-buckets-export.json Viewer
              </span>
            )}
          </div>
          <p className="leading-relaxed" style={{ color: 'var(--aw-text-muted)' }}>
            Reads live watcher buckets (<code className="aw-mono">aw-watcher-window_*</code>,{' '}
            <code className="aw-mono">aw-watcher-afk_*</code>,{' '}
            <code className="aw-mono">aw-watcher-web-*</code>) directly from your local{' '}
            <code className="aw-mono">aw-server</code> / <code className="aw-mono">aw-server-rust</code>{' '}
            REST API (<code className="aw-mono">/api/0/</code>). Loopback only by default; zero fake live data.
          </p>
        </div>
      </div>

      {/* Connection Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConnectAndSync();
        }}
        className="mt-3 flex flex-wrap items-center gap-2"
      >
        <input
          type="url"
          value={serverUrl}
          onChange={(e) => onServerUrlChange(e.target.value)}
          placeholder="http://127.0.0.1:5600"
          aria-label="ActivityWatch server URL"
          data-testid="aw-server-url-input"
          className="aw-input aw-mono min-w-[240px] flex-1 px-3 py-2 text-xs"
        />

        <label
          className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px]"
          style={{
            borderColor: 'var(--aw-border)',
            backgroundColor: 'var(--aw-surface-muted)',
          }}
        >
          <input
            type="checkbox"
            checked={allowPrivateHost}
            onChange={(e) => onAllowPrivateHostChange(e.target.checked)}
            data-testid="aw-allow-private-host"
          />
          <span>Allow private LAN host</span>
        </label>

        <button
          type="submit"
          disabled={syncing}
          data-testid="aw-connect-btn"
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
          style={{ backgroundColor: 'var(--aw-accent)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Connecting...' : 'Connect & Sync'}</span>
        </button>
      </form>

      {connectionError && (
        <div
          role="alert"
          data-testid="aw-connection-error"
          className="mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
          style={{
            borderColor: 'var(--aw-danger)',
            backgroundColor: 'var(--aw-danger-soft)',
            color: 'var(--aw-danger)',
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">
              ActivityWatch server not detected at {serverUrl}
            </div>
            <div className="mt-0.5 opacity-90">{connectionError}</div>
            <div className="mt-1 text-[11px] opacity-80">
              Start ActivityWatch (<code className="aw-mono">aw-qt</code>,{' '}
              <code className="aw-mono">aw-server</code>, or{' '}
              <code className="aw-mono">aw-server-rust</code>) locally on port 5600 and retry, or
              inspect an offline bucket JSON export below.
            </div>
          </div>
        </div>
      )}

      {/* Offline Inspection & Explicit Sample Export */}
      <div
        className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
        style={{ borderColor: 'var(--aw-border)' }}
      >
        <span className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
          Offline file inspection (does not require a running daemon):
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="aw-open-export-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:border-[var(--aw-accent)]"
            style={{
              borderColor: 'var(--aw-border-strong)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <Upload className="h-3.5 w-3.5" style={{ color: 'var(--aw-accent)' }} />
            <span>Open aw-buckets-export.json</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleFileChange}
          />

          <button
            type="button"
            onClick={onImportIsolatedSampleExport}
            data-testid="aw-load-sample-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:border-[var(--aw-accent)]"
            style={{
              borderColor: 'var(--aw-border)',
              color: 'var(--aw-text-muted)',
            }}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Import Isolated Sample Export (JSON)</span>
          </button>
        </div>
      </div>
    </section>
  );
};
