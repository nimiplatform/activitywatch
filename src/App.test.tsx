import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiShellElement,
} from '@nimiplatform/app-shell';
import { createEmptyWorkspaceState, createIsolatedSampleState } from '@/core/seed';
import { App } from './App';

function createControllableShell(initial: NimiAppSessionSnapshot) {
  const target = new EventTarget();
  let snapshot = initial;
  const shell = Object.defineProperties(target, {
    snapshot: {
      get() {
        return snapshot;
      },
      configurable: true,
    },
    scope: {
      get() {
        return snapshot.revoked ? null : snapshot.view?.scope ?? null;
      },
      configurable: true,
    },
  }) as unknown as NimiShellElement;
  return {
    shell,
    emit(next: NimiAppSessionSnapshot) {
      snapshot = next;
      target.dispatchEvent(
        new CustomEvent('nimi:state-change', { detail: { snapshot: next } }),
      );
    },
  };
}

describe('ActivityWatch Companion App Integration & Privacy Flows', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts honestly disconnected with ZERO fake demo data, reports unreachable aw-server honestly, and allows explicit Isolated Sample Export import', async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:5600');
    });

    render(<App fetchImpl={failingFetch as unknown as typeof fetch} />);

    // Honest disconnected state — zero fake activity events preloaded!
    expect(screen.getByTestId('aw-connection-panel')).toBeInTheDocument();
    expect(screen.getByTestId('aw-focus-score')).toHaveTextContent('0%');
    expect(screen.queryByTestId('aw-sample-export-badge')).not.toBeInTheDocument();

    // Clicking Connect & Sync against unreachable server shows honest error without fake fallback
    fireEvent.click(screen.getByTestId('aw-connect-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('aw-connection-error')).toHaveTextContent(
        /ActivityWatch server not detected at http:\/\/127\.0\.0\.1:5600/i,
      );
    });
    expect(screen.getByTestId('aw-focus-score')).toHaveTextContent('0%');

    // Explicitly clicking "Import Isolated Sample Export (JSON)" loads clearly badged synthetic fixture
    fireEvent.click(screen.getByTestId('aw-load-sample-btn'));
    expect(screen.getByTestId('aw-sample-export-badge')).toHaveTextContent(
      /Isolated Sample Export/i,
    );
    expect(screen.getByTestId('aw-focus-score').textContent).not.toBe('0%');
  });

  it('creates a new RegExp category rule in Category Rules view and updates aw-rule-count live', () => {
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    render(<App initialState={sample} />);

    fireEvent.click(screen.getByTestId('aw-nav-rules'));
    fireEvent.change(screen.getByTestId('aw-rule-path-input'), {
      target: { value: 'Personal > Finance' },
    });
    fireEvent.change(screen.getByTestId('aw-rule-pattern-input'), {
      target: { value: 'LedgerApp|Budget' },
    });
    fireEvent.click(screen.getByTestId('aw-rule-submit-btn'));

    fireEvent.change(screen.getByTestId('aw-rule-test-input'), {
      target: { value: 'LedgerApp · Monthly Budget' },
    });
    expect(screen.getByTestId('aw-rule-test-winner')).toHaveTextContent(
      'Personal > Finance',
    );

    fireEvent.click(screen.getByTestId('aw-nav-timeline'));
    expect(screen.getByTestId('aw-rule-count')).toHaveTextContent('8');
  });

  it('requires explicit bucket scope & redaction preview approval before local AI generation, and clears buckets & AI summary immediately on snapshot.revoked while preserving serverUrl', async () => {
    const sample = {
      ...createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0)),
      serverUrl: 'http://127.0.0.1:5678',
    };
    const scopeA = {
      signal: new AbortController().signal,
      viewKey: 'view-user-a',
      client: {},
      features: {},
    } as unknown as NimiAppScope;

    const { shell, emit } = createControllableShell({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice' },
        viewKey: 'view-user-a',
        signal: new AbortController().signal,
      },
      runtime: { status: 'connected', scope: scopeA },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: { viewKey: 'view-user-a', scope: scopeA },
      webView: { viewKey: 'view-user-a', scope: scopeA },
    });

    const mockRuntime = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        viewKey: 'view-user-a',
        client: {
          ai: {
            text: {
              streamTurn: async () => ({
                cancel: async () => undefined,
                async *[Symbol.asyncIterator]() {
                  yield {
                    type: 'delta',
                    text: JSON.stringify({
                      headline: 'Finance & Budgeting Rule Recommended',
                      summary: 'You spent 17m in uncategorized LedgerApp sessions.',
                      focusGoal: 'Reserve two uninterrupted 50-minute coding blocks.',
                      tips: ['Classify LedgerApp cleanly.'],
                      suggestedRule: {
                        name: ['Personal', 'Finance'],
                        pattern: 'LedgerApp|Budget|Expense',
                        color: '#10b981',
                        priority: 76,
                        isDeepFocus: true,
                      },
                    }),
                  };
                  yield { type: 'completed' };
                },
              }),
            },
          },
        },
      },
    }));

    render(
      <App
        initialState={sample}
        requireRuntimeFn={mockRuntime as never}
        shell={shell}
      />,
    );

    // Open Focus Coach drawer: Generate button MUST be disabled until user reviews & approves redaction preview
    fireEvent.click(screen.getByTestId('aw-open-ai-btn'));
    expect(screen.getByTestId('aw-ai-redaction-preview')).toBeInTheDocument();
    expect(screen.getByTestId('aw-ai-generate-btn')).toBeDisabled();

    // Approve redacted local summary -> Generate becomes enabled
    fireEvent.click(screen.getByTestId('aw-ai-approve-redaction'));
    expect(screen.getByTestId('aw-ai-generate-btn')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('aw-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('aw-ai-result')).toBeInTheDocument();
    });

    // Same-view transient disconnect MUST preserve loaded data, serverUrl, and AI result
    emit({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice' },
        viewKey: 'view-user-a',
        signal: new AbortController().signal,
      },
      runtime: { status: 'recovering' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: { viewKey: 'view-user-a', scope: null },
      webView: { viewKey: 'view-user-a', scope: null },
    });
    expect(screen.getByTestId('aw-ai-result')).toBeInTheDocument();
    expect(
      (screen.getByTestId('aw-server-url-input') as HTMLInputElement).value,
    ).toBe('http://127.0.0.1:5678');

    // Revocation (`snapshot.revoked === true`) MUST immediately clear loaded buckets & AI summary while preserving serverUrl
    emit({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice' },
        viewKey: 'view-user-a',
        signal: new AbortController().signal,
      },
      runtime: { status: 'disconnected' },
      busy: 'none',
      issue: { area: 'identity', message: 'Revoked', reasonCode: 'APP_ACCESS_REVOKED' },
      pendingRevocation: false,
      revoked: true,
      view: null,
      webView: null,
    });

    await waitFor(() => {
      expect(screen.queryByTestId('aw-ai-result')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('aw-focus-score')).toHaveTextContent('0%');
    expect(
      (screen.getByTestId('aw-server-url-input') as HTMLInputElement).value,
    ).toBe('http://127.0.0.1:5678');
  });

  it('scrubs PII in Privacy & Buckets view and never leaks raw email in redacted preview', () => {
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    render(<App initialState={sample} />);

    fireEvent.click(screen.getByTestId('aw-nav-buckets'));
    expect(screen.getByTestId('aw-redaction-count').textContent).toMatch(
      /[1-9]\d*\s+fields scrubbed/,
    );
    expect(screen.queryByText(/alice@example\.test/)).not.toBeInTheDocument();
    expect(screen.queryByText(/sampleAuthSecret999/)).not.toBeInTheDocument();

    // Verify empty workspace starts cleanly with zero buckets
    const empty = createEmptyWorkspaceState();
    expect(Object.keys(empty.buckets)).toHaveLength(0);
    expect(empty.dataSource).toBe('disconnected');
  });
});
