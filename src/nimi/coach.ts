import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import { compileRuleRegex, parseCategoryPath } from '@/core/classifier';
import {
  buildPrivacySafeCoachContext,
  redactText,
  type PrivacySafeCoachContext,
} from '@/core/redaction';
import type { ActivityWatchState, CategoryRule, DayAnalytics } from '@/core/types';
import {
  getAccountEpoch,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const LOCAL_FOCUS_COACH_SLOT_ID = 'local_focus_coach';
export const COACH_MAX_TOKENS = 1200;

export const SAMPLE_COACH_PROMPT =
  'Analyze my focus fragmentation today, suggest one concrete deep-focus goal, and propose a new ActivityWatch regex category rule for uncategorized apps like LedgerApp.';

export interface SuggestedCategoryRuleDraft {
  readonly name: readonly string[];
  readonly pattern: string;
  readonly ignoreCase: boolean;
  readonly color: string;
  readonly priority: number;
  readonly isDeepFocus: boolean;
}

export interface ParsedFocusCoachAdvice {
  readonly headline: string;
  readonly summary: string;
  readonly focusGoal: string;
  readonly tips: readonly string[];
  readonly suggestedRule: SuggestedCategoryRuleDraft;
  readonly rawText: string;
}

export type FocusCoachOutcome =
  | {
      readonly status: 'completed';
      readonly advice: ParsedFocusCoachAdvice;
      readonly context: PrivacySafeCoachContext;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

const VALID_HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function sanitizeRegexPattern(
  candidate: string | undefined,
  fallbackSamples: readonly string[],
): string {
  const cleaned = (candidate ?? '').trim().replace(/^\/|\/[gimsuy]*$/gu, '');
  if (cleaned) {
    const compiled = compileRuleRegex(cleaned, true);
    if (compiled.regex) {
      return cleaned.slice(0, 120);
    }
    const escaped = escapeRegexLiteral(cleaned.slice(0, 80));
    if (compileRuleRegex(escaped, true).regex) {
      return escaped;
    }
  }
  const safeFallbackTokens = fallbackSamples
    .map((s) => s.replace(/[^A-Za-z0-9._\-\s]/gu, '').trim())
    .filter(Boolean)
    .slice(0, 3)
    .map(escapeRegexLiteral);
  return safeFallbackTokens.length > 0
    ? safeFallbackTokens.join('|')
    : 'LedgerApp|Budget|Finance|Expense';
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Builds a compact, strictly redacted prompt tailored for small on-device models.
 * Both activity context (scoped to user-selected buckets) and user prompt text
 * pass through the local PII redaction filter so emails, URL paths/queries,
 * Authorization headers, passwords, API tokens, and custom private patterns are scrubbed first.
 */
export function buildFocusCoachMessages(
  state: ActivityWatchState,
  analytics: DayAnalytics,
  userPrompt: string,
  options: { readonly selectedBucketIds?: readonly string[] } = {},
): {
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly context: PrivacySafeCoachContext;
} {
  const context = buildPrivacySafeCoachContext(state, analytics, {
    selectedBucketIds: options.selectedBucketIds,
  });
  const redactedUserPrompt = redactText(
    userPrompt.trim().slice(0, 420) || SAMPLE_COACH_PROMPT,
    {
      enabled: true,
      redactEmails: true,
      redactUrls: true,
      redactTokensAndKeys: true,
      customPatterns: state.redaction.customPatterns,
    },
  ).text;

  const systemText = [
    'You are ActivityWatch On-Device Focus Coach running strictly locally.',
    'Analyze the redacted daily activity summary and return ONLY valid JSON with these exact keys:',
    '{"headline":string,"summary":string,"focusGoal":string,"tips":string[],"suggestedRule":{"name":string[],"pattern":string,"color":"#10b981","priority":72,"isDeepFocus":true}}',
    'Rules: keep summary <= 2 sentences, 2-3 crisp tips, valid JS regex in suggestedRule.pattern, hierarchical category array in suggestedRule.name (e.g. ["Personal","Finance"]).',
  ].join('\n');

  const compactStats = {
    date: context.date,
    scopedBuckets: context.scopedBucketIds.length,
    active: context.activeTime,
    deepFocus: `${context.deepFocusTime} (${context.deepFocusScore}%)`,
    afk: context.afkTime,
    switches: context.contextSwitches,
    longestStreak: context.longestFocusStreak,
    categories: context.categories.slice(0, 6),
    topApps: context.topApps.slice(0, 5),
    uncategorized: context.uncategorizedSamples,
    rulesCount: context.existingRules.length,
  };

  const userText = [
    `Request: ${redactedUserPrompt}`,
    `Redacted ActivityWatch Summary: ${JSON.stringify(compactStats)}`,
  ].join('\n');

  return {
    context,
    messages: [
      { role: 'system', text: systemText },
      { role: 'user', text: userText },
    ],
  };
}

/**
 * Parses structured JSON from the on-device model with resilient Markdown/regex fallback.
 * Returns `null` if rawText is empty (never fakes success).
 */
export function parseFocusCoachResponse(
  rawText: string,
  fallbackSamples: readonly string[] = [],
): ParsedFocusCoachAdvice | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    const candidate = stripJsonFence(trimmed);
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const headline =
        typeof parsed.headline === 'string' && parsed.headline.trim()
          ? parsed.headline.trim()
          : 'On-Device Focus Analysis';
      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : '';
      const focusGoal =
        typeof parsed.focusGoal === 'string' && parsed.focusGoal.trim()
          ? parsed.focusGoal.trim()
          : 'Protect two 50-minute uninterrupted deep-focus sprints tomorrow.';
      const tips = Array.isArray(parsed.tips)
        ? parsed.tips
            .map((t) => String(t ?? '').trim())
            .filter(Boolean)
            .slice(0, 4)
        : [];

      const rawRule =
        parsed.suggestedRule &&
        typeof parsed.suggestedRule === 'object' &&
        !Array.isArray(parsed.suggestedRule)
          ? (parsed.suggestedRule as Record<string, unknown>)
          : {};

      const rawName = Array.isArray(rawRule.name)
        ? rawRule.name.map((n) => String(n ?? '').trim()).filter(Boolean)
        : typeof rawRule.name === 'string' && rawRule.name.trim()
          ? parseCategoryPath(rawRule.name)
          : ['Focus', 'Suggested Rule'];

      const pattern = sanitizeRegexPattern(
        typeof rawRule.pattern === 'string' ? rawRule.pattern : undefined,
        fallbackSamples,
      );
      const color =
        typeof rawRule.color === 'string' && VALID_HEX_COLOR_RE.test(rawRule.color.trim())
          ? rawRule.color.trim()
          : '#10b981';
      const priorityNum =
        typeof rawRule.priority === 'number' && Number.isFinite(rawRule.priority)
          ? Math.max(10, Math.min(99, Math.round(rawRule.priority)))
          : 72;
      const isDeepFocus =
        typeof rawRule.isDeepFocus === 'boolean' ? rawRule.isDeepFocus : true;

      if (summary || tips.length > 0 || rawRule.pattern) {
        return {
          headline,
          summary:
            summary ||
            'Your local activity log was analyzed on-device to spot focus patterns and refine category rules.',
          focusGoal,
          tips:
            tips.length > 0
              ? tips
              : ['Batch communication checks between deep-work blocks.'],
          suggestedRule: {
            name: rawName.length > 0 ? rawName : ['Focus', 'Suggested Rule'],
            pattern,
            ignoreCase: true,
            color,
            priority: priorityNum,
            isDeepFocus,
          },
          rawText: trimmed,
        };
      }
    }
  } catch {
    // Fall through to resilient extraction for small on-device models.
  }

  if (
    trimmed.includes('"headline"') ||
    trimmed.includes('"summary"') ||
    trimmed.includes('"focusGoal"')
  ) {
    const extractField = (key: string): string | null => {
      const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'u').exec(trimmed);
      if (!m) return null;
      return m[1]
        .replace(/\\n/gu, ' ')
        .replace(/\\"/gu, '"')
        .replace(/\\\\/gu, '\\')
        .trim();
    };
    const extractArrayStrings = (key: string): string[] => {
      const block = new RegExp(
        `"${key}"\\s*:\\s*\\[([\\s\\S]*?)(?:\\]|"suggestedRule"|$)`,
        'u',
      ).exec(trimmed);
      if (!block) return [];
      const items: string[] = [];
      const re = /"((?:[^"\\]|\\.)*)"/gu;
      let match: RegExpExecArray | null;
      while ((match = re.exec(block[1])) !== null) {
        const val = match[1].replace(/\\"/gu, '"').replace(/\\\\/gu, '\\').trim();
        if (
          val &&
          !/^(?:suggestedRule|headline|summary|focusGoal|pattern|color|priority|isDeepFocus|name)$/u.test(
            val,
          )
        ) {
          items.push(val);
        }
      }
      return items;
    };

    const jHeadline = extractField('headline');
    const jSummary = extractField('summary');
    const jGoal = extractField('focusGoal');
    const jTips = extractArrayStrings('tips').slice(0, 4);
    const jName = extractArrayStrings('name');
    const jPattern = extractField('pattern');
    const jColor = extractField('color');

    if (jHeadline || jSummary || jGoal || jPattern) {
      return {
        headline: jHeadline || 'On-Device Focus Analysis',
        summary:
          jSummary ||
          'Your redacted local activity log was analyzed on-device to identify focus opportunities.',
        focusGoal:
          jGoal ||
          'Batch inbox and chat windows into dedicated 20-minute blocks to protect deep focus.',
        tips:
          jTips.length > 0
            ? jTips
            : [
                'Group communication windows to lower hourly context switches.',
                'Log intentional 45-minute Focus Sessions for complex coding or writing.',
              ],
        suggestedRule: {
          name: jName.length > 0 ? jName : ['Personal', 'Finance'],
          pattern: sanitizeRegexPattern(jPattern ?? undefined, fallbackSamples),
          ignoreCase: true,
          color: jColor && VALID_HEX_COLOR_RE.test(jColor) ? jColor : '#10b981',
          priority: 72,
          isDeepFocus: !/media|distract|break|social|personal/iu.test(
            (jName.length > 0 ? jName : ['Personal', 'Finance']).join(' '),
          ),
        },
        rawText: trimmed,
      };
    }
  }

  const lines = trimmed
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter(Boolean);

  const headingMatch = /^#{1,3}\s+(.+)$/mu.exec(trimmed);
  const headline = headingMatch
    ? headingMatch[1].replace(/\*\*/gu, '').trim().slice(0, 90)
    : lines[0].replace(/^[-*•]\s+/u, '').replace(/\*\*/gu, '').slice(0, 90);

  const goalMatch = /(?:focus\s*goal|goal|target)\s*[:\-]\s*(.+)/iu.exec(trimmed);
  const focusGoal = goalMatch
    ? goalMatch[1].replace(/\*\*/gu, '').trim().slice(0, 180)
    : 'Batch inbox and chat windows into dedicated 20-minute blocks to protect deep focus.';

  const bulletTips = lines
    .filter((l) => /^[-*•]\s+|^\d+\.\s+/u.test(l))
    .map((l) => l.replace(/^[-*•]\s+|^\d+\.\s+/u, '').replace(/\*\*/gu, '').trim())
    .filter((l) => l.length > 8)
    .slice(0, 3);

  const proseLines = lines
    .filter((l) => !/^#{1,3}\s+|^```|^[-*•]\s+|^\d+\.\s+/u.test(l))
    .map((l) => l.replace(/\*\*/gu, '').trim());
  const summary = proseLines.slice(0, 2).join(' ').slice(0, 320) || trimmed.slice(0, 280);

  const regexLabelMatch =
    /(?:pattern|regex|regexp)\s*[:=]\s*`?([^\n`"]{2,100})`?/iu.exec(trimmed);
  const backtickMatch = /`([A-Za-z0-9_|.+*?\\()\-\s]{3,80})`/u.exec(trimmed);
  const categoryLabelMatch =
    /(?:category|rule\s*name)\s*[:=]\s*["`]?([A-Za-z0-9 &/>\-]{2,60})["`]?/iu.exec(trimmed);

  const pattern = sanitizeRegexPattern(
    regexLabelMatch?.[1] ?? backtickMatch?.[1],
    fallbackSamples,
  );
  const ruleName = categoryLabelMatch?.[1]
    ? parseCategoryPath(categoryLabelMatch[1])
    : ['Focus', 'Coach Rule'];

  return {
    headline: headline || 'On-Device Focus Coaching Insight',
    summary,
    focusGoal,
    tips:
      bulletTips.length > 0
        ? bulletTips
        : [
            'Group communication windows to lower hourly context switches.',
            'Log intentional 45-minute Focus Sessions for complex coding or writing.',
          ],
    suggestedRule: {
      name: ruleName,
      pattern,
      ignoreCase: true,
      color: '#10b981',
      priority: 72,
      isDeepFocus: !/media|distract|break|social|personal/iu.test(ruleName.join(' ')),
    },
    rawText: trimmed,
  };
}

export function createCategoryRuleFromSuggestion(
  suggestion: SuggestedCategoryRuleDraft,
  now: Date = new Date(),
): CategoryRule {
  return {
    id: `rule-coach-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    name: suggestion.name.length > 0 ? [...suggestion.name] : ['Focus', 'Coach Rule'],
    pattern: suggestion.pattern,
    ignoreCase: suggestion.ignoreCase,
    color: VALID_HEX_COLOR_RE.test(suggestion.color) ? suggestion.color : '#10b981',
    priority: Math.max(1, Math.min(100, Math.round(suggestion.priority))),
    isDeepFocus: suggestion.isDeepFocus,
    enabled: true,
  };
}

/**
 * Invokes the strictly local-only `local_focus_coach` AI slot on demand.
 * - Guards async completions against monotonic `accountEpoch` changes
 * - Redacts sensitive window titles/URLs/emails/auth headers/passwords before building prompts
 * - Calls `scope.client.ai.text.streamTurn` (`text.generate` contract) with `maxTokens: 1200`.
 */
export async function runLocalFocusCoach(options: {
  readonly state: ActivityWatchState;
  readonly analytics: DayAnalytics;
  readonly userPrompt: string;
  readonly selectedBucketIds?: readonly string[];
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<FocusCoachOutcome> {
  const startEpoch = getAccountEpoch();
  const { messages, context } = buildFocusCoachMessages(
    options.state,
    options.analytics,
    options.userPrompt,
    { selectedBucketIds: options.selectedBucketIds },
  );

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'On-Device Focus Coach',
    slotId: LOCAL_FOCUS_COACH_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (startEpoch !== getAccountEpoch()) {
    return { status: 'cancelled', partialText: '' };
  }

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: LOCAL_FOCUS_COACH_SLOT_ID },
      messages: [...messages],
      maxTokens: COACH_MAX_TOKENS,
      temperature: 0.3,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (
      cancelled ||
      startEpoch !== getAccountEpoch() ||
      scope.signal.aborted ||
      options.signal?.aborted
    ) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: '' };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (
        cancelled ||
        startEpoch !== getAccountEpoch() ||
        scope.signal.aborted ||
        options.signal?.aborted
      ) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: '' };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'On-device focus analysis failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        if (startEpoch !== getAccountEpoch()) {
          return { status: 'cancelled', partialText: '' };
        }
        const parsed = parseFocusCoachResponse(
          accumulated,
          context.uncategorizedSamples,
        );
        if (!parsed) {
          return {
            status: 'failed',
            message:
              'On-device model returned an empty coaching response. Please verify a local model is loaded and try again.',
            partialText: '',
          };
        }
        return { status: 'completed', advice: parsed, context };
      }
    }

    if (cancelled || startEpoch !== getAccountEpoch()) {
      return { status: 'cancelled', partialText: '' };
    }

    const parsed = parseFocusCoachResponse(accumulated, context.uncategorizedSamples);
    if (!parsed) {
      return {
        status: 'failed',
        message: 'On-device model finished without returning coaching text.',
        partialText: '',
      };
    }

    return { status: 'completed', advice: parsed, context };
  } catch (cause) {
    if (
      cancelled ||
      startEpoch !== getAccountEpoch() ||
      scope.signal.aborted ||
      options.signal?.aborted
    ) {
      return { status: 'cancelled', partialText: '' };
    }
    return {
      status: 'failed',
      message: cause instanceof Error ? cause.message : String(cause),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
