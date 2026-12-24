> **Independent Nimi adaptation** of [ActivityWatch/activitywatch](https://github.com/ActivityWatch/activitywatch)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# ActivityWatch (Nimi Strict Local-Only Adaptation)

Privacy-first, strictly `local_only` Nimi v2 adaptation of [ActivityWatch](https://github.com/ActivityWatch/activitywatch) (`managed-web` + `web` carriers, dev port `4522`, `app_id: io.github.nimiplatform.activitywatch`).

## Upstream Provenance & License

- **Upstream repository**: `https://github.com/ActivityWatch/activitywatch`
- **Upstream baseline commit**: `9e4ec6e` (`fix(changelog): skip the commit link on entries that already link their PR (#1632)`)
- **License**: Mozilla Public License 2.0 (MPL-2.0) — preserved verbatim in [LICENSE.txt](./LICENSE.txt).

## Key Features

- **Timeline & Focus Dashboard (`src/components/TimelineDashboard.tsx`)**: Multi-track interactive SVG day timeline scrubber (`aw-watcher-window`, `aw-watcher-afk`, `aw-watcher-web`, `aw-focus-sessions`), KPI strip (Active Time, Deep Focus Score %, Top Category, Active Category Rules), Donut Category Breakdown SVG, 24-Hour Focus Intensity Heatmap SVG, live local Focus Session Timer, and authentic `aw-buckets-export.json` import/export.
- **Hierarchical RegExp Category Classifier (`src/core/classifier.ts`, `src/components/CategoryRulesView.tsx`)**: Real JavaScript RegExp pattern classification with priority precedence, live reclassification across buckets, rule CRUD, and interactive test-string matcher.
- **Privacy & Bucket Inspector (`src/core/redaction.ts`, `src/components/PrivacyBucketsView.tsx`)**: Local PII/URL/token/custom-regex scrubbing applied prior to JSON export and local AI summaries, plus per-event deletion and time-range purging.
- **Strict `local_only` Nimi v2 Integration (`src/nimi/`)**:
  - `local_focus_coach` AI slot pinned to `local_only: true`, `allowed_routes: [local]`, `required: false`.
  - On-demand Focus Coach slide-over drawer hosting `<nimi-model-pill slot-id="local_focus_coach">` with resilient small-model JSON/Markdown parsing and 1-click saving of suggested RegExp rules.
  - Passive lifecycle (`src/nimi/runtime.ts`) retaining all local state across transient disconnects.
  - Read-only cross-app integration provider `io.github.nimiplatform.activitywatch.focus.v1` (`focus.summary`, `focus.list_rules`) exposing only aggregates and rule definitions.

## Development & Verification

```bash
pnpm install
pnpm exec nimi-app sync
pnpm exec tsc --noEmit
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```
