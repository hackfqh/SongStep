# Dual Platform Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL superpowers:executing-plans. User approved inline execution of existing design.

**Goal:** One source tree builds native Mac and Windows applications with complete isolated model runtimes.
**Architecture:** Central Rust platform/runtime helpers, shared UI path adapter, platform build scripts and common bundle verifier.
**Tech Stack:** NSH 0.8.1, Rust CPAL, Python 3.11, PowerShell/uv.
**Spec:** docs/superpowers/specs/2026-12-10-dual-platform-design.md

## Global Constraints
Keep Mac paths and behavior. Windows x64 CPU baseline; no Windows native claims without Windows execution. No Git repo: in-place edits with persistent ledger, no commits/worktree available. Tests isolate user settings/drafts.

## Review Focus
Missing HOME/LOCALAPPDATA; installed app accidentally using build-time source; Chinese/UNC/drive paths; output endpoints and parent process lifecycle; complete relocatable Python and DLLs instead of copied venv launcher.

### Task 1: Platform and UI
- [x] RED tests: Mac/Windows data/cache/resources, runtime missing behavior; drive/UNC/Chinese drop URLs; replacement saves retain data.
- [x] GREEN platform.rs shared directories/runtime/process/reveal, integrate all native modules; path utility and neutral labels.
- [x] Verify Rust and TSX focused suites.
Interfaces: platform::{data_root,cache_root,model_runtime,python_command,open_path}; src/platform.ts filePathFromUri/shortcutHint.

### Task 2: Model processes and packaging
- [x] RED UTF-8 JSON under non-UTF locale; packaging uses standalone Python, independent sites, model/notice completeness, invalid package failure.
- [x] GREEN explicit UTF-8 workers and parent liveness; shared model asset preparation, Windows setup/build/verify/bundle and package smoke scripts.
- [x] Verify Python tests and common bundle preparation on fixture runtimes; inspect PowerShell and Windows compile risks.
Interfaces: resources/beat-runtime and separation-runtime each contain python/python.exe on Windows; worker/site/models remain common. Mac layout preserved.

### Task 3: Verification and delivery
- [x] Fresh independent code review; fix Important with RED/GREEN.
- [x] Full Mac verification/native scenario, version 0.15.0 build16, docs and Windows checklist.
- [x] Full Mac package/sign/runtime smoke; record Windows native checks outstanding honestly.
