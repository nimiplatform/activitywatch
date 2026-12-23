// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AW_CONNECTION_ID_HEADER,
  AwConnectionStore,
  AwServerOriginAllowlist,
  encodeAwProxyBaseUrl,
  handleAwProxyRequest,
  validateAwServerUrl,
  verifyAwServerConnection,
} from '../src-electron/aw-proxy';
import {
  establishAwEndpoint,
  fetchAwBucketEvents,
  fetchAwBuckets,
  fetchAwServerInfo,
  runAwCanonicalQuery,
  syncAwBucketsForDay,
  validateClientAwServerUrl,
} from '../src/core/aw-client';
import { computeDayAnalytics } from '../src/core/classifier';
import { buildPrivacySafeCoachContext } from '../src/core/redaction';
import { createEmptyWorkspaceState, DEFAULT_CATEGORY_RULES } from '../src/core/seed';
import { startIsolatedAwTestServer, type StartedAwTestServer } from './aw-test-server';

describe('Real aw-server REST Protocol & Electron Proxy Security', () => {
  let server: StartedAwTestServer | null = null;
  let tempDir: string | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it('enforces strict loopback-by-default URL policy and blocks public/metadata/unauthorized LAN hosts', () => {
    expect(validateAwServerUrl('http://127.0.0.1:5600').isLoopback).toBe(true);
    expect(validateAwServerUrl('http://localhost:5600').isLoopback).toBe(true);
    expect(validateAwServerUrl('http://[::1]:5600').isLoopback).toBe(true);

    // Private LAN blocked by default unless explicitly authorized
    expect(() => validateAwServerUrl('http://192.168.1.42:5600')).toThrow(/explicit/i);
    expect(() => validateClientAwServerUrl('http://192.168.1.42:5600', false)).toThrow(
      /Allow private LAN host/i,
    );
    expect(
      validateAwServerUrl('http://192.168.1.42:5600', { allowPrivateHost: true })
        .allowPrivateHost,
    ).toBe(true);
    expect(
      validateClientAwServerUrl('http://192.168.1.42:5600', true).origin,
    ).toBe('http://192.168.1.42:5600');

    // Public hosts, metadata IPs, and embedded credentials ALWAYS blocked even if allowPrivateHost is true
    expect(() =>
      validateAwServerUrl('https://example.com:5600', { allowPrivateHost: true }),
    ).toThrow(/loopback/i);
    expect(() =>
      validateAwServerUrl('http://169.254.169.254/latest', { allowPrivateHost: true }),
    ).toThrow(/Blocked/i);
    expect(() =>
      validateAwServerUrl('http://user:pass@127.0.0.1:5600', { allowPrivateHost: true }),
    ).toThrow(/credentials/i);
    expect(() =>
      validateClientAwServerUrl('https://evil.example.org', true),
    ).toThrow(/Public internet hosts are blocked/i);
  });

  it('connects to real local aw-server HTTP endpoints (/info, /buckets/, /events, /query/) and aggregates isolated test events accurately', async () => {
    const refDate = new Date(2026, 4, 15, 12, 0, 0);
    server = await startIsolatedAwTestServer({ referenceDate: refDate });

    const { endpoint, info } = await establishAwEndpoint({
      serverUrl: server.baseUrl,
    });
    expect(info.hostname).toBe('isolated-test-workstation');
    expect(info.version).toBe('0.13.2-rust-test');
    expect(info.testing).toBe(true);

    const directInfo = await fetchAwServerInfo(endpoint);
    expect(directInfo.device_id).toBe('isolated-device-uuid-001');

    const rawBuckets = await fetchAwBuckets(endpoint);
    expect(Object.keys(rawBuckets).sort()).toEqual([
      'aw-watcher-afk_isolated-test-workstation',
      'aw-watcher-web-chrome_isolated-test-workstation',
      'aw-watcher-window_isolated-test-workstation',
    ]);

    const synced = await syncAwBucketsForDay(endpoint, {
      date: '2026-05-15',
      limit: 500,
    });
    expect(synced.bucketCount).toBe(3);
    expect(synced.eventCount).toBe(6);

    const analytics = computeDayAnalytics(
      synced.buckets,
      DEFAULT_CATEGORY_RULES,
      '2026-05-15',
    );
    // 3600s VS Code + 1200s Thunderbird + 900s LedgerApp = 5700s active; 900s AFK
    expect(analytics.activeSeconds).toBe(5700);
    expect(analytics.deepFocusSeconds).toBe(3600);
    expect(analytics.afkSeconds).toBe(900);
    expect(analytics.topCategory?.path).toBe('Work > Coding');

    // Verify bounded start/end/limit query params were sent on /events
    const eventReqs = server.requestLog.filter((r) => r.url.includes('/events'));
    expect(eventReqs.length).toBe(3);
    for (const req of eventReqs) {
      expect(req.url).toContain('start=');
      expect(req.url).toContain('end=');
      expect(req.url).toContain('limit=500');
    }

    // Verify optional read-only POST /api/0/query/
    const queryResult = await runAwCanonicalQuery(endpoint, {
      timeperiods: ['2026-05-15T00:00:00Z/2026-05-15T23:59:59Z'],
      query: ['RETURN = query_bucket("aw-watcher-window_isolated-test-workstation");'],
    });
    expect(queryResult).toHaveLength(1);
    expect(Array.isArray(queryResult[0])).toBe(true);

    // Verify sensitive tokens, auth headers, emails, passwords in live aw-server events are scrubbed before AI context
    const baseState = createEmptyWorkspaceState(refDate);
    const liveState = {
      ...baseState,
      buckets: synced.buckets,
      dataSource: 'live-server' as const,
      selectedDate: '2026-05-15',
    };
    const coachCtx = buildPrivacySafeCoachContext(liveState, analytics, {
      selectedBucketIds: ['aw-watcher-window_isolated-test-workstation'],
    });
    const serialized = JSON.stringify(coachCtx);
    expect(coachCtx.scopedBucketIds).toEqual(['aw-watcher-window_isolated-test-workstation']);
    expect(coachCtx.redactionsApplied).toBeGreaterThanOrEqual(3);
    expect(serialized).not.toContain('secret-user@private.example');
    expect(serialized).not.toContain('topSecretBearerToken12345');
    expect(serialized).not.toContain('SuperSecret99');
    expect(serialized).not.toContain('ghp_SecretToken999999');

    // Verify single-bucket fetch works too
    const windowEvents = await fetchAwBucketEvents(
      endpoint,
      'aw-watcher-window_isolated-test-workstation',
      { limit: 2 },
    );
    expect(windowEvents).toHaveLength(2);
  });

  it('proxies authorized aw-server requests through Electron aw-proxy and rejects unauthorized origins or write methods', async () => {
    const refDate = new Date(2026, 4, 15, 12, 0, 0);
    server = await startIsolatedAwTestServer({ referenceDate: refDate });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'aw-proxy-test-'));

    const allowlist = new AwServerOriginAllowlist(path.join(tempDir, 'allowlist.json'));
    const store = new AwConnectionStore(path.join(tempDir, 'connection.json'), allowlist);

    const verified = await verifyAwServerConnection({ serverUrl: server.baseUrl });
    expect(verified.info.hostname).toBe('isolated-test-workstation');

    await store.save({
      serverUrl: verified.serverUrl,
      serverOrigin: verified.serverOrigin,
      allowPrivateHost: false,
      hostname: verified.info.hostname,
      version: verified.info.version,
      testing: verified.info.testing,
      connectedAt: new Date().toISOString(),
      connectionId: 'conn-123',
    });

    const proxyBase = encodeAwProxyBaseUrl(verified.serverOrigin, 'https://activitywatch.invalid');

    // Allowed GET /api/0/buckets/ succeeds with matching connection ID
    const okRes = await handleAwProxyRequest(
      new Request(`${proxyBase}/api/0/buckets/`, {
        method: 'GET',
        headers: { [AW_CONNECTION_ID_HEADER]: 'conn-123' },
      }),
      {
        allowlist,
        getActiveConnectionId: () => store.get()?.connectionId ?? null,
      },
    );
    expect(okRes.status).toBe(200);
    const bucketsJson = (await okRes.json()) as Record<string, unknown>;
    expect(Object.keys(bucketsJson)).toContain(
      'aw-watcher-window_isolated-test-workstation',
    );

    // Stale/missing connection ID rejected with 403
    const badCidRes = await handleAwProxyRequest(
      new Request(`${proxyBase}/api/0/buckets/`, {
        method: 'GET',
        headers: { [AW_CONNECTION_ID_HEADER]: 'wrong-id' },
      }),
      {
        allowlist,
        getActiveConnectionId: () => store.get()?.connectionId ?? null,
      },
    );
    expect(badCidRes.status).toBe(403);

    // Write method POST /api/0/buckets/<id>/events rejected with 403 (read-only companion boundary)
    const writeRes = await handleAwProxyRequest(
      new Request(`${proxyBase}/api/0/buckets/test/events`, {
        method: 'POST',
        headers: { [AW_CONNECTION_ID_HEADER]: 'conn-123' },
        body: '{}',
      }),
      {
        allowlist,
        getActiveConnectionId: () => store.get()?.connectionId ?? null,
      },
    );
    expect(writeRes.status).toBe(403);

    // Unlisted origin rejected with 403
    const unlistedBase = encodeAwProxyBaseUrl('http://127.0.0.1:5999', 'https://activitywatch.invalid');
    const unlistedRes = await handleAwProxyRequest(
      new Request(`${unlistedBase}/api/0/info`, {
        method: 'GET',
        headers: { [AW_CONNECTION_ID_HEADER]: 'conn-123' },
      }),
      {
        allowlist,
        getActiveConnectionId: () => store.get()?.connectionId ?? null,
      },
    );
    expect(unlistedRes.status).toBe(403);

    // Clearing connection removes persisted allowlist
    await store.clear();
    expect(allowlist.isAllowed(verified.serverOrigin)).toBe(false);
  });

  it('reports an honest offline error without falling back to fake data when aw-server is unreachable', async () => {
    // Bind and immediately close an ephemeral loopback port so connection fails deterministically
    const tempServer = await startIsolatedAwTestServer();
    const closedUrl = tempServer.baseUrl;
    await tempServer.close();

    await expect(
      verifyAwServerConnection({ serverUrl: closedUrl, timeoutMs: 2_000 }),
    ).rejects.toThrow(/ActivityWatch server not detected/i);
  });
});
