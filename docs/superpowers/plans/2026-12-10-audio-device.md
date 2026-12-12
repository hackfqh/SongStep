# Audio Device Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL superpowers:executing-plans. Approved inline execution.
**Goal:** Detect/select/persist/test playback output device in Settings.
**Architecture:** Preferences adds optional outputDevice; output module enumerates/resolves names with ambiguity guard and manages device stream/test tone. Bridge atomically applies validated config with paused transport. Settings independently stages changes, scrollable device list.
**Tech Stack:** Rust CPAL0.15.3, NSH TSX.
**Spec:** docs/superpowers/specs/2026-12-10-audio-device-design.md
## Global Constraints
No global OS audio changes; no new dependencies. Preserve position and prior settings on failure. No Git repo; in-place edits. Isolated RAP_SETTINGS_DIR/RAP_DRAFT_DIR.
## Review Focus
Disconnected/duplicate names never fallback; test tone does not move song; stream timeout must not orphan playback; config write failure leaves previous output; default changes and restart preserve explicit-vs-default selection.
### Task1
- [x] RED persistence compatibility/device resolution/public routes tests.
- [x] GREEN native preferences/output/bridge enumeration, test, switch.
### Task2
- [x] RED UI refresh/staged selection/cancel/save/error/test.
- [x] GREEN scrollable settings audio controls; App reflects pause.
### Task3
- [x] Independent review, full verify, real Mac playback/test/persist and min-window.
- [x] Version0.14.0 build15 README/package/sign/runtime smoke.
