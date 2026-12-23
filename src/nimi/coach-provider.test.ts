import { describe, expect, it, vi } from 'vitest';
import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiShellElement,
} from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { computeDayAnalytics } from '@/core/classifier';
import { createIsolatedSampleState } from '@/core/seed';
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
  advanceAccountEpoch,
  createPassiveNimiLifecycleController,
  getAccountEpoch,
  registerActiveNimiOperation,
} from './runtime';

function makeFakeShell(initialSnapshot: NimiAppSessionSnapshot): {
  shell: NimiShellElement;
  setSnapshot: (next: NimiAppSessionSnapshot) => void;
} {
  const target = new EventTarget();
  let currentSnapshot = initialSnapshot;
  const shell = Object.defineProperties(target, {
    snapshot: {
      get() {
        return currentSnapshot;
      },
      configurable: true,
    },
    scope: {
      get() {
        return currentSnapshot.revoked ? null : currentSnapshot.view?.scope ?? null;
      },
      configurable: true,
    },
  }) as unknown as NimiShellElement;

  return {
    shell,
    setSnapshot(next: NimiAppSessionSnapshot) {
      currentSnapshot = next;
      target.dispatchEvent(
        new CustomEvent('nimi:state-change', { detail: { snapshot: next } }),
      );
    },
  };
}

function makeSnapshot(options: {
  identityStatus?: 'checking' | 'signed-out' | 'unavailable' | 'signed-in';
  viewKey?: string | null;
  scope?: NimiAppScope | null;
  revoked?: boolean;
  reasonCode?: string;
}): NimiAppSessionSnapshot {
  const viewKey = options.viewKey ?? null;
  const scope = options.scope ?? null;
  const identityStatus = options.identityStatus ?? (viewKey ? 'signed-in' : 'signed-out');
  const identity =
    identityStatus === 'signed-in'
      ? {
          status: 'signed-in' as const,
          user: { displayName: 'Tester', accountId: viewKey ?? 'acc-1' },
          viewKey: viewKey ?? 'view-1',
          signal: new AbortController().signal,
        }
      : { status: identityStatus };

  const runtime = scope
    ? { status: 'connected' as const, scope }
    : { status: 'disconnected' as const };

  return {
    identity,
    runtime,
    busy: 'none',
    issue: options.reasonCode
      ? { area: 'identity', message: 'Revoked', reasonCode: options.reasonCode }
      : null,
    pendingRevocation: false,
    revoked: Boolean(options.revoked),
    view: viewKey ? { viewKey, scope } : null,
    webView: viewKey ? { viewKey, scope } : null,
  };
}

describe('Nimi App Shell 0.28.0 Strict local_only Coach, Focus Provider & Lifecycle', () => {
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
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    const reader = { readState: () => sample };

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
    expect(json).not.toContain('sampleAuthSecret999');
    expect(json).not.toContain('https://');
  });

  it('resolves scope.client.integration and serves poll/complete/unregister lifecycle', async () => {
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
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
      viewKey: 'view-a',
      client: { integration: mockProvider },
    } as unknown as NimiAppScope;

    expect(resolveActivityWatchIntegrationProvider(fakeScope)).toBe(mockProvider);

    await serveActivityWatchFocusIntegrationScope(
      mockProvider,
      { readState: () => sample },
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

  it('redacts sensitive data before building prompts and parses structured outputs', () => {
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    const analytics = computeDayAnalytics(sample.buckets, sample.rules, sample.selectedDate);

    const built = buildFocusCoachMessages(
      sample,
      analytics,
      'Check alice@example.test Authorization: Bearer liveToken8888 password=abc12345 https://bank.example.test/acct?token=sk-1234567890',
    );
    const fullPrompt = built.messages.map((m) => m.text).join('\n');
    expect(fullPrompt).not.toContain('alice@example.test');
    expect(fullPrompt).not.toContain('liveToken8888');
    expect(fullPrompt).not.toContain('abc12345');
    expect(fullPrompt).not.toContain('sk-1234567890');
    expect(fullPrompt).not.toContain('sk-demoSecretToken9821');

    const fromJson = parseFocusCoachResponse(
      '```json\n{"headline":"Tighten Finance Tracking","summary":"Group finance windows cleanly.","focusGoal":"Protect 2x 50m coding blocks.","tips":["Mute Zulip during sprints"],"suggestedRule":{"name":["Personal","Finance"],"pattern":"LedgerApp|Budget","color":"#10b981","priority":78,"isDeepFocus":true}}\n```',
    );
    expect(fromJson?.suggestedRule.pattern).toBe('LedgerApp|Budget');
    expect(parseFocusCoachResponse('   ')).toBeNull();
  });

  it('drops stale async AI write-back if monotonic accountEpoch advances mid-stream', async () => {
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    const analytics = computeDayAnalytics(sample.buckets, sample.rules, sample.selectedDate);
    const cancelSpy = vi.fn(async () => undefined);

    const req = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        viewKey: 'view-a',
        client: {
          ai: {
            text: {
              streamTurn: async () => ({
                cancel: cancelSpy,
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', text: '{"headline":"Stale"}' };
                  // Simulate revocation / account switch advancing accountEpoch mid-stream
                  advanceAccountEpoch();
                  yield { type: 'completed' };
                },
              }),
            },
          },
        },
      },
    }));

    const outcome = await runLocalFocusCoach({
      state: sample,
      analytics,
      userPrompt: 'Analyze',
      requireRuntimeFn: req as never,
    });
    expect(outcome.status).toBe('cancelled');
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('enforces App Shell 0.28.0 contract: view===null is NOT revocation, transient disconnect retains workspace, revocation & account-switch clear private data and advance accountEpoch', () => {
    const scopeA = {
      signal: new AbortController().signal,
      viewKey: 'view-a',
      client: {},
      features: {},
    } as unknown as NimiAppScope;
    const scopeB = {
      signal: new AbortController().signal,
      viewKey: 'view-b',
      client: {},
      features: {},
    } as unknown as NimiAppScope;

    // Start with snapshot.view === null while checking/signed-out: MUST NOT be treated as revocation!
    const { shell, setSnapshot } = makeFakeShell(
      makeSnapshot({ identityStatus: 'checking', viewKey: null, scope: null, revoked: false }),
    );
    const onTransient = vi.fn();
    const onCleared = vi.fn();
    const onRevoked = vi.fn();
    const cancelOp = vi.fn();

    const ctrl = createPassiveNimiLifecycleController({
      shell,
      onTransientDisconnect: onTransient,
      onAccountSessionCleared: onCleared,
      onRevoked,
    });

    expect(ctrl.isRevocationLatched()).toBe(false);
    expect(onRevoked).not.toHaveBeenCalled();
    expect(onCleared).not.toHaveBeenCalled();

    const epochBefore = getAccountEpoch();

    // Connect as view-a
    setSnapshot(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-a', scope: scopeA }));
    expect(ctrl.getCurrentViewKey()).toBe('view-a');
    expect(getAccountEpoch()).toBe(epochBefore);

    // Same-view transient disconnect (viewKey still view-a, scope drops to null, revoked=false)
    registerActiveNimiOperation(cancelOp);
    setSnapshot(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-a', scope: null }));
    expect(cancelOp).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect(onCleared).not.toHaveBeenCalled();
    expect(getAccountEpoch()).toBe(epochBefore);

    // Reconnect same view-a
    setSnapshot(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-a', scope: scopeA }));

    // Account switch to view-b -> MUST advance epoch & clear private data
    setSnapshot(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-b', scope: scopeB }));
    expect(onCleared).toHaveBeenCalledWith('account-switch');
    expect(getAccountEpoch()).toBe(epochBefore + 1);
    expect(ctrl.getCurrentViewKey()).toBe('view-b');

    // Revocation (`snapshot.revoked === true`) -> MUST advance epoch, latch revoked, clear private data
    setSnapshot(
      makeSnapshot({
        identityStatus: 'signed-in',
        viewKey: 'view-b',
        scope: null,
        revoked: true,
        reasonCode: 'APP_ACCESS_REVOKED',
      }),
    );
    expect(ctrl.isRevocationLatched()).toBe(true);
    expect(onCleared).toHaveBeenCalledWith('revoked');
    expect(onRevoked).toHaveBeenCalledWith('APP_ACCESS_REVOKED');
    expect(getAccountEpoch()).toBe(epochBefore + 2);

    ctrl.dispose();
  });

  it('passes slotId local_focus_coach and maxTokens 1200 cleanly', async () => {
    const sample = createIsolatedSampleState(new Date(2026, 4, 10, 12, 0, 0));
    const analytics = computeDayAnalytics(sample.buckets, sample.rules, sample.selectedDate);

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
        viewKey: 'view-a',
        client: { ai: { text: { streamTurn } } },
      },
    }));

    const completed = await runLocalFocusCoach({
      state: sample,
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
  });
});
