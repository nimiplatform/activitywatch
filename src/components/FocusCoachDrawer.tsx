import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Lock,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  X,
} from 'lucide-react';
import { formatCategoryPath } from '@/core/classifier';
import { buildPrivacySafeCoachContext } from '@/core/redaction';
import type { ActivityWatchState, CategoryRule, DayAnalytics } from '@/core/types';
import {
  createCategoryRuleFromSuggestion,
  LOCAL_FOCUS_COACH_SLOT_ID,
  runLocalFocusCoach,
  SAMPLE_COACH_PROMPT,
  type ParsedFocusCoachAdvice,
} from '@/nimi/coach';
import type { RequireRuntimeFn } from '@/nimi/runtime';

interface FocusCoachDrawerProps {
  readonly open: boolean;
  readonly state: ActivityWatchState;
  readonly analytics: DayAnalytics;
  readonly resetNonce?: number;
  readonly onClose: () => void;
  readonly onSaveSuggestedRule: (rule: CategoryRule) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export const FocusCoachDrawer: React.FC<FocusCoachDrawerProps> = ({
  open,
  state,
  analytics,
  resetNonce = 0,
  onClose,
  onSaveSuggestedRule,
  requireRuntimeFn,
}) => {
  const bucketIds = useMemo(() => Object.keys(state.buckets), [state.buckets]);
  const [selectedBucketIds, setSelectedBucketIds] = useState<string[]>(bucketIds);
  const [redactionApproved, setRedactionApproved] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [showContext, setShowContext] = useState(true);
  const [running, setRunning] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [advice, setAdvice] = useState<ParsedFocusCoachAdvice | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Keep selectedBucketIds aligned with currently loaded buckets
  useEffect(() => {
    setSelectedBucketIds((prev) => {
      const kept = prev.filter((id) => bucketIds.includes(id));
      if (kept.length > 0) return kept;
      return bucketIds;
    });
    setRedactionApproved(false);
  }, [bucketIds, state.selectedDate]);

  // Immediately clear all AI outputs & abort in-flight work on revocation / sign-out / account switch
  useEffect(() => {
    if (resetNonce === 0) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setStreamPreview('');
    setAdvice(null);
    setErrorMessage(null);
    setSavedNotice(null);
    setRedactionApproved(false);
  }, [resetNonce]);

  const redactedContext = useMemo(
    () =>
      buildPrivacySafeCoachContext(state, analytics, {
        selectedBucketIds,
      }),
    [state, analytics, selectedBucketIds],
  );

  if (!open) return null;

  const toggleBucketScope = (bucketId: string) => {
    setSelectedBucketIds((prev) =>
      prev.includes(bucketId)
        ? prev.filter((id) => id !== bucketId)
        : [...prev, bucketId],
    );
    setRedactionApproved(false);
  };

  const canGenerate =
    !running && selectedBucketIds.length > 0 && redactionApproved;

  const handleGenerate = async () => {
    if (!canGenerate) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setErrorMessage(null);
    setSavedNotice(null);
    setStreamPreview('');
    setAdvice(null);

    const outcome = await runLocalFocusCoach({
      state,
      analytics,
      selectedBucketIds,
      userPrompt: promptInput.trim() || SAMPLE_COACH_PROMPT,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        setStreamPreview(accumulated);
      },
      requireRuntimeFn,
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setRunning(false);

    if (outcome.status === 'completed') {
      setAdvice(outcome.advice);
      setStreamPreview('');
      setErrorMessage(null);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      if (outcome.partialText) {
        setStreamPreview(outcome.partialText);
      }
    } else if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        setStreamPreview(outcome.partialText);
      }
    } else if (outcome.status === 'connection-required') {
      setErrorMessage(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const handleSaveRule = () => {
    if (!advice) return;
    const newRule = createCategoryRuleFromSuggestion(advice.suggestedRule);
    onSaveSuggestedRule(newRule);
    setSavedNotice(
      `Saved rule "${formatCategoryPath(newRule.name)}" (/${newRule.pattern}/i) to your live ActivityWatch rules.`,
    );
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-lg flex-col border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--aw-surface)',
        borderColor: 'var(--aw-border-strong)',
      }}
      data-testid="aw-ai-drawer"
      role="dialog"
      aria-label="On-Device Focus Coach"
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 border-b px-5 py-4"
        style={{
          borderColor: 'var(--aw-border)',
          backgroundColor: 'var(--aw-surface-muted)',
        }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
            <h2 className="text-sm font-semibold">On-Device Focus Coach</h2>
          </div>
          <div
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
            style={{
              borderColor: 'var(--aw-accent-border)',
              backgroundColor: 'var(--aw-accent-soft)',
              color: 'var(--aw-accent)',
            }}
          >
            <Lock className="h-3 w-3" />
            <span>Strictly On-Device (local_only · Zero Cloud Upload)</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            handleCancel();
            onClose();
          }}
          aria-label="Close On-Device Focus Coach drawer"
          className="rounded-lg border p-1.5 transition hover:opacity-80"
          style={{ borderColor: 'var(--aw-border-strong)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="aw-scrollbar flex-1 space-y-4 overflow-y-auto p-5 text-xs">
        {/* On-Demand Local Model Pill */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5"
          style={{
            borderColor: 'var(--aw-border)',
            backgroundColor: 'var(--aw-surface-muted)',
          }}
        >
          <div>
            <div className="text-[11px] font-semibold">On-Device Inference Model</div>
            <div className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
              Slot <code className="aw-mono">{LOCAL_FOCUS_COACH_SLOT_ID}</code> ·{' '}
              <code className="aw-mono">local_only: true</code>
            </div>
          </div>
          <nimi-model-pill slot-id={LOCAL_FOCUS_COACH_SLOT_ID}></nimi-model-pill>
        </div>

        {/* Step 1: Explicit Bucket & Date Scope Selection */}
        <div
          className="space-y-2 rounded-lg border p-3.5"
          style={{ borderColor: 'var(--aw-border)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold">
              1. Explicit Scope Selection (Date: {state.selectedDate})
            </span>
            <span className="aw-mono text-[10px]" style={{ color: 'var(--aw-text-subtle)' }}>
              {selectedBucketIds.length}/{bucketIds.length} buckets
            </span>
          </div>
          {bucketIds.length === 0 ? (
            <p className="text-[11px]" style={{ color: 'var(--aw-text-subtle)' }}>
              No buckets loaded. Connect to your local aw-server or import a bucket JSON file first.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {bucketIds.map((id) => {
                const checked = selectedBucketIds.includes(id);
                return (
                  <label
                    key={id}
                    className="aw-mono inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[10px]"
                    style={{
                      borderColor: checked ? 'var(--aw-accent)' : 'var(--aw-border)',
                      backgroundColor: checked
                        ? 'var(--aw-accent-soft)'
                        : 'var(--aw-surface-muted)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBucketScope(id)}
                      data-testid={`aw-ai-bucket-scope-${id}`}
                    />
                    <span>{id}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Step 2: Inspectable Redacted Context Preview + Explicit Authorization */}
        <div className="rounded-lg border" style={{ borderColor: 'var(--aw-border)' }}>
          <button
            type="button"
            onClick={() => setShowContext((prev) => !prev)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[11px] font-medium"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--aw-accent)' }} />
              <span>
                2. Redaction Preview ({redactedContext.redactionsApplied} sensitive fields scrubbed)
              </span>
            </span>
            {showContext ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
          {showContext && (
            <pre
              data-testid="aw-ai-redaction-preview"
              className="aw-mono max-h-40 overflow-auto border-t p-3 text-[10px] leading-relaxed"
              style={{
                borderColor: 'var(--aw-border)',
                backgroundColor: 'var(--aw-surface-muted)',
                color: 'var(--aw-text-muted)',
              }}
            >
              {JSON.stringify(redactedContext, null, 2)}
            </pre>
          )}
          <label
            className="flex cursor-pointer items-start gap-2 border-t px-3.5 py-2.5 text-[11px]"
            style={{
              borderColor: 'var(--aw-border)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <input
              type="checkbox"
              checked={redactionApproved}
              onChange={(e) => setRedactionApproved(e.target.checked)}
              disabled={selectedBucketIds.length === 0}
              data-testid="aw-ai-approve-redaction"
              className="mt-0.5"
            />
            <span>
              I reviewed the selected bucket scope and redacted summary for strictly local on-device analysis.
            </span>
          </label>
        </div>

        {/* Sample Prompt Chip */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-semibold" htmlFor="aw-ai-prompt">
              Coaching Prompt
            </label>
            <button
              type="button"
              onClick={() => setPromptInput(SAMPLE_COACH_PROMPT)}
              data-testid="aw-ai-sample-btn"
              className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition hover:border-[var(--aw-accent)]"
              style={{
                borderColor: 'var(--aw-accent-border)',
                backgroundColor: 'var(--aw-accent-soft)',
                color: 'var(--aw-accent)',
              }}
            >
              Use Sample Focus Prompt
            </button>
          </div>

          <textarea
            id="aw-ai-prompt"
            data-testid="aw-ai-input"
            rows={3}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Ask your local model to analyze distractions, propose a focus goal, or draft a new ActivityWatch regex rule..."
            className="aw-input w-full resize-none px-3 py-2 text-xs leading-relaxed"
            disabled={running}
          />
        </div>

        {/* Generate / Stop Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!canGenerate}
            data-testid="aw-ai-generate-btn"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
            style={{ backgroundColor: 'var(--aw-accent)' }}
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {running
                ? 'Analyzing Locally On-Device...'
                : 'Generate Focus Insight & Rule'}
            </span>
          </button>

          {running && (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-2.5 text-xs font-medium"
              style={{ borderColor: 'var(--aw-border-strong)' }}
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          )}
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div
            data-testid="aw-ai-error"
            role="alert"
            className="rounded-lg border px-3.5 py-2.5 text-xs"
            style={{
              borderColor: 'var(--aw-danger)',
              backgroundColor: 'var(--aw-danger-soft)',
              color: 'var(--aw-danger)',
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* Saved Confirmation */}
        {savedNotice && (
          <div
            className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium"
            style={{
              borderColor: 'var(--aw-accent-border)',
              backgroundColor: 'var(--aw-accent-soft)',
              color: 'var(--aw-accent)',
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {/* Live Streaming Preview */}
        {running && streamPreview && (
          <div
            className="rounded-xl border p-3.5"
            style={{
              borderColor: 'var(--aw-border)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
          >
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--aw-accent)' }}>
              On-Device Output Stream
            </div>
            <pre className="aw-mono whitespace-pre-wrap break-words text-[11px] leading-relaxed" style={{ color: 'var(--aw-text-muted)' }}>
              {streamPreview}
            </pre>
          </div>
        )}

        {/* Parsed Advice + 1-Click Save Suggested Category Rule */}
        {advice && (
          <div className="space-y-3" data-testid="aw-ai-result">
            <div
              className="space-y-3 rounded-xl border p-4"
              style={{
                borderColor: 'var(--aw-border-strong)',
                backgroundColor: 'var(--aw-surface-muted)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{advice.headline}</h3>
                <span className="text-[10px]" style={{ color: 'var(--aw-text-subtle)' }}>
                  AI-generated · On-device
                </span>
              </div>

              <p className="leading-relaxed" style={{ color: 'var(--aw-text-muted)' }}>
                {advice.summary}
              </p>

              <div
                className="flex items-start gap-2 rounded-lg border px-3 py-2"
                style={{
                  borderColor: 'var(--aw-accent-border)',
                  backgroundColor: 'var(--aw-accent-soft)',
                }}
              >
                <Target
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: 'var(--aw-accent)' }}
                />
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--aw-accent)' }}>
                    Suggested Focus Goal
                  </div>
                  <div className="mt-0.5 font-medium">{advice.focusGoal}</div>
                </div>
              </div>

              {advice.tips.length > 0 && (
                <ul className="list-disc space-y-1 pl-4" style={{ color: 'var(--aw-text-muted)' }}>
                  {advice.tips.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              )}

              {/* Suggested Category Rule Card */}
              <div
                className="rounded-lg border p-3"
                style={{
                  borderColor: 'var(--aw-border)',
                  backgroundColor: 'var(--aw-surface)',
                }}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--aw-text-subtle)' }}>
                    Proposed ActivityWatch Category Rule
                  </span>
                  <span className="aw-mono text-[10px]" style={{ color: 'var(--aw-text-subtle)' }}>
                    P{advice.suggestedRule.priority}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: advice.suggestedRule.color }}
                  />
                  <span className="font-semibold">
                    {formatCategoryPath(advice.suggestedRule.name)}
                  </span>
                </div>
                <div
                  className="aw-mono mt-1 break-all rounded px-2 py-1 text-[11px]"
                  style={{
                    backgroundColor: 'var(--aw-surface-muted)',
                    color: 'var(--aw-accent)',
                  }}
                >
                  /{advice.suggestedRule.pattern}/i
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveRule}
              disabled={running}
              data-testid="aw-ai-save-btn"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60"
              style={{
                borderColor: 'var(--aw-accent-border)',
                backgroundColor: 'var(--aw-accent-soft)',
                color: 'var(--aw-text)',
              }}
            >
              <BookmarkPlus className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
              <span>Save Suggested Category Rule to Workspace</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
