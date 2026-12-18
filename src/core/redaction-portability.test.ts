import { describe, expect, it } from 'vitest';
import { computeDayAnalytics } from './classifier';
import {
  exportBucketsJson,
  mergeImportedBuckets,
  parseImportedBucketsJson,
} from './portability';
import {
  buildPrivacySafeCoachContext,
  DEFAULT_REDACTION_SETTINGS,
  redactText,
} from './redaction';
import { createSeedState } from './seed';

describe('Privacy PII Redaction & ActivityWatch Bucket Portability', () => {
  it('redacts emails, URL query/paths, API keys/tokens, and custom patterns', () => {
    const raw =
      'Review invoice-draft from alice@example.test at https://docs.example.test/confidential/rfc?token=sk-demoSecretToken9821';
    const result = redactText(raw, DEFAULT_REDACTION_SETTINGS);

    expect(result.text).not.toContain('alice@example.test');
    expect(result.text).not.toContain('sk-demoSecretToken9821');
    expect(result.text).not.toContain('/confidential/rfc');
    expect(result.text).not.toContain('invoice-draft');
    expect(result.text).toContain('[REDACTED_EMAIL]');
    expect(result.text).toContain('https://docs.example.test/[REDACTED_PATH]');
    expect(result.redactionsCount).toBeGreaterThanOrEqual(3);
  });

  it('leaves text untouched when redaction is disabled for preview/export', () => {
    const raw = 'alice@example.test — https://example.test/private?x=1';
    const res = redactText(raw, {
      ...DEFAULT_REDACTION_SETTINGS,
      enabled: false,
    });
    expect(res.text).toBe(raw);
    expect(res.redactionsCount).toBe(0);
  });

  it('always redacts sensitive data in buildPrivacySafeCoachContext even if UI redaction is toggled off', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const disabledState = {
      ...seed,
      redaction: { ...seed.redaction, enabled: false },
    };
    const analytics = computeDayAnalytics(
      disabledState.buckets,
      disabledState.rules,
      disabledState.selectedDate,
    );
    const ctx = buildPrivacySafeCoachContext(disabledState, analytics);
    const serialized = JSON.stringify(ctx);

    expect(ctx.privacyContract).toBe('LOCAL_ONLY_REDACTED_AGGREGATES');
    expect(ctx.redactionsApplied).toBeGreaterThan(0);
    expect(serialized).not.toContain('alice@example.test');
    expect(serialized).not.toContain('sk-demoSecretToken9821');
    expect(serialized).not.toContain('session=abc123xyz');
  });

  it('exports authentic aw-buckets-export.json with PII redaction and round-trips import cleanly', () => {
    const seed = createSeedState(new Date(2026, 4, 10, 12, 0, 0));
    const exported = exportBucketsJson(seed.buckets, DEFAULT_REDACTION_SETTINGS);

    expect(exported.redactionsApplied).toBeGreaterThan(0);
    expect(exported.json).not.toContain('alice@example.test');
    expect(exported.json).not.toContain('sk-demoSecretToken9821');

    const imported = parseImportedBucketsJson(exported.json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.importedBuckets).toBe(4);
      expect(imported.importedEvents).toBeGreaterThan(20);
      const merged = mergeImportedBuckets(seed.buckets, imported.buckets);
      expect(Object.keys(merged)).toHaveLength(4);
    }
  });

  it('supports single-bucket JSON imports and fails closed on invalid input', () => {
    const singleBucket = JSON.stringify({
      id: 'aw-watcher-window_laptop',
      type: 'currentwindow',
      client: 'aw-watcher-window',
      hostname: 'laptop',
      created: '2026-05-10T08:00:00.000Z',
      events: [
        {
          id: 'e1',
          timestamp: '2026-05-10T09:00:00.000Z',
          duration: 600,
          data: { app: 'Neovim', title: 'main.rs' },
        },
      ],
    });

    const single = parseImportedBucketsJson(singleBucket);
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.importedBuckets).toBe(1);
      expect(single.importedEvents).toBe(1);
    }

    expect(parseImportedBucketsJson('')).toEqual({
      ok: false,
      error: 'Import file is empty.',
    });
    expect(parseImportedBucketsJson('{bad json')).toEqual({
      ok: false,
      error: 'Invalid JSON syntax in bucket export file.',
    });
    expect(parseImportedBucketsJson('{"foo":"bar"}').ok).toBe(false);
  });
});
