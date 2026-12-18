import { describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { computeDayAnalytics } from '@/core/classifier';
import { createSeedState } from '@/core/seed';
import {
  buildFocusCoachMessages,
  COACH_MAX_TOKENS,
  LOCAL_FOCUS_COACH_SLOT_ID,
  parseFocusCoachResponse,
  runLocalFocusCoach,
} from './coach';
import {
  ACTIVITYWATCH_INTEGRATION_ID,
  ACTIVITYWATCH_INTEGRATION_OPERATIONS,
  dispatchActivityWatchFocusOperation,
  FOCUS_LIST_RULES_OP,
  FOCUS_SUMMARY_OP,
  resolveActivityWatchIntegrationProvider,
  serveActivityWatchFocusIntegrationScope,
} from './focus-provider';
import {
  attachPassiveNimiLifecycle,
  registerActiveNimiOperation,
} from './runtime';

describe('Nimi v2 Strict local_only Coach, Focus Provider & Passive Lifecycle', () => {
  it('declares focus.summary and focus.list_rules with retryPolicy none and supportsCancel false', () => {
    expect(ACTIVITYWATCH_INTEGRATION_ID).toBe(
      'io.github.nimiplatform.activitywatch.focus.v1',
    );
    expect(ACTIVITYWATCH_INTEGRATION_OPERATIONS.map((o) => o.name)).toEqual([
      FOCUS_SUMMARY_OP,
      FOCUS_LIST_RULES_OP,
    ]);
    for (const op of ACTIVITYWATCH_INTEGRATION_OPERATIONS) {
      expect(op.effect).toBe('read');
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
    }
  });

  it('dispatches focus.summary with aggregate stats only and zero raw private titles/emails/URLs', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const reader = { readState: () => seed };

    const summary = dispatchActivityWatchFocusOperation(
      reader,
      FOCUS_SUMMARY_OP,
      '{}',
    );
    const json = JSON.stringify(summary);

    expect('deepFocusScore' in summary && summary.deepFocusScore).toBeGreaterThan(0);
    expect('activeRuleCount' in summary && summary.activeRuleCount).toBe(7);
    expect(json).not.toContain('alice@example.test');
    expect(json).not.toContain('sk-demoSecretToken9821');
    expect(json).not.toContain('Privacy Architecture RFC.md');
    expect(json).not.toContain('https://');

    const rulesOut = dispatchActivityWatchFocusOperation(
      reader,
      FOCUS_LIST_RULES_OP,
      JSON.stringify({ enabledOnly: true }),
    );
    expect('rules' in rulesOut && rulesOut.rules.length).toBe(7);

    expect(() =>
      dispatchActivityWatchFocusOperation(reader, 'unknown.op', '{}'),
    ).toThrow('ACTIVITYWATCH_UNSUPPORTED_OPERATION');
    expect(() =>
      dispatchActivityWatchFocusOperation(reader, FOCUS_SUMMARY_OP, '{bad'),
    ).toThrow('ACTIVITYWATCH_INVALID_INPUT');
  });

  it('resolves scope.client.integration and serves poll/complete/unregister lifecycle', async () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const controller = new AbortController();
    let pollCount = 0;

    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async () => ({
        targetRef: 'target-aw-1',
        integrationId: ACTIVITYWATCH_INTEGRATION_ID,
      })) as unknown as NimiAppIntegrationProvider['registerProvider'],
      unregisterProvider: vi.fn(async () => undefined) as unknown as NimiAppIntegrationProvider['unregisterProvider'],
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target-aw-1',
                operation: FOCUS_SUMMARY_OP,
                inputJson: '{}',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }) as unknown as NimiAppIntegrationProvider['pollProvider'],
      completeProvider: vi.fn(async () => undefined) as unknown as NimiAppIntegrationProvider['completeProvider'],
    };

    const fakeScope = {
      signal: controller.signal,
      client: { integration: mockProvider },
    } as unknown as NimiAppScope;

    expect(resolveActivityWatchIntegrationProvider(fakeScope)).toBe(mockProvider);

    await serveActivityWatchFocusIntegrationScope(
      mockProvider,
      { readState: () => seed },
      controller.signal,
    );

    expect(mockProvider.registerProvider).toHaveBeenCalledTimes(1);
    expect(mockProvider.completeProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'call-1',
        errorCode: '',
      }),
    );
    expect(mockProvider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target-aw-1',
    });
  });

  it('redacts sensitive data before building prompts and parses both JSON and small-model Markdown outputs', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const analytics = computeDayAnalytics(seed.buckets, seed.rules, seed.selectedDate);

    const built = buildFocusCoachMessages(
      seed,
      analytics,
      'Check alice@example.test and https://bank.example.test/acct?token=sk-1234567890',
    );
    const fullPrompt = built.messages.map((m) => m.text).join('\n');
    expect(fullPrompt).not.toContain('alice@example.test');
    expect(fullPrompt).not.toContain('sk-1234567890');
    expect(fullPrompt).not.toContain('sk-demoSecretToken9821');

    // Structured JSON response
    const fromJson = parseFocusCoachResponse(
      '```json\n{"headline":"Tighten Finance Tracking","summary":"Group finance windows cleanly.","focusGoal":"Protect 2x 50m coding blocks.","tips":["Mute Zulip during sprints"],"suggestedRule":{"name":["Personal","Finance"],"pattern":"LedgerApp|Budget","color":"#10b981","priority":78,"isDeepFocus":true}}\n```',
    );
    expect(fromJson?.headline).toBe('Tighten Finance Tracking');
    expect(fromJson?.suggestedRule.name).toEqual(['Personal', 'Finance']);
    expect(fromJson?.suggestedRule.pattern).toBe('LedgerApp|Budget');

    // Small-model Markdown fallback
    const fromMarkdown = parseFocusCoachResponse(
      '### Reduce Context Switches\nYou switched contexts 12 times today.\nFocus Goal: Batch chat checks to 20m windows.\n- Use 45m timers\nCategory: Work > Finance\nPattern: `LedgerApp|Invoice`',
    );
    expect(fromMarkdown?.headline).toBe('Reduce Context Switches');
    expect(fromMarkdown?.suggestedRule.name).toEqual(['Work', 'Finance']);
    expect(fromMarkdown?.suggestedRule.pattern).toBe('LedgerApp|Invoice');

    // Empty output never fakes success
    expect(parseFocusCoachResponse('   ')).toBeNull();
  });

  it('gates runLocalFocusCoach with slotId local_focus_coach, omits action, passes maxTokens 1200, and never fakes errors', async () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const analytics = computeDayAnalytics(seed.buckets, seed.rules, seed.selectedDate);

    // 1. Blocked / connection-required path
    const blockedReq = vi.fn(async (_options?: unknown) => ({
      ok: false as const,
      reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
      message: 'Connect Nimi',
    }));
    const blockedOutcome = await runLocalFocusCoach({
      state: seed,
      analytics,
      userPrompt: 'Help me focus',
      requireRuntimeFn: blockedReq as never,
    });
    expect(blockedOutcome.status).toBe('connection-required');
    expect(blockedReq).toHaveBeenCalledWith({
      feature: 'On-Device Focus Coach',
      slotId: LOCAL_FOCUS_COACH_SLOT_ID,
    });
    // Explicitly ensure `action` is omitted
    expect(blockedReq.mock.calls[0][0]).not.toHaveProperty('action');

    // 2. Happy path with maxTokens: 1200
    const streamTurn = vi.fn(async () => ({
      cancel: async () => undefined,
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'delta',
          text: '{"headline":"Strong Coding Morning","summary":"Great 72m coding block.","focusGoal":"Add a 45m afternoon sprint.","tips":["Batch Slack checks"],"suggestedRule":{"name":["Personal","Finance"],"pattern":"LedgerApp|Budget","color":"#10b981","priority":75,"isDeepFocus":true}}',
        };
        yield { type: 'completed' };
      },
    }));

    const okReq = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      },
    }));

    const completed = await runLocalFocusCoach({
      state: seed,
      analytics,
      userPrompt: 'Suggest a rule',
      requireRuntimeFn: okReq as never,
    });

    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: LOCAL_FOCUS_COACH_SLOT_ID },
        maxTokens: COACH_MAX_TOKENS,
      }),
    );
    expect(completed.status).toBe('completed');
    if (completed.status === 'completed') {
      expect(completed.advice.suggestedRule.pattern).toBe('LedgerApp|Budget');
    }

    // 3. Failed stream event returns failed status (never fakes success)
    const failReq = vi.fn(async () => ({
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
                    reasonCode: 'LOCAL_MODEL_NOT_LOADED',
                    actionHint: 'Load a local model in Nimi Center',
                  };
                },
              }),
            },
          },
        },
      },
    }));

    const failed = await runLocalFocusCoach({
      state: seed,
      analytics,
      userPrompt: 'Test failure',
      requireRuntimeFn: failReq as never,
    });
    expect(failed.status).toBe('failed');
    if (failed.status === 'failed') {
      expect(failed.message).toContain('LOCAL_MODEL_NOT_LOADED');
    }
  });

  it('retains local state and aborts only in-flight AI turns on transient disconnect', () => {
    const fakeShell = new EventTarget() as unknown as NimiShellElement;
    const cancelOp = vi.fn();
    const onTransient = vi.fn();
    const onCleared = vi.fn();

    registerActiveNimiOperation(cancelOp);
    const detach = attachPassiveNimiLifecycle({
      shell: fakeShell,
      onTransientDisconnect: onTransient,
      onAccountSessionCleared: onCleared,
    });

    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'reconnect' },
      }),
    );

    expect(cancelOp).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect(onCleared).not.toHaveBeenCalled();

    detach();
  });
});
