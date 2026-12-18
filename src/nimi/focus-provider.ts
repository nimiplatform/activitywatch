import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { computeDayAnalytics, formatCategoryPath } from '@/core/classifier';
import { loadActivityWatchState } from '@/core/storage';
import type { ActivityWatchState } from '@/core/types';

export const ACTIVITYWATCH_INTEGRATION_ID =
  'io.github.nimiplatform.activitywatch.focus.v1';
export const ACTIVITYWATCH_INTEGRATION_DISPLAY_NAME =
  'ActivityWatch · Privacy-Safe Focus & Rules Summary';

export const FOCUS_SUMMARY_OP = 'focus.summary';
export const FOCUS_LIST_RULES_OP = 'focus.list_rules';

export interface FocusSummaryOutput {
  readonly date: string;
  readonly activeSeconds: number;
  readonly afkSeconds: number;
  readonly deepFocusSeconds: number;
  readonly deepFocusScore: number;
  readonly contextSwitches: number;
  readonly longestFocusStreakSeconds: number;
  readonly topCategory: {
    readonly path: string;
    readonly seconds: number;
    readonly percent: number;
    readonly color: string;
  } | null;
  readonly categoryBreakdown: readonly {
    readonly path: string;
    readonly seconds: number;
    readonly percent: number;
    readonly eventCount: number;
    readonly isDeepFocus: boolean;
  }[];
  readonly activeRuleCount: number;
  readonly bucketCount: number;
  readonly eventCount: number;
  readonly generatedAt: string;
}

export interface FocusListRulesOutput {
  readonly activeRuleCount: number;
  readonly totalRuleCount: number;
  readonly rules: readonly {
    readonly id: string;
    readonly name: readonly string[];
    readonly path: string;
    readonly pattern: string;
    readonly ignoreCase: boolean;
    readonly color: string;
    readonly priority: number;
    readonly isDeepFocus: boolean;
    readonly enabled: boolean;
  }[];
}

const FOCUS_SUMMARY_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    date: { type: 'string', description: 'Optional YYYY-MM-DD local date filter.' },
  },
});

const FOCUS_SUMMARY_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    date: { type: 'string' },
    activeSeconds: { type: 'integer' },
    afkSeconds: { type: 'integer' },
    deepFocusSeconds: { type: 'integer' },
    deepFocusScore: { type: 'integer' },
    contextSwitches: { type: 'integer' },
    longestFocusStreakSeconds: { type: 'integer' },
    topCategory: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        path: { type: 'string' },
        seconds: { type: 'integer' },
        percent: { type: 'number' },
        color: { type: 'string' },
      },
      required: ['path', 'seconds', 'percent', 'color'],
    },
    categoryBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          seconds: { type: 'integer' },
          percent: { type: 'number' },
          eventCount: { type: 'integer' },
          isDeepFocus: { type: 'boolean' },
        },
        required: ['path', 'seconds', 'percent', 'eventCount', 'isDeepFocus'],
      },
    },
    activeRuleCount: { type: 'integer' },
    bucketCount: { type: 'integer' },
    eventCount: { type: 'integer' },
    generatedAt: { type: 'string' },
  },
  required: [
    'date',
    'activeSeconds',
    'afkSeconds',
    'deepFocusSeconds',
    'deepFocusScore',
    'contextSwitches',
    'longestFocusStreakSeconds',
    'topCategory',
    'categoryBreakdown',
    'activeRuleCount',
    'bucketCount',
    'eventCount',
    'generatedAt',
  ],
});

const FOCUS_LIST_RULES_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    enabledOnly: { type: 'boolean' },
  },
});

const FOCUS_LIST_RULES_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    activeRuleCount: { type: 'integer' },
    totalRuleCount: { type: 'integer' },
    rules: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          name: { type: 'array', items: { type: 'string' } },
          path: { type: 'string' },
          pattern: { type: 'string' },
          ignoreCase: { type: 'boolean' },
          color: { type: 'string' },
          priority: { type: 'integer' },
          isDeepFocus: { type: 'boolean' },
          enabled: { type: 'boolean' },
        },
        required: [
          'id',
          'name',
          'path',
          'pattern',
          'ignoreCase',
          'color',
          'priority',
          'isDeepFocus',
          'enabled',
        ],
      },
    },
  },
  required: ['activeRuleCount', 'totalRuleCount', 'rules'],
});

export const ACTIVITYWATCH_INTEGRATION_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: FOCUS_SUMMARY_OP,
      displayName: 'Get privacy-safe focus & category summary',
      description:
        'Returns aggregated ActivityWatch focus statistics (active time, AFK time, deep focus score, context switches, and per-category duration totals). Never exposes raw window titles, URLs, emails, or individual activity events.',
      inputSchemaJson: FOCUS_SUMMARY_INPUT_SCHEMA,
      outputSchemaJson: FOCUS_SUMMARY_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: FOCUS_LIST_RULES_OP,
      displayName: 'List ActivityWatch category regex rules',
      description:
        'Returns configured hierarchical ActivityWatch category classification rules (path, regex pattern, priority, color, deep-focus flag). Never exposes raw window titles or private event data.',
      inputSchemaJson: FOCUS_LIST_RULES_INPUT_SCHEMA,
      outputSchemaJson: FOCUS_LIST_RULES_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export interface ActivityWatchStateReader {
  readonly readState: () => ActivityWatchState;
}

/**
 * Selects ONLY aggregate focus statistics — never raw window titles, URLs, or private event strings.
 */
export function selectPrivacySafeFocusSummary(
  state: ActivityWatchState,
  requestedDate?: string,
  now: Date = new Date(),
): FocusSummaryOutput {
  const dateKey =
    requestedDate && /^\d{4}-\d{2}-\d{2}$/u.test(requestedDate)
      ? requestedDate
      : state.selectedDate;
  const analytics = computeDayAnalytics(state.buckets, state.rules, dateKey);

  return {
    date: analytics.date,
    activeSeconds: analytics.activeSeconds,
    afkSeconds: analytics.afkSeconds,
    deepFocusSeconds: analytics.deepFocusSeconds,
    deepFocusScore: analytics.deepFocusScore,
    contextSwitches: analytics.contextSwitches,
    longestFocusStreakSeconds: analytics.longestFocusStreakSeconds,
    topCategory: analytics.topCategory
      ? {
          path: analytics.topCategory.path,
          seconds: analytics.topCategory.seconds,
          percent: analytics.topCategory.percent,
          color: analytics.topCategory.color,
        }
      : null,
    categoryBreakdown: analytics.categoryBreakdown.map((item) => ({
      path: item.path,
      seconds: item.seconds,
      percent: item.percent,
      eventCount: item.eventCount,
      isDeepFocus: item.isDeepFocus,
    })),
    activeRuleCount: state.rules.filter((r) => r.enabled).length,
    bucketCount: Object.keys(state.buckets).length,
    eventCount: analytics.totalEventCount,
    generatedAt: now.toISOString(),
  };
}

export function selectCategoryRulesList(
  state: ActivityWatchState,
  enabledOnly: boolean = false,
): FocusListRulesOutput {
  const activeRuleCount = state.rules.filter((r) => r.enabled).length;
  const filtered = enabledOnly
    ? state.rules.filter((r) => r.enabled)
    : state.rules;

  return {
    activeRuleCount,
    totalRuleCount: state.rules.length,
    rules: filtered.map((rule) => ({
      id: rule.id,
      name: [...rule.name],
      path: formatCategoryPath(rule.name),
      pattern: rule.pattern,
      ignoreCase: rule.ignoreCase,
      color: rule.color,
      priority: rule.priority,
      isDeepFocus: rule.isDeepFocus,
      enabled: rule.enabled,
    })),
  };
}

export function dispatchActivityWatchFocusOperation(
  reader: ActivityWatchStateReader,
  operation: string,
  inputJson: string,
  now: Date = new Date(),
): FocusSummaryOutput | FocusListRulesOutput {
  let parsedInput: Record<string, unknown> = {};
  if (inputJson && inputJson.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('ACTIVITYWATCH_INVALID_INPUT');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('ACTIVITYWATCH_INVALID_INPUT');
    }
    parsedInput = parsed as Record<string, unknown>;
  }

  const state = reader.readState();

  if (operation === FOCUS_SUMMARY_OP) {
    const requestedDate =
      typeof parsedInput.date === 'string' ? parsedInput.date.trim() : undefined;
    return selectPrivacySafeFocusSummary(state, requestedDate, now);
  }

  if (operation === FOCUS_LIST_RULES_OP) {
    const enabledOnly = parsedInput.enabledOnly === true;
    return selectCategoryRulesList(state, enabledOnly);
  }

  throw new Error('ACTIVITYWATCH_UNSUPPORTED_OPERATION');
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveActivityWatchIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime helper for integration checks, omitting `action`
 * because `NimiRequireRuntimeAction` does not declare an integration action.
 */
export async function requireActivityWatchIntegrationRuntime(options: {
  readonly silent?: boolean;
  readonly signal?: AbortSignal;
} = {}): Promise<NimiRequireRuntimeResult> {
  return requireNimiRuntime({
    feature: 'ActivityWatch Focus Summary Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export async function serveActivityWatchFocusIntegrationScope(
  provider: NimiAppIntegrationProvider,
  reader: ActivityWatchStateReader,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: ACTIVITYWATCH_INTEGRATION_ID,
    displayName: ACTIVITYWATCH_INTEGRATION_DISPLAY_NAME,
    skill:
      'Read privacy-safe aggregate ActivityWatch focus scores, category durations, and regex category rules without ever exposing raw private window titles or URLs.',
    operations: [...ACTIVITYWATCH_INTEGRATION_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('ACTIVITYWATCH_TARGET_MISMATCH');
          }
          const payload = dispatchActivityWatchFocusOperation(
            reader,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^ACTIVITYWATCH_[A-Z_]+$/u.test(cause.message)
              ? cause.message
              : 'ACTIVITYWATCH_OPERATION_FAILED';
        }

        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.activitywatch.focus.v1`
 * whenever a connected Runtime scope exposes `scope.client.integration`.
 */
export function attachActivityWatchFocusProvider(options: {
  readonly shell?: NimiShellElement | null;
  readonly reader?: ActivityWatchStateReader;
} = {}): () => void {
  const reader: ActivityWatchStateReader = options.reader ?? {
    readState: () => loadActivityWatchState(),
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveActivityWatchIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveActivityWatchFocusIntegrationScope(provider, reader, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
