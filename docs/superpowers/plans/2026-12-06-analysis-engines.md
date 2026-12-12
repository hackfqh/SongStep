# Multiple Analysis Engines Implementation Plan

> Execute inline with executing-plans, using behavioral tests and a final code review.

**Goal:** Compare all three engines on seven real accompaniments and ship selectable local engines in the NSH Mac app.
**Architecture:** Rust owns engine selection and playback. A local Python worker runs pinned Beat This! checkpoints, returns beat/downbeat timestamps, and writes content-keyed cache. Project persists detected grid. TSX and Rust share grid interpolation semantics.
**Spec:** `docs/superpowers/specs/2026-12-06-analysis-engines.md`

- [x] Install isolated Python/PyTorch and verified official checkpoints; add reproducible setup with versions/licenses.
- [x] Add Python worker/cache and experiment runner; compare all seven complete WAVs with all three engines and record results without claiming ground truth accuracy.
- [x] Add compatible project/grid schema and tests for invalid grids, nonuniform snap and metronome, preserving v1 projects.
- [x] Add transactional Rust model bridge, per-session engine results cache and saved-result restore.
- [x] Add three UI choices and reanalysis, grid-aware timeline, calibration and failure feedback.
- [x] Run native/UI tests, actual model switch and native window tests, independent code review.
- [x] Bundle local runtime and checkpoints, sign/package/test Mac app and report measured outcomes and limitations.

## Verification record

- All 21 full-track analyses completed on the seven user-authorized WAVs. Raw timestamp JSONs, summary CSV, environment and report saved under experiments/beat-comparison. No human ground truth is supplied, so model agreement and four-beat structure are diagnostics, not accuracy.
- scripts/verify: 5 Python tests, NSH type check, and 20 Rust/UI tests passed.
- Native macOS test on full On The Way accompaniment: import, playback, loop gesture and all three engine switches passed. Screenshots inspected.
- Independent reviewer findings corrected and checked: model-aware arrow navigation, invalid cache-root recovery, finite cache durations. No remaining actionable issue reported.
- App-contained interpreter/site-packages/models independently analyzed On The Way from /private/tmp: small 11.674 s, full 8.122 s, cached small 0.177 s. These include process startup and framework import; not a fair speed ranking due to warm caches/order.
- scripts/package-macos produced version 0.2.0, signed all 58 embedded native files and verified the final enclosing signature. Both official checkpoints bundled; no user Python installation or network needed for inference.
- Existing default fast engine retained. Users explicitly select small/full before import or select and apply reanalysis. Model switches replace beat calibration while preserving markers/loops/volume, as shown in help.
- Limits: no manually annotated accuracy benchmark or human listening completed. Half/double-tempo and unusual bar outputs remain visible and manually correctable. CPU-only tested; no MPS claims.
