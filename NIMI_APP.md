# ActivityWatch — Local Time & Focus Observatory

ActivityWatch is a privacy-first, strictly local-only Time & Focus Observatory inspired by the open-source ActivityWatch desktop tracker. Inspect multi-track daily activity timelines, classify events in real time with hierarchical RegExp category rules, scrub sensitive window titles and URLs before export, import or export authentic `aw-buckets-export.json` archives, log live local focus sessions, and optionally invoke a **strictly on-device (`local_only: true`) Focus Coach** with zero cloud upload.

## First Steps

1. **Explore the Timeline & Focus Dashboard immediately** — ActivityWatch launches straight into a pre-seeded local demonstration workday across four authentic ActivityWatch watcher buckets (`aw-watcher-window_local`, `aw-watcher-afk_local`, `aw-watcher-web-chrome_local`, and `aw-focus-sessions_local`). No account, remote server, or Nimi sign-in is required to scrub the timeline, inspect category totals, run the focus timer, edit rules, or import/export bucket JSON.
2. **Track a live local Focus Session** — Enter a task title and app tag in the **Local Focus Session Timer**, press **Start Focus** (or **Log +25m Block**), and log completed sessions directly into `aw-focus-sessions_local` so the timeline, Deep Focus Score, and hourly heatmap update immediately.
3. **Customize RegExp Category Rules** — Open **Category Rules** to edit hierarchical categories (such as `Work > Coding`, `Work > Writing & Docs`, `Communication`, or `Media & Breaks`), adjust rule priority and Deep Focus flags, and validate any app name, window title, or URL with the **Live Test-String Matcher**.
4. **Scrub Private Data & Inspect Raw Buckets** — Open **Privacy & Buckets** to enable automatic redaction of email addresses, URL paths/query tokens, API keys, and custom private regex patterns before exporting `aw-buckets-export.json` or consulting the local coach, and purge individual events or custom time ranges anytime.

## Configuration & Strictly Local-Only Focus Coach (Nimi Runtime)

Click **Focus Coach** in the top bar whenever you want on-demand focus analysis and a suggested ActivityWatch RegExp category rule powered strictly by a local model on your connected Nimi device:

- **Strict `local_only: true` Routing** — The optional `local_focus_coach` AI slot declares `local_only: true` and `allowed_routes: [local]`. Nimi Runtime enforces that inference executes strictly on a local on-device model and never routes activity summaries to cloud or third-party APIs.
- **Pre-Prompt PII Redaction** — Before building the prompt, ActivityWatch passes your daily aggregate summary through its local PII redaction filter so emails, URL paths/query strings, API tokens, and custom private patterns are scrubbed. You can inspect the exact redacted JSON payload directly inside the drawer.
- **One-Click Rule Creation** — Click **Save Suggested Category Rule to Workspace** to add the coach's validated RegExp rule directly to your live ruleset and immediately reclassify your day's timeline.

If Nimi is disconnected or no local model is configured for `local_focus_coach`, invoking the coach opens contextual Nimi guidance while keeping all local buckets, rules, and timer state completely intact.

## Privacy-Safe Cross-App Focus Integration

When connected to Nimi Runtime, ActivityWatch passively registers the read-only local integration `io.github.nimiplatform.activitywatch.focus.v1` exposing:

- `focus.summary`: returns aggregate focus metrics only (active time, AFK time, Deep Focus Score, context switches, longest streak, and per-category duration totals) — never raw window titles, URLs, emails, or individual events.
- `focus.list_rules`: returns configured hierarchical category rule definitions.

## Data Handling & Privacy

- All event buckets, RegExp rules, redaction preferences, and timer state are persisted locally in browser storage (`localStorage`) on your device.
- ActivityWatch makes zero direct external network requests and collects zero analytics or telemetry.
- Exports follow the authentic `aw-buckets-export.json` structure and automatically apply your active local PII redaction filters.

## Limitations

- This standalone local web studio does not install OS-level background window/AFK daemon watchers (`aw-watcher-window`, `aw-watcher-afk`) directly from the browser; instead, log focus blocks locally or import `aw-buckets-export.json` files exported from your desktop ActivityWatch watchers.
- On-device Focus Coach responses depend on having a local text-generation model available in Nimi Runtime.

## Help & Upstream Project

- ActivityWatch Nimi adaptation & issue tracker: https://github.com/nimiplatform/activitywatch/issues
- Upstream ActivityWatch project (MPL-2.0 License): https://github.com/ActivityWatch/activitywatch
- ActivityWatch documentation: https://docs.activitywatch.net/
