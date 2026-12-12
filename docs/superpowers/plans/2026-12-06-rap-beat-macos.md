# Rap Beat macOS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Deliver a local NSH macOS beat-analysis and rap-practice application.

**Architecture:** TSX owns the native NSH window and Canvas views. A Rust nshm owns decoding, analysis, audio transport, project validation and disk operations. Playback sample position is the common clock for accompaniment, metronome and visuals.

**Tech Stack:** NSH 0.8.1, Rust, Symphonia decoding, CPAL output, serde JSON, TSX Canvas.

**Spec:** `docs/superpowers/specs/2026-12-06-rap-beat-macos.md`

## Global Constraints

- macOS first, NSH interface, MP3/WAV, local processing.
- Stable tempo, 4/4, original speed.
- Preserve calibration, markers and loop ranges across project reloads.
- Keep dependencies/tools inside this project; no system tool replacement.

## Review Focus

- Silent/very short audio must not report a confident musical tempo.
- A/B selection and playback positions must remain inside audio bounds.
- Missing source audio must permit relocation without losing project settings.
- Invalid project files must fail visibly without destroying the current session.
- Output device/decoder errors and repeated imports must leave consistent state.

### Task 1: Toolchain and native foundation

Files: `nsh.json`, `tsconfig.json`, `ext/rap-audio/Cargo.toml`, `scripts/nsh`.

- [x] Install project-local NSH and Rust, create mixed app configuration and runtime wrapper.
- [x] Build the native module and verify NSH discovers its generated declarations.

### Task 2: Audio analysis and project model

Files: `ext/rap-audio/src/analysis.rs`, `project.rs`, integration tests.

Interfaces: `analyze(samples, sample_rate) -> Analysis`; JSON project with BPM, first downbeat seconds, markers and loop range.

- [x] Add regression tests for known click tempos/offset, silence and malformed projects; run to establish failures.
- [x] Implement MP3/WAV decoding, compact min/max waveform, onset-period analysis, and validated project persistence.
- [x] Run native tests.

### Task 3: Sample-clock transport and NSH bridge

Files: `ext/rap-audio/src/transport.rs`, `lib.rs`.

Interfaces: `RapAudio.request(route, body) -> Promise<string>` for load, status, transport, settings and file dialogs.

- [x] Test pause/seek, loop boundary continuity, count-in and metronome using the actual audio rendering function.
- [x] Implement CPAL playback with sample-clock position, mixing metronome clicks and optional count-in between loops.
- [x] Implement async native requests, file dialogs, transactional import/project restore and relocation.
- [x] Run native tests and native build.

### Task 4: Practice interface

Files: `App.tsx`, `src/timeline.tsx`, `src/model.ts`, `App.test.tsx`.

- [x] Implement empty/loading/error states, transport and large four-beat display.
- [x] Implement local Canvas waveform, overview, zoom, follow, seek, snapped loop selection and handles.
- [x] Implement calibration, marker editing, count-in/metronome controls, save/open/relocate.
- [x] Check NSH types and exercise main interface interactions through NSH tests.

### Task 5: Verify and package

Files: `README.md`, `scripts/verify`, packaged `.app` under `.nsh/out`.

- [x] Run native test suite, NSH check/test and macOS release package.
- [x] Launch the native application and inspect what available tools permit.
- [x] Document exact startup command, artifacts and any unverified audio/UI behavior.

## Execution record

- Empty workspace, no preexisting repository or user changes. Work directly in the supplied directory.
- User explicitly approved the feature proposal and asked to begin development; proceed without another plan approval round.

- Verification completed: `scripts/nsh check`; `scripts/nsh test` (10 Rust + 3 UI = 13 passed); `scripts/inspect-macos` (1 native window test passed, actual output stream started).
- Native screenshot inspection confirmed waveform, four-beat display, live playhead, and dragged/snapped loop region. Replaced press cancellation handlers with PanResponder after a failing drag regression test.
- Independent reviewer findings fixed: serialize playback, freeze timeline during drag, recreate failed audio outputs, and apply settings against confirmed queued state.
- Packaged and launched `.nsh/out/Rap Beat.app` using `nsh package --target macos --run`. App is Apple Silicon, macOS 14+, approximately 30 MB, ad hoc signed.
- Remaining validation boundary: no user-supplied commercial accompaniment or physical output-device disconnect tested; synthetic fixtures and simulated disconnect cover deterministic logic. Real musical beat/downbeat accuracy and per-device acoustic latency require listening with representative tracks.
