import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Flame,
  FlaskConical,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  compileRuleRegex,
  computeRuleMatchStats,
  formatCategoryPath,
  formatDurationShort,
  parseCategoryPath,
  sortRulesByPrecedence,
  testRulesAgainstText,
} from '@/core/classifier';
import type { AwBucket, CategoryRule } from '@/core/types';

interface CategoryRulesViewProps {
  readonly buckets: Readonly<Record<string, AwBucket>>;
  readonly rules: readonly CategoryRule[];
  readonly selectedDate: string;
  readonly onSaveRule: (rule: CategoryRule) => void;
  readonly onDeleteRule: (ruleId: string) => void;
  readonly onToggleRule: (ruleId: string) => void;
}

const RULE_COLOR_SWATCHES = [
  '#0d9488',
  '#10b981',
  '#0ea5e9',
  '#6366f1',
  '#ec4899',
  '#f59e0b',
  '#f43f5e',
  '#64748b',
];

const TEST_SAMPLES = [
  'VS Code · classifier.ts — TypeScript',
  'Obsidian · Privacy Architecture RFC.md',
  'Zulip · #engineering-standup',
  'Chrome · YouTube — Local-First Talk',
  'LedgerApp · Monthly Budget Scratchpad',
];

export const CategoryRulesView: React.FC<CategoryRulesViewProps> = ({
  buckets,
  rules,
  selectedDate,
  onSaveRule,
  onDeleteRule,
  onToggleRule,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pathInput, setPathInput] = useState('Work > Analytics');
  const [patternInput, setPatternInput] = useState('LedgerApp|Spreadsheet|Budget');
  const [colorInput, setColorInput] = useState('#10b981');
  const [priorityInput, setPriorityInput] = useState(72);
  const [ignoreCaseInput, setIgnoreCaseInput] = useState(true);
  const [isDeepFocusInput, setIsDeepFocusInput] = useState(true);

  const [testString, setTestString] = useState(TEST_SAMPLES[0]);

  const orderedRules = useMemo(() => sortRulesByPrecedence(rules), [rules]);
  const ruleStats = useMemo(
    () => computeRuleMatchStats(buckets, rules, selectedDate),
    [buckets, rules, selectedDate],
  );
  const compiledDraft = useMemo(
    () => compileRuleRegex(patternInput, ignoreCaseInput),
    [patternInput, ignoreCaseInput],
  );
  const testResults = useMemo(
    () => testRulesAgainstText(testString, rules),
    [testString, rules],
  );
  const winningTest = testResults.find((r) => r.isWinner) ?? null;

  const startEditing = (rule: CategoryRule) => {
    setEditingId(rule.id);
    setPathInput(formatCategoryPath(rule.name));
    setPatternInput(rule.pattern);
    setColorInput(rule.color);
    setPriorityInput(rule.priority);
    setIgnoreCaseInput(rule.ignoreCase);
    setIsDeepFocusInput(rule.isDeepFocus);
  };

  const resetEditor = () => {
    setEditingId(null);
    setPathInput('');
    setPatternInput('');
    setColorInput('#0d9488');
    setPriorityInput(70);
    setIgnoreCaseInput(true);
    setIsDeepFocusInput(true);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (compiledDraft.error || !pathInput.trim()) return;

    const nextRule: CategoryRule = {
      id:
        editingId ??
        `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: parseCategoryPath(pathInput),
      pattern: patternInput.trim(),
      ignoreCase: ignoreCaseInput,
      color: colorInput,
      priority: Math.max(1, Math.min(100, Number(priorityInput) || 50)),
      isDeepFocus: isDeepFocusInput,
      enabled: true,
    };

    onSaveRule(nextRule);
    resetEditor();
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* Live Category Rules Table */}
      <section className="aw-card p-4 xl:col-span-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">
              Hierarchical RegExp Category Rules
            </h2>
            <p className="text-xs" style={{ color: 'var(--aw-text-muted)' }}>
              Evaluated in descending priority order · All timeline totals recompute immediately
            </p>
          </div>
          <span
            className="aw-mono rounded-full border px-2.5 py-0.5 text-xs font-semibold"
            style={{
              borderColor: 'var(--aw-accent-border)',
              backgroundColor: 'var(--aw-accent-soft)',
              color: 'var(--aw-accent)',
            }}
          >
            {rules.filter((r) => r.enabled).length} enabled / {rules.length} total
          </span>
        </div>

        <div className="space-y-2">
          {orderedRules.map((rule) => {
            const stats = ruleStats[rule.id] ?? { seconds: 0, eventCount: 0 };
            const { error: patternError } = compileRuleRegex(
              rule.pattern,
              rule.ignoreCase,
            );

            return (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 transition"
                style={{
                  borderColor:
                    editingId === rule.id
                      ? 'var(--aw-accent)'
                      : 'var(--aw-border)',
                  backgroundColor: 'var(--aw-surface-muted)',
                  opacity: rule.enabled ? 1 : 0.58,
                }}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: rule.color }}
                    />
                    <span className="text-xs font-semibold">
                      {formatCategoryPath(rule.name)}
                    </span>
                    <span
                      className="aw-mono rounded px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: 'var(--aw-surface-elevated)',
                        color: 'var(--aw-text-muted)',
                      }}
                    >
                      P{rule.priority}
                    </span>
                    {rule.isDeepFocus && (
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--aw-emerald-soft)',
                          color: 'var(--aw-emerald)',
                        }}
                      >
                        <Flame className="h-2.5 w-2.5" />
                        Deep Focus
                      </span>
                    )}
                    {patternError && (
                      <span
                        className="text-[10px] font-medium"
                        style={{ color: 'var(--aw-danger)' }}
                      >
                        Invalid RegExp
                      </span>
                    )}
                  </div>
                  <div
                    className="aw-mono truncate text-[11px]"
                    style={{ color: 'var(--aw-text-muted)' }}
                    title={rule.pattern}
                  >
                    /{rule.pattern}/{rule.ignoreCase ? 'i' : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="text-right text-[11px]">
                    <div className="aw-mono font-semibold">
                      {formatDurationShort(stats.seconds)}
                    </div>
                    <div style={{ color: 'var(--aw-text-subtle)' }}>
                      {stats.eventCount} events
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleRule(rule.id)}
                    className="rounded-md border px-2 py-1 text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--aw-border-strong)',
                      backgroundColor: 'var(--aw-surface)',
                    }}
                  >
                    {rule.enabled ? 'On' : 'Off'}
                  </button>

                  <button
                    type="button"
                    onClick={() => startEditing(rule)}
                    aria-label={`Edit rule ${formatCategoryPath(rule.name)}`}
                    className="rounded-md border p-1.5 transition hover:border-[var(--aw-accent)]"
                    style={{ borderColor: 'var(--aw-border-strong)' }}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteRule(rule.id)}
                    aria-label={`Delete rule ${formatCategoryPath(rule.name)}`}
                    className="rounded-md border p-1.5 transition hover:border-[var(--aw-danger)]"
                    style={{
                      borderColor: 'var(--aw-border-strong)',
                      color: 'var(--aw-danger)',
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Right Column: Rule Editor + Live RegExp Tester */}
      <div className="space-y-4 xl:col-span-5">
        <section className="aw-card p-4">
          <h3 className="mb-3 text-sm font-semibold">
            {editingId ? 'Edit Category Rule' : 'Add New Category Rule'}
          </h3>
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium" htmlFor="aw-rule-path">
                Category Hierarchy (separate levels with <code>&gt;</code>)
              </label>
              <input
                id="aw-rule-path"
                data-testid="aw-rule-path-input"
                type="text"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                placeholder="e.g. Work > Coding or Personal > Finance"
                className="aw-input w-full px-3 py-2 text-xs"
                required
              />
            </div>

            <div>
              <label className="mb-1 block font-medium" htmlFor="aw-rule-pattern">
                RegExp Pattern (matched against app, title, URL &amp; label)
              </label>
              <input
                id="aw-rule-pattern"
                data-testid="aw-rule-pattern-input"
                type="text"
                value={patternInput}
                onChange={(e) => setPatternInput(e.target.value)}
                placeholder="e.g. VS Code|Ghostty|cargo|vitest"
                className="aw-input aw-mono w-full px-3 py-2 text-xs"
                required
              />
              {patternInput.trim() && compiledDraft.error && (
                <p className="mt-1 text-[11px]" style={{ color: 'var(--aw-danger)' }}>
                  RegExp error: {compiledDraft.error}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium" htmlFor="aw-rule-priority">
                  Priority (1–100)
                </label>
                <input
                  id="aw-rule-priority"
                  type="number"
                  min={1}
                  max={100}
                  value={priorityInput}
                  onChange={(e) => setPriorityInput(Number(e.target.value))}
                  className="aw-input aw-mono w-full px-3 py-1.5 text-xs"
                />
              </div>

              <div>
                <span className="mb-1 block font-medium">Color</span>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {RULE_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setColorInput(swatch)}
                      aria-label={`Select color ${swatch}`}
                      className="h-5 w-5 rounded-full border-2 transition"
                      style={{
                        backgroundColor: swatch,
                        borderColor:
                          colorInput === swatch ? 'var(--aw-text)' : 'transparent',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={ignoreCaseInput}
                  onChange={(e) => setIgnoreCaseInput(e.target.checked)}
                />
                <span>Case-insensitive (`/i`)</span>
              </label>

              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isDeepFocusInput}
                  onChange={(e) => setIsDeepFocusInput(e.target.checked)}
                />
                <span>Counts toward Deep Focus Score</span>
              </label>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={Boolean(compiledDraft.error) || !pathInput.trim()}
                data-testid="aw-rule-submit-btn"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
                style={{ backgroundColor: 'var(--aw-accent)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{editingId ? 'Update Rule' : 'Add Category Rule'}</span>
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetEditor}
                  className="rounded-lg border px-3 py-2 text-xs font-medium"
                  style={{ borderColor: 'var(--aw-border-strong)' }}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Live Test-String Matcher */}
        <section className="aw-card p-4">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <FlaskConical className="h-4 w-4" style={{ color: 'var(--aw-accent)' }} />
            <span>Live Test-String Matcher</span>
          </h3>

          <input
            type="text"
            value={testString}
            onChange={(e) => setTestString(e.target.value)}
            placeholder="Paste an app name, window title, or URL to test..."
            aria-label="Test string for category rule matcher"
            data-testid="aw-rule-test-input"
            className="aw-input w-full px-3 py-2 text-xs"
          />

          <div className="mt-2 flex flex-wrap gap-1.5">
            {TEST_SAMPLES.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setTestString(sample)}
                className="rounded-md border px-2 py-0.5 text-[10px] transition hover:border-[var(--aw-accent)]"
                style={{
                  borderColor: 'var(--aw-border)',
                  backgroundColor: 'var(--aw-surface-muted)',
                  color: 'var(--aw-text-muted)',
                }}
              >
                {sample.slice(0, 26)}…
              </button>
            ))}
          </div>

          <div
            className="mt-3 rounded-lg border px-3 py-2 text-xs"
            style={{
              borderColor: 'var(--aw-border)',
              backgroundColor: 'var(--aw-surface-muted)',
            }}
            data-testid="aw-rule-test-winner"
          >
            {winningTest ? (
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <CheckCircle2
                    className="h-3.5 w-3.5"
                    style={{ color: winningTest.rule.color }}
                  />
                  <span>Winner: {formatCategoryPath(winningTest.rule.name)}</span>
                </span>
                <span
                  className="aw-mono rounded px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--aw-accent-soft)',
                    color: 'var(--aw-accent)',
                  }}
                >
                  match: &quot;{winningTest.matchText}&quot;
                </span>
              </div>
            ) : (
              <span
                className="inline-flex items-center gap-1.5"
                style={{ color: 'var(--aw-text-subtle)' }}
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Uncategorized (no enabled rule matched)</span>
              </span>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
