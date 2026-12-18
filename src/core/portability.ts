import { redactBuckets } from './redaction';
import type { AwBucket, AwEvent, BucketType, RedactionSettings } from './types';

export interface ActivityWatchExportPayload {
  readonly buckets: Readonly<
    Record<
      string,
      {
        readonly id: string;
        readonly type: BucketType;
        readonly client: string;
        readonly hostname: string;
        readonly created: string;
        readonly events: readonly {
          readonly id?: string | number;
          readonly timestamp: string;
          readonly duration: number;
          readonly data: Readonly<Record<string, string | number | boolean>>;
        }[];
      }
    >
  >;
}

const KNOWN_BUCKET_TYPES: ReadonlySet<BucketType> = new Set<BucketType>([
  'currentwindow',
  'afkstatus',
  'web.tab.current',
  'focus.session',
]);

function inferBucketType(rawType: unknown, bucketId: string): BucketType {
  if (typeof rawType === 'string' && KNOWN_BUCKET_TYPES.has(rawType as BucketType)) {
    return rawType as BucketType;
  }
  const lower = `${String(rawType ?? '')} ${bucketId}`.toLowerCase();
  if (lower.includes('afk')) return 'afkstatus';
  if (lower.includes('web') || lower.includes('browser') || lower.includes('tab')) {
    return 'web.tab.current';
  }
  if (lower.includes('focus')) return 'focus.session';
  return 'currentwindow';
}

function sanitizeEventData(
  rawData: unknown,
): Record<string, string | number | boolean> {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return {};
  }
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(rawData as Record<string, unknown>)) {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      clean[key] = value;
    } else if (value !== null && value !== undefined) {
      clean[key] = String(value);
    }
  }
  return clean;
}

/**
 * Exports ActivityWatch buckets in authentic `aw-buckets-export.json` format,
 * applying the local PII redaction engine whenever redaction is enabled.
 */
export function exportBucketsJson(
  buckets: Readonly<Record<string, AwBucket>>,
  redaction?: RedactionSettings,
): { readonly json: string; readonly redactionsApplied: number } {
  const effective = redaction
    ? redactBuckets(buckets, redaction)
    : { buckets: { ...buckets }, totalRedactions: 0 };

  const outBuckets: Record<
    string,
    {
      id: string;
      type: BucketType;
      client: string;
      hostname: string;
      created: string;
      events: {
        id: string;
        timestamp: string;
        duration: number;
        data: Readonly<Record<string, string | number | boolean>>;
      }[];
    }
  > = {};

  for (const [bucketId, bucket] of Object.entries(effective.buckets)) {
    outBuckets[bucketId] = {
      id: bucket.id,
      type: bucket.type,
      client: bucket.client,
      hostname: bucket.hostname,
      created: bucket.created,
      events: bucket.events.map((ev) => ({
        id: ev.id,
        timestamp: ev.timestamp,
        duration: ev.duration,
        data: ev.data,
      })),
    };
  }

  return {
    json: JSON.stringify({ buckets: outBuckets }, null, 2),
    redactionsApplied: effective.totalRedactions,
  };
}

export type BucketImportResult =
  | {
      readonly ok: true;
      readonly buckets: Record<string, AwBucket>;
      readonly importedBuckets: number;
      readonly importedEvents: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Validates and imports an authentic ActivityWatch `aw-buckets-export.json` payload
 * (or a single exported bucket JSON object). Fails closed on invalid JSON or schema.
 */
export function parseImportedBucketsJson(rawJson: string): BucketImportResult {
  if (!rawJson || !rawJson.trim()) {
    return { ok: false, error: 'Import file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in bucket export file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Expected an ActivityWatch JSON object with a "buckets" map.',
    };
  }

  const root = parsed as Record<string, unknown>;
  let rawBucketsMap: Record<string, unknown>;

  if (
    root.buckets &&
    typeof root.buckets === 'object' &&
    !Array.isArray(root.buckets)
  ) {
    rawBucketsMap = root.buckets as Record<string, unknown>;
  } else if (typeof root.id === 'string' && Array.isArray(root.events)) {
    // Support single-bucket ActivityWatch JSON export
    rawBucketsMap = { [root.id]: root };
  } else {
    return {
      ok: false,
      error:
        'Unrecognized ActivityWatch export structure. Expected `{ "buckets": { ... } }`.',
    };
  }

  const buckets: Record<string, AwBucket> = {};
  let importedBuckets = 0;
  let importedEvents = 0;

  for (const [key, candidate] of Object.entries(rawBucketsMap)) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      continue;
    }
    const obj = candidate as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : key;
    if (!id) continue;

    const rawEvents = Array.isArray(obj.events) ? obj.events : [];
    const events: AwEvent[] = [];

    for (let i = 0; i < rawEvents.length; i += 1) {
      const ev = rawEvents[i];
      if (!ev || typeof ev !== 'object' || Array.isArray(ev)) continue;
      const evObj = ev as Record<string, unknown>;
      const timestamp =
        typeof evObj.timestamp === 'string' && !Number.isNaN(Date.parse(evObj.timestamp))
          ? evObj.timestamp
          : null;
      if (!timestamp) continue;

      const duration =
        typeof evObj.duration === 'number' && Number.isFinite(evObj.duration)
          ? Math.max(0, evObj.duration)
          : 0;
      const evId =
        evObj.id !== undefined && evObj.id !== null && String(evObj.id).trim()
          ? String(evObj.id)
          : `${id}-ev-${i + 1}-${Date.parse(timestamp)}`;

      events.push({
        id: evId,
        timestamp,
        duration,
        data: sanitizeEventData(evObj.data),
      });
    }

    buckets[id] = {
      id,
      type: inferBucketType(obj.type, id),
      client:
        typeof obj.client === 'string' && obj.client.trim()
          ? obj.client.trim()
          : 'aw-import',
      hostname:
        typeof obj.hostname === 'string' && obj.hostname.trim()
          ? obj.hostname.trim()
          : 'local-workstation',
      created:
        typeof obj.created === 'string' && !Number.isNaN(Date.parse(obj.created))
          ? obj.created
          : new Date().toISOString(),
      events: events.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)),
    };

    importedBuckets += 1;
    importedEvents += events.length;
  }

  if (importedBuckets === 0) {
    return { ok: false, error: 'No valid ActivityWatch buckets found in JSON file.' };
  }

  return {
    ok: true,
    buckets,
    importedBuckets,
    importedEvents,
  };
}

export function mergeImportedBuckets(
  existing: Readonly<Record<string, AwBucket>>,
  imported: Readonly<Record<string, AwBucket>>,
): Record<string, AwBucket> {
  const merged: Record<string, AwBucket> = { ...existing };

  for (const [bucketId, incoming] of Object.entries(imported)) {
    const prev = merged[bucketId];
    if (!prev) {
      merged[bucketId] = incoming;
      continue;
    }

    const seen = new Set(prev.events.map((e) => `${e.timestamp}|${e.duration}|${e.id}`));
    const combined = [...prev.events];
    for (const ev of incoming.events) {
      const sig = `${ev.timestamp}|${ev.duration}|${ev.id}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        combined.push(ev);
      }
    }
    combined.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    merged[bucketId] = {
      ...prev,
      events: combined,
    };
  }

  return merged;
}
