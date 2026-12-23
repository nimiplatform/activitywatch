import type { AwBucket, AwEvent, AwServerInfo, BucketType } from './types';

export const DEFAULT_AW_SERVER_URL = 'http://127.0.0.1:5600';
export const AW_CONNECTION_ID_HEADER = 'x-aw-connection-id';

export interface ActivityWatchElectronHostBridge {
  connect(payload: {
    serverUrl: string;
    allowPrivateHost?: boolean;
  }): Promise<{
    serverUrl: string;
    serverOrigin: string;
    allowPrivateHost: boolean;
    hostname: string;
    version: string;
    testing: boolean;
    connectedAt: string;
    connectionId: string;
    proxyBaseUrl: string;
  }>;
  disconnect(): Promise<{ ok: boolean }>;
  getConnection(): Promise<{
    serverUrl: string;
    serverOrigin: string;
    allowPrivateHost: boolean;
    hostname: string;
    version: string;
    testing: boolean;
    connectedAt: string;
    connectionId: string;
    proxyBaseUrl: string;
  } | null>;
  testConnection(payload: {
    serverUrl: string;
    allowPrivateHost?: boolean;
  }): Promise<{
    serverUrl: string;
    serverOrigin: string;
    allowPrivateHost: boolean;
    info: AwServerInfo;
  }>;
}

export function getActivityWatchElectronHost(): ActivityWatchElectronHostBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (
    window as Window & { activityWatchNimiHost?: ActivityWatchElectronHostBridge }
  ).activityWatchNimiHost;
  return candidate && typeof candidate.connect === 'function' ? candidate : null;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const BLOCKED_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  'metadata',
  'metadata.google.internal',
]);

export function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(lower)) return true;
  return /^127\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/u.test(
    lower,
  );
}

export function isPrivateLanHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(lower)) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(lower);
  if (ipv4) {
    const octets = ipv4.slice(1).map((n) => Number.parseInt(n, 10));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return false;
    const [a, b] = octets;
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/u.test(lower);
}

export interface ValidatedAwUrl {
  readonly origin: string;
  readonly isLoopback: boolean;
}

/**
 * Validates an aw-server URL on the renderer side before any network call.
 * Strictly permits loopback (`127.0.0.1`, `localhost`, `[::1]`) by default,
 * and RFC1918 / `.local` private LAN hosts only when `allowPrivateHost === true`.
 */
export function validateClientAwServerUrl(
  rawUrl: string,
  allowPrivateHost = false,
): ValidatedAwUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('ActivityWatch server URL cannot be empty.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid ActivityWatch URL such as http://127.0.0.1:5600.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('ActivityWatch server URL must use http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('ActivityWatch server URL must not contain embedded credentials.');
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host)) {
    throw new Error('Blocked metadata or reserved host address.');
  }
  const loopback = isLoopbackHost(host);
  if (!loopback) {
    if (!isPrivateLanHost(host)) {
      throw new Error(
        'Public internet hosts are blocked. ActivityWatch companion only connects to loopback (127.0.0.1 / localhost / [::1]) or explicitly authorized private LAN hosts.',
      );
    }
    if (!allowPrivateHost) {
      throw new Error(
        'Enable "Allow private LAN host" explicitly before connecting to a non-loopback address.',
      );
    }
  }
  return { origin: parsed.origin, isLoopback: loopback };
}

export interface AwEndpointConfig {
  /** Base URL used for fetch: either Electron proxy base or direct loopback origin. */
  readonly fetchBaseUrl: string;
  /** Canonical upstream aw-server origin shown in UI. */
  readonly serverUrl: string;
  readonly allowPrivateHost: boolean;
  readonly connectionId?: string | null;
  readonly fetchImpl?: typeof fetch;
}

export interface AwRawBucketMetadata {
  readonly id: string;
  readonly type: string;
  readonly client: string;
  readonly hostname: string;
  readonly created: string;
  readonly last_updated?: string;
}

function inferBucketType(rawType: string, bucketId: string): BucketType {
  const normalized = rawType.trim().toLowerCase();
  if (
    normalized === 'currentwindow' ||
    normalized === 'afkstatus' ||
    normalized === 'web.tab.current' ||
    normalized === 'focus.session'
  ) {
    return normalized as BucketType;
  }
  const combined = `${normalized} ${bucketId.toLowerCase()}`;
  if (combined.includes('afk')) return 'afkstatus';
  if (combined.includes('web') || combined.includes('tab') || combined.includes('browser')) {
    return 'web.tab.current';
  }
  if (combined.includes('focus')) return 'focus.session';
  return 'currentwindow';
}

function sanitizeEventData(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      out[key] = value;
    } else if (value !== null && value !== undefined) {
      out[key] = String(value);
    }
  }
  return out;
}

function buildHeaders(config: AwEndpointConfig, isJsonPost = false): HeadersInit {
  const headers: Record<string, string> = {
    accept: 'application/json',
  };
  if (isJsonPost) {
    headers['content-type'] = 'application/json';
  }
  if (config.connectionId) {
    headers[AW_CONNECTION_ID_HEADER] = config.connectionId;
  }
  return headers;
}

/**
 * Connects to `aw-server` using the Electron scoped proxy when running in Desktop,
 * or directly to validated loopback/LAN HTTP when running in standalone browser tests.
 */
export async function establishAwEndpoint(options: {
  readonly serverUrl: string;
  readonly allowPrivateHost?: boolean;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly endpoint: AwEndpointConfig;
  readonly info: AwServerInfo;
}> {
  const allowPrivateHost = Boolean(options.allowPrivateHost);
  const validated = validateClientAwServerUrl(options.serverUrl, allowPrivateHost);

  const host = getActivityWatchElectronHost();
  if (host) {
    const connected = await host.connect({
      serverUrl: validated.origin,
      allowPrivateHost,
    });
    return {
      endpoint: {
        fetchBaseUrl: connected.proxyBaseUrl,
        serverUrl: connected.serverUrl,
        allowPrivateHost: connected.allowPrivateHost,
        connectionId: connected.connectionId,
        fetchImpl: options.fetchImpl,
      },
      info: {
        hostname: connected.hostname,
        version: connected.version,
        testing: connected.testing,
      },
    };
  }

  const endpoint: AwEndpointConfig = {
    fetchBaseUrl: validated.origin,
    serverUrl: validated.origin,
    allowPrivateHost,
    fetchImpl: options.fetchImpl,
  };
  const info = await fetchAwServerInfo(endpoint, options.signal);
  return { endpoint, info };
}

/**
 * `GET /api/0/info` — checks live ActivityWatch server metadata (`hostname`, `version`, `testing`).
 */
export async function fetchAwServerInfo(
  endpoint: AwEndpointConfig,
  signal?: AbortSignal,
): Promise<AwServerInfo> {
  const fetchFn = endpoint.fetchImpl ?? fetch;
  const response = await fetchFn(
    `${endpoint.fetchBaseUrl.replace(/\/+$/u, '')}/api/0/info`,
    {
      method: 'GET',
      headers: buildHeaders(endpoint),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(
      `ActivityWatch server returned HTTP ${response.status} from /api/0/info.`,
    );
  }
  const data = (await response.json()) as Record<string, unknown>;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Unexpected response payload from ActivityWatch /api/0/info.');
  }
  const hostname =
    typeof data.hostname === 'string' && data.hostname.trim()
      ? data.hostname.trim()
      : '';
  const version =
    typeof data.version === 'string' && data.version.trim()
      ? data.version.trim()
      : '';
  if (!hostname && !version) {
    throw new Error('Endpoint did not identify itself as an ActivityWatch server.');
  }
  return {
    hostname: hostname || 'local-workstation',
    version: version || 'unknown',
    testing: Boolean(data.testing),
    ...(typeof data.device_id === 'string' ? { device_id: data.device_id } : {}),
  };
}

/**
 * `GET /api/0/buckets/` — discovers all real ActivityWatch watcher buckets.
 */
export async function fetchAwBuckets(
  endpoint: AwEndpointConfig,
  signal?: AbortSignal,
): Promise<Record<string, AwRawBucketMetadata>> {
  const fetchFn = endpoint.fetchImpl ?? fetch;
  const response = await fetchFn(
    `${endpoint.fetchBaseUrl.replace(/\/+$/u, '')}/api/0/buckets/`,
    {
      method: 'GET',
      headers: buildHeaders(endpoint),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to list ActivityWatch buckets (HTTP ${response.status}).`,
    );
  }
  const raw = (await response.json()) as Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Unexpected bucket list payload from ActivityWatch /api/0/buckets/.');
  }

  const out: Record<string, AwRawBucketMetadata> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : key;
    out[id] = {
      id,
      type: typeof obj.type === 'string' ? obj.type : 'currentwindow',
      client: typeof obj.client === 'string' ? obj.client : 'aw-watcher',
      hostname: typeof obj.hostname === 'string' ? obj.hostname : 'local-workstation',
      created:
        typeof obj.created === 'string' && !Number.isNaN(Date.parse(obj.created))
          ? obj.created
          : new Date().toISOString(),
      ...(typeof obj.last_updated === 'string'
        ? { last_updated: obj.last_updated }
        : {}),
    };
  }
  return out;
}

/**
 * `GET /api/0/buckets/<bucket_id>/events?start=...&end=...&limit=...`
 */
export async function fetchAwBucketEvents(
  endpoint: AwEndpointConfig,
  bucketId: string,
  options: {
    readonly start?: string;
    readonly end?: string;
    readonly limit?: number;
    readonly signal?: AbortSignal;
  } = {},
): Promise<AwEvent[]> {
  const params = new URLSearchParams();
  if (options.start) params.set('start', options.start);
  if (options.end) params.set('end', options.end);
  if (typeof options.limit === 'number' && Number.isFinite(options.limit)) {
    params.set('limit', String(Math.max(1, Math.min(10_000, Math.floor(options.limit)))));
  }
  const qs = params.toString();
  const encodedId = encodeURIComponent(bucketId);
  const url = `${endpoint.fetchBaseUrl.replace(/\/+$/u, '')}/api/0/buckets/${encodedId}/events${qs ? `?${qs}` : ''}`;

  const fetchFn = endpoint.fetchImpl ?? fetch;
  const response = await fetchFn(url, {
    method: 'GET',
    headers: buildHeaders(endpoint),
    signal: options.signal,
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch events for bucket "${bucketId}" (HTTP ${response.status}).`,
    );
  }
  const rawList = (await response.json()) as unknown;
  if (!Array.isArray(rawList)) {
    throw new Error(`Invalid events array returned for bucket "${bucketId}".`);
  }

  const events: AwEvent[] = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const timestamp =
      typeof obj.timestamp === 'string' && !Number.isNaN(Date.parse(obj.timestamp))
        ? obj.timestamp
        : null;
    if (!timestamp) continue;
    const duration =
      typeof obj.duration === 'number' && Number.isFinite(obj.duration)
        ? Math.max(0, obj.duration)
        : 0;
    const id =
      obj.id !== undefined && obj.id !== null && String(obj.id).trim()
        ? String(obj.id)
        : `${bucketId}-${Date.parse(timestamp)}-${i}`;
    events.push({
      id,
      timestamp,
      duration,
      data: sanitizeEventData(obj.data),
    });
  }

  return events.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

/**
 * `POST /api/0/query/` — optional read-only ActivityWatch canonical query endpoint.
 */
export async function runAwCanonicalQuery(
  endpoint: AwEndpointConfig,
  payload: {
    readonly timeperiods: readonly string[];
    readonly query: readonly string[];
  },
  signal?: AbortSignal,
): Promise<unknown[]> {
  const fetchFn = endpoint.fetchImpl ?? fetch;
  const response = await fetchFn(
    `${endpoint.fetchBaseUrl.replace(/\/+$/u, '')}/api/0/query/`,
    {
      method: 'POST',
      headers: buildHeaders(endpoint, true),
      body: JSON.stringify({
        timeperiods: [...payload.timeperiods],
        query: [...payload.query],
      }),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(`ActivityWatch query failed (HTTP ${response.status}).`);
  }
  const result = (await response.json()) as unknown;
  if (!Array.isArray(result)) {
    throw new Error('ActivityWatch /api/0/query/ returned non-array response.');
  }
  return result;
}

/**
 * Computes inclusive local day ISO start/end bounds for a `YYYY-MM-DD` date key.
 */
export function buildLocalDayBoundsIso(dateKey: string): {
  readonly start: string;
  readonly end: string;
} {
  const [yyyy, mm, dd] = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (!yyyy || !mm || !dd) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { start: start.toISOString(), end: end.toISOString() };
  }
  const start = new Date(yyyy, mm - 1, dd, 0, 0, 0, 0);
  const end = new Date(yyyy, mm - 1, dd, 23, 59, 59, 999);
  return { start: start.toISOString(), end: end.toISOString() };
}

/**
 * Fetches live buckets + bounded events for the selected date (or explicit start/end window)
 * directly from `aw-server`.
 */
export async function syncAwBucketsForDay(
  endpoint: AwEndpointConfig,
  options: {
    readonly date: string;
    readonly start?: string;
    readonly end?: string;
    readonly limit?: number;
    readonly bucketIds?: readonly string[];
    readonly signal?: AbortSignal;
  },
): Promise<{
  readonly buckets: Record<string, AwBucket>;
  readonly bucketCount: number;
  readonly eventCount: number;
}> {
  const rawBuckets = await fetchAwBuckets(endpoint, options.signal);
  const bounds =
    options.start && options.end
      ? { start: options.start, end: options.end }
      : buildLocalDayBoundsIso(options.date);

  const selectedIds = options.bucketIds?.length
    ? Object.keys(rawBuckets).filter((id) => options.bucketIds!.includes(id))
    : Object.keys(rawBuckets);

  const buckets: Record<string, AwBucket> = {};
  let eventCount = 0;

  await Promise.all(
    selectedIds.map(async (bucketId) => {
      const meta = rawBuckets[bucketId];
      if (!meta) return;
      const events = await fetchAwBucketEvents(endpoint, bucketId, {
        start: bounds.start,
        end: bounds.end,
        limit: options.limit ?? 2000,
        signal: options.signal,
      });
      eventCount += events.length;
      buckets[bucketId] = {
        id: meta.id,
        type: inferBucketType(meta.type, meta.id),
        client: meta.client,
        hostname: meta.hostname,
        created: meta.created,
        events,
      };
    }),
  );

  return {
    buckets,
    bucketCount: Object.keys(buckets).length,
    eventCount,
  };
}
