# Practice Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Persistent searchable local practice library with safe switching and resume playback.
**Architecture:** Extend validated draft snapshots compatibly; expose id-based library routes; keep UI list incrementally updated from checkpoint responses. Existing transport and separation outputs remain authoritative.
**Tech Stack:** NSH TSX / Rust serde / macOS.
**Spec:** docs/superpowers/specs/2026-12-08-practice-library-design.md

## Global Constraints
- Local macOS implementation, no new dependencies; preserve audio on remove.
- Tests isolate RAP_DRAFT_DIR. No Git repository: edits in place, no commits/worktrees.
- Approved design; execute inline without further approval prompts.

## Review Focus
- Save failure must prevent switching or importing over current session.
- NCM original identity survives separation to backing and subsequent checkpoints.
- Duplicate settings must never write to parent's .rapbeat path.
- Current removal must not resurrect a record on cursor autosave.
- Small windows retain reachable controls and readable timeline.

### Task 1: Draft library storage and native lifecycle
**Files:** ext/rap-audio/src/drafts.rs, bridge.rs, tests/drafts.rs; App.test.tsx public route coverage.
**Interfaces:** Extended Summary with artist,duration,position,readiness; Draft defaults label/material/variant. Routes draftRename/draftDuplicate/draftRemove/draftReveal; existing draftList/draftRestore.
- [x] Write storage tests for >12 entries, metadata, rename/clone/remove source preservation, identity selection; run RED.
- [x] Implement storage helpers and backward-compatible fields; run Rust tests GREEN.
- [x] Write public bridge tests for repeat import, separate clone project path, current-remove guard; run RED.
- [x] Implement metadata retention, import reuse, id-based routes, restore safeguards; run bridge tests GREEN.

### Task 2: Library interaction
**Files:** src/library.tsx, App.tsx, App.test.tsx.
**Interfaces:** PracticeLibrary props reactive entries/current/busy; handlers switch/play/manage. App tracks active id from checkpoint and merges summaries.
- [x] Write UI test switching paused/playing, save failure retaining state, search, rename, duplicate and remove confirmation; run RED.
- [x] Implement sidebar with disclosure and management dialog, safe flush before import/switch, list refresh/summary merging; run GREEN.
- [x] Check real macOS layout at 1360 and 1100; fix layout if needed.

### Task 3: Review, verification, package
**Files:** nsh.json, README.md, scripts/inspect-library and native scenario tests.
- [x] Full scripts/verify and native scenario; reviewer checks specified review focus.
- [x] Fix important findings with regression tests; run relevant and full checks.
- [x] Version0.10.0 build11; build/sign Rap Beat.app, verify signature and bundled runtimes.
