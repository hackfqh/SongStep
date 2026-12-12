# Storage Settings Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Execute inline; user approved implementation.
**Goal:** Persistent configurable separation output directory with macOS settings dialog.
**Architecture:** Rust settings module owns validation and atomic config. Bridge exposes get/pick/save/reveal. Separation captures chosen directory on start and stages on destination disk. TSX dialog edits local state until Save.
**Tech Stack:** NSH0.8.1, Rust, Python worker.
**Spec:** docs/superpowers/specs/2026-12-09-storage-settings-design.md
## Global Constraints
No new dependencies; no migration; existing default unchanged; tests isolate config and drafts. No Git repository, work in place.
## Review Focus
Cancelled selection/save must retain prior config; missing external volume must not fall back; active task freezes destination; staging must be same disk; failed config write preserves previous settings.
### Task 1: native storage settings
- [x] Add failing Rust tests roundtrip/reset, invalid destination/config, atomic failure preserves config; run RED.
- [x] Implement settings module and bridge picker/save/reveal; route separation to captured output and same-disk stage; GREEN.
### Task 2: UI
- [x] Dialog UI tests cancel/save/error/reset and top-level settings open; RED.
- [x] Implement SettingsDialog, toolbar action, cmd+, binding; GREEN.
### Task 3: verify and package
- [x] Independent review + full regression; real Mac folder selection and output preservation regression.
- [x] README and0.11.0 build12, package/sign, bundled runtimes smoke.
