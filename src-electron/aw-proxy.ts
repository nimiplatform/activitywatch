import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const AW_PROXY_PREFIX = '/_aw_proxy';
export const DEFAULT_AW_SERVER_URL = 'http://127.0.0.1:5600';
export const AW_CONNECTION_ID_HEADER = 'x-aw-connection-id';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function canonicalFileKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const fileOperationQueues = new Map<string, Promise<unknown>>();

function enqueueFileOperation<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = canonicalFileKey(filePath);
  const previous = fileOperationQueues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  const cleanup = next
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => {
      if (fileOperationQueues.get(key) === cleanup) {
        fileOperationQueues.delete(key);
      }
    });
  fileOperationQueues.set(key, cleanup);
  return next;
}

async function atomicWriteFile0600(filePath: string, content: string): Promise<void> {
  await enqueueFileOperation(filePath, async () => {
    const dir = path.dirname(filePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
    try {
      await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
      await chmod(tempPath, 0o600).catch(() => undefined);
      await rename(tempPath, filePath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
}

async function serializedReadFile(filePath: string): Promise<string> {
  return enqueueFileOperation(filePath, () => readFile(filePath, 'utf8'));
}

async function serializedRemoveFile(filePath: string): Promise<void> {
  await enqueueFileOperation(filePath, async () => {
    await rm(filePath, { force: true });
  });
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'activitywatch.invalid',
  'instance-data',
  'metadata',
  'metadata.google.internal',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export class AwProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AwProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function isLoopbackHostname(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) {
    return true;
  }
  return /^127\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/u.test(
    host,
  );
}

export function isPrivateLanHostname(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host)) {
    return false;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((part) => Number.parseInt(part, 10));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
      return false;
    }
    const [a, b] = octets;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/u.test(host)) {
    return true;
  }
  return false;
}

export interface NormalizedAwServerUrl {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly isLoopback: boolean;
  readonly allowPrivateHost: boolean;
}

/**
 * Validates and normalizes an ActivityWatch aw-server URL.
 * Strictly allows ONLY loopback (127.0.0.1 / localhost / [::1]) by default.
 * Private LAN hosts (RFC1918 / .local) require explicit `allowPrivateHost: true`.
 * Always rejects public internet hosts, metadata IPs, embedded credentials, and non-HTTP(S) schemes.
 */
export function validateAwServerUrl(
  rawUrl: string,
  options: { readonly allowPrivateHost?: boolean } = {},
): NormalizedAwServerUrl {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || hasControlChars(rawUrl)) {
    throw new AwProxyValidationError('ActivityWatch server URL must be a valid HTTP(S) URL.');
  }
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AwProxyValidationError('Invalid ActivityWatch server URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AwProxyValidationError('ActivityWatch server URL must use http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    throw new AwProxyValidationError('ActivityWatch server URL must not contain embedded credentials.');
  }
  if (parsed.search || parsed.hash) {
    throw new AwProxyValidationError('ActivityWatch server URL must not contain query or hash fragments.');
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host)) {
    throw new AwProxyValidationError('Blocked metadata or reserved host address.', 403);
  }

  const loopback = isLoopbackHostname(host);
  const privateLan = !loopback && isPrivateLanHostname(host);
  const allowPrivateHost = Boolean(options.allowPrivateHost);

  if (!loopback) {
    if (!privateLan) {
      throw new AwProxyValidationError(
        'ActivityWatch companion only allows loopback (127.0.0.1 / localhost / [::1]) or explicitly authorized private LAN hosts.',
        403,
      );
    }
    if (!allowPrivateHost) {
      throw new AwProxyValidationError(
        'Non-loopback private LAN host requires explicit user authorization.',
        403,
      );
    }
  }

  const cleanPath = parsed.pathname.replace(/\/+$/u, '');
  if (cleanPath && cleanPath !== '/api/0') {
    throw new AwProxyValidationError(
      'ActivityWatch server URL should point to the server root (for example http://127.0.0.1:5600).',
    );
  }

  return {
    serverUrl: parsed.origin,
    serverOrigin: parsed.origin,
    isLoopback: loopback,
    allowPrivateHost: !loopback && allowPrivateHost,
  };
}

export interface AwServerInfo {
  readonly hostname: string;
  readonly version: string;
  readonly testing: boolean;
  readonly device_id?: string;
}

export interface AwConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly allowPrivateHost: boolean;
  readonly hostname: string;
  readonly version: string;
  readonly testing: boolean;
  readonly connectedAt: string;
  readonly connectionId: string;
}

export function isAwProxyPathname(pathname: string): boolean {
  return pathname === AW_PROXY_PREFIX || pathname.startsWith(`${AW_PROXY_PREFIX}/`);
}

export function encodeAwProxyBaseUrl(serverOrigin: string, rendererOrigin: string): string {
  const normalized = new URL(serverOrigin).origin;
  const encodedOrigin = Buffer.from(normalized, 'utf8').toString('base64url');
  return `${rendererOrigin.replace(/\/+$/u, '')}${AW_PROXY_PREFIX}/${encodedOrigin}`;
}

export function isAllowedAwApiPathAndMethod(method: string, pathname: string): boolean {
  const upperMethod = method.toUpperCase();
  if (pathname.includes('..') || pathname.includes('\0')) {
    return false;
  }
  if (upperMethod === 'GET') {
    if (pathname === '/api/0/info') return true;
    if (pathname === '/api/0/buckets' || pathname === '/api/0/buckets/') return true;
    if (/^\/api\/0\/buckets\/[^/]+$/u.test(pathname)) return true;
    if (/^\/api\/0\/buckets\/[^/]+\/events$/u.test(pathname)) return true;
    return false;
  }
  if (upperMethod === 'POST') {
    if (pathname === '/api/0/query' || pathname === '/api/0/query/') return true;
    return false;
  }
  return false;
}

export function parseAwProxyTarget(requestUrl: string): {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly apiPathname: string;
} {
  const url = new URL(requestUrl);
  if (!isAwProxyPathname(url.pathname)) {
    throw new AwProxyValidationError('Not an ActivityWatch proxy path.', 404);
  }
  const rest = url.pathname.slice(AW_PROXY_PREFIX.length);
  const slashIdx = rest.indexOf('/', 1);
  if (!rest.startsWith('/') || slashIdx === -1) {
    throw new AwProxyValidationError('Malformed ActivityWatch proxy URL.', 400);
  }
  const encodedOrigin = rest.slice(1, slashIdx);
  const apiPathname = rest.slice(slashIdx);
  let decodedOrigin: string;
  try {
    decodedOrigin = Buffer.from(encodedOrigin, 'base64url').toString('utf8');
  } catch {
    throw new AwProxyValidationError('Invalid encoded ActivityWatch origin.', 400);
  }
  const parsedOrigin = new URL(decodedOrigin);
  if (parsedOrigin.origin !== decodedOrigin) {
    throw new AwProxyValidationError('Proxy target must be a canonical origin.', 400);
  }
  const targetUrl = new URL(`${apiPathname}${url.search}`, parsedOrigin.origin);
  if (targetUrl.origin !== parsedOrigin.origin) {
    throw new AwProxyValidationError('Proxy path attempted origin escape.', 403);
  }
  return {
    targetOrigin: parsedOrigin.origin,
    targetUrl,
    apiPathname: targetUrl.pathname,
  };
}

export class AwServerOriginAllowlist {
  private readonly origins = new Set<string>();

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    this.origins.clear();
    try {
      const raw = await serializedReadFile(this.filePath);
      const parsed = JSON.parse(raw) as { origins?: unknown };
      if (Array.isArray(parsed?.origins)) {
        for (const item of parsed.origins) {
          if (typeof item === 'string' && item.trim()) {
            try {
              const u = new URL(item);
              if (u.protocol === 'http:' || u.protocol === 'https:') {
                this.origins.add(u.origin);
              }
            } catch {
              // Ignore malformed persisted origins.
            }
          }
        }
      }
    } catch {
      // Missing file on first launch is expected.
    }
  }

  isAllowed(origin: string): boolean {
    return this.origins.has(origin);
  }

  list(): string[] {
    return [...this.origins];
  }

  async syncOrigins(nextOrigins: readonly string[]): Promise<void> {
    this.origins.clear();
    for (const item of nextOrigins) {
      try {
        this.origins.add(new URL(item).origin);
      } catch {
        // Ignore invalid origin.
      }
    }
    if (this.origins.size === 0) {
      await serializedRemoveFile(this.filePath);
      return;
    }
    await atomicWriteFile0600(
      this.filePath,
      `${JSON.stringify({ origins: [...this.origins] }, null, 2)}\n`,
    );
  }
}

export class AwConnectionStore {
  private current: AwConnectionProfile | null = null;

  constructor(
    private readonly filePath: string,
    private readonly allowlist: AwServerOriginAllowlist,
  ) {}

  get(): AwConnectionProfile | null {
    return this.current;
  }

  async load(): Promise<AwConnectionProfile | null> {
    this.current = null;
    try {
      const raw = await serializedReadFile(this.filePath);
      const parsed = JSON.parse(raw) as Partial<AwConnectionProfile>;
      if (!parsed || typeof parsed.serverUrl !== 'string') {
        return null;
      }
      const validated = validateAwServerUrl(parsed.serverUrl, {
        allowPrivateHost: Boolean(parsed.allowPrivateHost),
      });
      this.current = {
        serverUrl: validated.serverUrl,
        serverOrigin: validated.serverOrigin,
        allowPrivateHost: validated.allowPrivateHost,
        hostname: typeof parsed.hostname === 'string' ? parsed.hostname : 'unknown',
        version: typeof parsed.version === 'string' ? parsed.version : 'unknown',
        testing: Boolean(parsed.testing),
        connectedAt:
          typeof parsed.connectedAt === 'string' ? parsed.connectedAt : new Date().toISOString(),
        connectionId:
          typeof parsed.connectionId === 'string' && parsed.connectionId.trim()
            ? parsed.connectionId
            : randomUUID(),
      };
      await this.allowlist.syncOrigins([this.current.serverOrigin]);
      return this.current;
    } catch {
      return null;
    }
  }

  async save(profile: AwConnectionProfile): Promise<void> {
    this.current = profile;
    await this.allowlist.syncOrigins([profile.serverOrigin]);
    await atomicWriteFile0600(this.filePath, `${JSON.stringify(profile, null, 2)}\n`);
  }

  async clear(): Promise<void> {
    this.current = null;
    await this.allowlist.syncOrigins([]);
    await serializedRemoveFile(this.filePath);
  }
}

export async function verifyAwServerConnection(options: {
  readonly serverUrl: string;
  readonly allowPrivateHost?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<{
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly allowPrivateHost: boolean;
  readonly info: AwServerInfo;
}> {
  const validated = validateAwServerUrl(options.serverUrl, {
    allowPrivateHost: options.allowPrivateHost,
  });
  const fetchFn = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 8_000);
  try {
    const response = await fetchFn(`${validated.serverOrigin}/api/0/info`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new AwProxyValidationError(
        `ActivityWatch server returned HTTP ${response.status} from /api/0/info.`,
        response.status,
      );
    }
    const payload = (await response.json()) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new AwProxyValidationError('Invalid JSON returned by ActivityWatch /api/0/info.');
    }
    const hostname =
      typeof payload.hostname === 'string' && payload.hostname.trim()
        ? payload.hostname.trim()
        : '';
    const version =
      typeof payload.version === 'string' && payload.version.trim()
        ? payload.version.trim()
        : '';
    if (!hostname && !version) {
      throw new AwProxyValidationError(
        'Endpoint did not return valid ActivityWatch /api/0/info metadata (missing hostname/version).',
      );
    }
    return {
      serverUrl: validated.serverUrl,
      serverOrigin: validated.serverOrigin,
      allowPrivateHost: validated.allowPrivateHost,
      info: {
        hostname: hostname || 'local-workstation',
        version: version || 'unknown',
        testing: Boolean(payload.testing),
        ...(typeof payload.device_id === 'string' ? { device_id: payload.device_id } : {}),
      },
    };
  } catch (error) {
    if (error instanceof AwProxyValidationError) {
      throw error;
    }
    throw new AwProxyValidationError(
      `ActivityWatch server not detected at ${validated.serverOrigin} (${error instanceof Error ? error.message : String(error)}).`,
      502,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function handleAwProxyRequest(
  request: Request,
  options: {
    readonly allowlist: AwServerOriginAllowlist;
    readonly getActiveConnectionId?: () => string | null;
    readonly fetchImpl?: typeof fetch;
    readonly timeoutMs?: number;
  },
): Promise<Response> {
  let target: ReturnType<typeof parseAwProxyTarget>;
  try {
    target = parseAwProxyTarget(request.url);
  } catch (error) {
    const status = error instanceof AwProxyValidationError ? error.statusCode : 400;
    return Response.json(
      { error: error instanceof Error ? error.message : 'Invalid proxy request.' },
      { status },
    );
  }

  if (!options.allowlist.isAllowed(target.targetOrigin)) {
    return Response.json(
      { error: 'Target ActivityWatch origin is not in the authorized local allowlist.' },
      { status: 403 },
    );
  }

  const activeConnectionId = options.getActiveConnectionId?.();
  if (activeConnectionId) {
    const reqCid = request.headers.get(AW_CONNECTION_ID_HEADER);
    if (reqCid !== activeConnectionId) {
      return Response.json({ error: 'Stale or missing ActivityWatch connection ID.' }, { status: 403 });
    }
  }

  if (!isAllowedAwApiPathAndMethod(request.method, target.apiPathname)) {
    return Response.json(
      {
        error: `ActivityWatch proxy only permits read-only /api/0/info, /api/0/buckets/*, and /api/0/query/ requests.`,
      },
      { status: 403 },
    );
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
  try {
    const forwardedHeaders = new Headers();
    forwardedHeaders.set('accept', 'application/json');
    const contentType = request.headers.get('content-type');
    if (contentType && request.method.toUpperCase() === 'POST') {
      forwardedHeaders.set('content-type', contentType);
    }

    const body =
      request.method.toUpperCase() === 'POST' ? await request.text() : undefined;

    const upstream = await fetchFn(target.targetUrl.toString(), {
      method: request.method.toUpperCase(),
      headers: forwardedHeaders,
      body,
      redirect: 'error',
      signal: controller.signal,
    });

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    });
    responseHeaders.set('cache-control', 'no-store');

    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    return Response.json(
      {
        error: `Failed to reach ActivityWatch server: ${error instanceof Error ? error.message : String(error)}`,
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
