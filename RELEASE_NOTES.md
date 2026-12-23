# Release Notes — ActivityWatch 0.2.0

- Delivered ActivityWatch Native Desktop Companion (`native`, MPL-2.0) connecting directly to local `aw-server` / `aw-server-rust` REST API (`/api/0/`) through a strictly loopback-allowlisted desktop proxy (with explicit opt-in for private LAN hosts), supporting multi-track timelines, hierarchical RegExp classification rules, and offline `aw-buckets-export.json` inspection.
- Hardened local PII redaction to scrub emails, URLs, query parameters, passwords, API keys, and standalone `Bearer` tokens (including short tokens >= 4 chars) prior to export or AI analysis.
- Adopted Nimi App Shell 0.28.0, SDK 0.27.1, and App Tools 0.18.1 with canonical session snapshot lifecycle (`snapshot.revoked` / `snapshot.view`), a strictly on-device (`local_only: true`) Focus Coach (`local_focus_coach`), and privacy-safe aggregate-only `io.github.nimiplatform.activitywatch.focus.v1` integration.
