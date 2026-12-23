import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface IsolatedAwTestEvent {
  readonly id: number;
  readonly timestamp: string;
  readonly duration: number;
  readonly data: Readonly<Record<string, string | number | boolean>>;
}

export interface IsolatedAwTestBucket {
  readonly id: string;
  readonly type: string;
  readonly client: string;
  readonly hostname: string;
  readonly created: string;
  readonly events: readonly IsolatedAwTestEvent[];
}

export interface StartedAwTestServer {
  readonly baseUrl: string;
  readonly port: number;
  readonly requestLog: Array<{
    readonly method: string;
    readonly url: string;
    readonly body?: string;
  }>;
  readonly close: () => Promise<void>;
}

/**
 * Starts a real in-process HTTP server speaking the authentic ActivityWatch
 * `aw-server` / `aw-server-rust` `/api/0/` REST protocol with explicitly labeled
 * isolated synthetic test events.
 */
export async function startIsolatedAwTestServer(options: {
  readonly hostname?: string;
  readonly version?: string;
  readonly testing?: boolean;
  readonly enableCors?: boolean;
  readonly buckets?: readonly IsolatedAwTestBucket[];
  readonly referenceDate?: Date;
} = {}): Promise<StartedAwTestServer> {
  const ref = options.referenceDate ?? new Date(2026, 4, 15, 12, 0, 0);
  const atTime = (hour: number, minute: number) =>
    new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), hour, minute, 0, 0).toISOString();
  const created = atTime(8, 0);
  const hostname = options.hostname ?? 'isolated-test-workstation';
  const version = options.version ?? '0.13.2-rust-test';
  const testing = options.testing ?? true;

  const defaultBuckets: readonly IsolatedAwTestBucket[] = options.buckets ?? [
    {
      id: `aw-watcher-window_${hostname}`,
      type: 'currentwindow',
      client: 'aw-watcher-window',
      hostname,
      created,
      events: [
        {
          id: 101,
          timestamp: atTime(9, 0),
          duration: 3600,
          data: {
            app: 'VS Code',
            title: '[Isolated Test] aw-client.ts — activitywatch (TypeScript)',
          },
        },
        {
          id: 102,
          timestamp: atTime(10, 5),
          duration: 1200,
          data: {
            app: 'Thunderbird',
            title:
              '[Isolated Test] Re: payroll for secret-user@private.example · Authorization: Bearer topSecretBearerToken12345 password=SuperSecret99',
          },
        },
        {
          id: 103,
          timestamp: atTime(10, 30),
          duration: 900,
          data: {
            app: 'LedgerApp',
            title: '[Isolated Test] Uncategorized Monthly Budget Sheet',
          },
        },
      ],
    },
    {
      id: `aw-watcher-afk_${hostname}`,
      type: 'afkstatus',
      client: 'aw-watcher-afk',
      hostname,
      created,
      events: [
        {
          id: 201,
          timestamp: atTime(9, 0),
          duration: 5400,
          data: { status: 'not-afk' },
        },
        {
          id: 202,
          timestamp: atTime(10, 45),
          duration: 900,
          data: { status: 'afk' },
        },
      ],
    },
    {
      id: `aw-watcher-web-chrome_${hostname}`,
      type: 'web.tab.current',
      client: 'aw-watcher-web-chrome',
      hostname,
      created,
      events: [
        {
          id: 301,
          timestamp: atTime(9, 20),
          duration: 1500,
          data: {
            app: 'Chrome',
            title: '[Isolated Test] GitHub PR Review — ActivityWatch',
            url: 'https://github.com/ActivityWatch/activitywatch/pull/1632?access_token=ghp_SecretToken999999&email=dev@private.example',
          },
        },
      ],
    },
  ];

  const bucketMap = new Map<string, IsolatedAwTestBucket>(
    defaultBuckets.map((b) => [b.id, b]),
  );
  const requestLog: Array<{ method: string; url: string; body?: string }> = [];

  const server = http.createServer((req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';

    const headers: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
    };
    if (options.enableCors) {
      headers['access-control-allow-origin'] = '*';
      headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
      headers['access-control-allow-headers'] = 'content-type, accept, x-aw-connection-id';
    }

    if (method === 'OPTIONS' && options.enableCors) {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const bodyText = chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : undefined;
      requestLog.push({ method, url: rawUrl, ...(bodyText ? { body: bodyText } : {}) });

      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsed.pathname;

      if (method === 'GET' && pathname === '/api/0/info') {
        res.writeHead(200, headers);
        res.end(
          JSON.stringify({
            hostname,
            version,
            testing,
            device_id: 'isolated-device-uuid-001',
          }),
        );
        return;
      }

      if (method === 'GET' && (pathname === '/api/0/buckets/' || pathname === '/api/0/buckets')) {
        const out: Record<string, Omit<IsolatedAwTestBucket, 'events'>> = {};
        for (const [id, bucket] of bucketMap.entries()) {
          out[id] = {
            id: bucket.id,
            type: bucket.type,
            client: bucket.client,
            hostname: bucket.hostname,
            created: bucket.created,
          };
        }
        res.writeHead(200, headers);
        res.end(JSON.stringify(out));
        return;
      }

      const eventsMatch = /^\/api\/0\/buckets\/([^/]+)\/events$/u.exec(pathname);
      if (method === 'GET' && eventsMatch) {
        const bucketId = decodeURIComponent(eventsMatch[1]!);
        const bucket = bucketMap.get(bucketId);
        if (!bucket) {
          res.writeHead(404, headers);
          res.end(JSON.stringify({ message: `Bucket ${bucketId} not found` }));
          return;
        }
        const startParam = parsed.searchParams.get('start');
        const endParam = parsed.searchParams.get('end');
        const limitParam = parsed.searchParams.get('limit');
        const startMs = startParam ? Date.parse(startParam) : Number.NEGATIVE_INFINITY;
        const endMs = endParam ? Date.parse(endParam) : Number.POSITIVE_INFINITY;
        const limit = limitParam ? Number.parseInt(limitParam, 10) : bucket.events.length;

        const filtered = bucket.events
          .filter((ev) => {
            const t = Date.parse(ev.timestamp);
            return t >= startMs && t <= endMs;
          })
          .slice(0, Number.isFinite(limit) && limit >= 0 ? limit : bucket.events.length);

        res.writeHead(200, headers);
        res.end(JSON.stringify(filtered));
        return;
      }

      const bucketMetaMatch = /^\/api\/0\/buckets\/([^/]+)$/u.exec(pathname);
      if (method === 'GET' && bucketMetaMatch) {
        const bucketId = decodeURIComponent(bucketMetaMatch[1]!);
        const bucket = bucketMap.get(bucketId);
        if (!bucket) {
          res.writeHead(404, headers);
          res.end(JSON.stringify({ message: `Bucket ${bucketId} not found` }));
          return;
        }
        res.writeHead(200, headers);
        res.end(
          JSON.stringify({
            id: bucket.id,
            type: bucket.type,
            client: bucket.client,
            hostname: bucket.hostname,
            created: bucket.created,
          }),
        );
        return;
      }

      if (method === 'POST' && (pathname === '/api/0/query/' || pathname === '/api/0/query')) {
        let parsedBody: { timeperiods?: unknown; query?: unknown };
        try {
          parsedBody = JSON.parse(bodyText ?? '{}') as {
            timeperiods?: unknown;
            query?: unknown;
          };
        } catch {
          res.writeHead(400, headers);
          res.end(JSON.stringify({ message: 'Invalid JSON body' }));
          return;
        }
        const timeperiods = Array.isArray(parsedBody.timeperiods)
          ? parsedBody.timeperiods
          : [];
        const windowBucket = [...bucketMap.values()].find(
          (b) => b.type === 'currentwindow',
        );
        res.writeHead(200, headers);
        res.end(
          JSON.stringify(
            timeperiods.map(() => windowBucket?.events ?? []),
          ),
        );
        return;
      }

      res.writeHead(404, headers);
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    requestLog,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
