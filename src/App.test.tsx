import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { createSeedState } from '@/core/seed';

describe('ActivityWatch Observatory App Integration & UI Flows', () => {
  it('renders Timeline & Focus Dashboard offline with zero forced login gates and logs a +25m focus block', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    render(<App initialState={seed} />);

    expect(screen.getByTestId('aw-nav-timeline')).toBeInTheDocument();
    expect(screen.getByTestId('aw-nav-rules')).toBeInTheDocument();
    expect(screen.getByTestId('aw-nav-buckets')).toBeInTheDocument();
    expect(screen.getByTestId('aw-rule-count')).toHaveTextContent('7');
    expect(screen.getByTestId('aw-open-ai-btn')).toBeInTheDocument();

    // Drawer is not mounted until requested on-demand
    expect(screen.queryByTestId('aw-ai-drawer')).not.toBeInTheDocument();

    // Log a +25m focus block
    fireEvent.click(screen.getByTestId('aw-log-25m-btn'));
    expect(screen.getByTestId('aw-focus-score')).toBeInTheDocument();
  });

  it('creates a new RegExp category rule in Category Rules view and updates aw-rule-count live', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    render(<App initialState={seed} />);

    fireEvent.click(screen.getByTestId('aw-nav-rules'));
    fireEvent.change(screen.getByTestId('aw-rule-path-input'), {
      target: { value: 'Personal > Finance' },
    });
    fireEvent.change(screen.getByTestId('aw-rule-pattern-input'), {
      target: { value: 'LedgerApp|Budget' },
    });
    fireEvent.click(screen.getByTestId('aw-rule-submit-btn'));

    // Test-String Matcher classifies LedgerApp immediately
    fireEvent.change(screen.getByTestId('aw-rule-test-input'), {
      target: { value: 'LedgerApp · Monthly Budget' },
    });
    expect(screen.getByTestId('aw-rule-test-winner')).toHaveTextContent(
      'Personal > Finance',
    );

    // Return to Timeline and confirm active rule count incremented from 7 -> 8
    fireEvent.click(screen.getByTestId('aw-nav-timeline'));
    expect(screen.getByTestId('aw-rule-count')).toHaveTextContent('8');
  });

  it('scrubs PII in Privacy & Buckets view and supports time-range purging', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    render(<App initialState={seed} />);

    fireEvent.click(screen.getByTestId('aw-nav-buckets'));
    expect(screen.getByTestId('aw-redaction-count').textContent).toMatch(
      /[1-9]\d*\s+fields scrubbed/,
    );
    expect(screen.queryByText(/alice@example\.test/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('aw-purge-range-btn'));
    expect(screen.getByText(/Purged|No events matched/)).toBeInTheDocument();
  });

  it('opens On-Device Focus Coach drawer, runs sample prompt, saves suggested rule (incrementing aw-rule-count), and surfaces model errors', async () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const mockRuntime = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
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
                      summary:
                        'You spent 17m in uncategorized LedgerApp sessions.',
                      focusGoal:
                        'Reserve two uninterrupted 50-minute coding blocks before noon.',
                      tips: [
                        'Classify LedgerApp so finance work does not stay uncategorized.',
                      ],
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

    render(<App initialState={seed} requireRuntimeFn={mockRuntime as never} />);
    expect(screen.getByTestId('aw-rule-count')).toHaveTextContent('7');

    // Open on-demand slide-over drawer
    fireEvent.click(screen.getByTestId('aw-open-ai-btn'));
    const drawer = screen.getByTestId('aw-ai-drawer');
    expect(drawer).toBeInTheDocument();
    expect(
      drawer.querySelector('nimi-model-pill[slot-id="local_focus_coach"]'),
    ).not.toBeNull();

    // Populate sample prompt chip
    fireEvent.click(screen.getByTestId('aw-ai-sample-btn'));
    expect((screen.getByTestId('aw-ai-input') as HTMLTextAreaElement).value).toContain(
      'LedgerApp',
    );

    // Run local generation & save suggested rule
    fireEvent.click(screen.getByTestId('aw-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('aw-ai-save-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('aw-ai-save-btn'));
    expect(screen.getByTestId('aw-rule-count')).toHaveTextContent('8');

    // Error handling path: verify aw-ai-error appears without faking success
    mockRuntime.mockImplementationOnce(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => ({
                cancel: async () => undefined,
                async *[Symbol.asyncIterator]() {
                  yield {
                    type: 'failed',
                    reasonCode: 'LOCAL_SLOT_UNAVAILABLE',
                    actionHint: 'Start a local text model',
                  };
                },
              }),
            },
          },
        },
      },
    }));

    fireEvent.click(screen.getByTestId('aw-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('aw-ai-error')).toHaveTextContent(
        'LOCAL_SLOT_UNAVAILABLE',
      );
    });
  });
});
