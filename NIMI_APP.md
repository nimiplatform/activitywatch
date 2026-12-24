# ActivityWatch — Local Desktop Companion

ActivityWatch for Nimi is a privacy-first native desktop companion that connects directly to your running local `aw-server` or `aw-server-rust` REST API (`http://127.0.0.1:5600/api/0/`) through a strictly loopback-allowlisted desktop proxy. Inspect real watcher buckets (`aw-watcher-window_*`, `aw-watcher-afk_*`, `aw-watcher-web-*`), classify time with live hierarchical RegExp rules, scrub emails, URLs, passwords, and auth tokens locally, open offline `aw-buckets-export.json` files, and invoke a **strictly on-device (`local_only: true`) Focus Coach** with zero cloud upload.

## First Steps

1. **Connect to your local ActivityWatch daemon (`aw-server` / `aw-server-rust`)** — Start ActivityWatch (`aw-qt`, `aw-server`, or `aw-server-rust`) on your workstation, verify the loopback URL (`http://127.0.0.1:5600`), and click **Connect & Sync**. The companion calls `GET /api/0/info`, discovers real watcher buckets via `GET /api/0/buckets/`, and loads time-bounded events via `GET /api/0/buckets/<bucket_id>/events`.
2. **Inspect offline `aw-buckets-export.json` exports** — If `aw-server` is not running yet, the companion honestly reports that no ActivityWatch server was detected (it never substitutes fake live data). You can inspect any real `aw-buckets-export.json` export file offline or explicitly click **Import Isolated Sample Export (JSON)** to try the timeline and redaction tools on a clearly labeled synthetic fixture.
3. **Customize RegExp Category Rules** — Open **Category Rules** to edit hierarchical categories (`Work > Coding`, `Work > Writing & Docs`, `Communication`, etc.), adjust priority and Deep Focus flags, and test patterns live.
4. **Scrub Sensitive Titles & URLs** — Open **Privacy & Buckets** to verify automatic redaction of emails, URL query strings/paths, `Authorization` headers, API tokens, passwords, and custom patterns before exporting `aw-buckets-export.json` or running on-device focus analysis.

## Configuration & Strictly Local-Only Focus Coach (Nimi Runtime)

Click **Focus Coach** in the top bar whenever you want on-demand focus analysis and a suggested ActivityWatch RegExp category rule powered strictly by a local model on your connected Nimi device:

- **Strict `local_only: true` Routing** — The optional `local_focus_coach` AI slot declares `local_only: true` and `allowed_routes: [local]`. Nimi Runtime enforces on-device inference and never routes activity summaries to cloud or third-party APIs.
- **Explicit Scope Selection & Pre-Prompt PII Redaction** — Before sending anything to your local model, choose the exact buckets and date in scope, inspect the redacted aggregate summary preview, and confirm approval. Sensitive emails, URL paths/query tokens, `Authorization` headers, passwords, API keys, and custom private patterns are scrubbed before prompt construction.
- **One-Click Rule Creation** — Save any validated RegExp rule proposed by the local coach straight into your workspace ruleset.

## Privacy-Safe Cross-App Focus Integration

When connected to Nimi Runtime, ActivityWatch passively registers the read-only local integration `io.github.nimiplatform.activitywatch.focus.v1` exposing:

- `focus.summary`: returns aggregate focus metrics only (active time, AFK time, Deep Focus Score, context switches, longest streak, and per-category duration totals) — never raw window titles, URLs, emails, or individual events.
- `focus.list_rules`: returns configured hierarchical category rule definitions.

## Data Handling & Privacy

- **Loopback-by-default proxy**: The native desktop proxy allows only loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) by default, permits private LAN hosts only when explicitly authorized by the user, blocks cloud metadata and public internet hosts, and restricts proxied traffic strictly to read-only `/api/0/info`, `/api/0/buckets/*`, and `/api/0/query/` routes.
- **Session & revocation hygiene**: Live-fetched `aw-server` activity events are held in memory only and never cached in unencrypted browser `localStorage`. On Nimi sign-out, access revocation, or account switch, all in-flight requests are aborted and loaded activity events, buckets, and AI summaries are immediately cleared while your configured server URL and local drafts are preserved across same-view transient disconnects.
- Zero publisher external network requests, zero analytics, and zero telemetry.

## Limitations

- This desktop companion connects to your existing ActivityWatch daemon (`aw-server` / `aw-server-rust`) and OS watchers (`aw-watcher-window`, `aw-watcher-afk`, `aw-watcher-web`); it does not install background OS window/input hooks itself.
- On-device Focus Coach responses require a local text-generation model configured in Nimi Center.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/activitywatch) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream ActivityWatch project (MPL-2.0 License): https://github.com/ActivityWatch/activitywatch
- ActivityWatch documentation: https://docs.activitywatch.net/
