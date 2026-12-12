# Recent Projects Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Approved inline implementation, no new approval needed.
**Goal:** Startup recent5 projects with paused restore or explicit resume playback.
**Architecture:** Compatible draft lastOpenedAt and native metadata retain open chronology. A focused startup component sorts/projects summaries and reuses existing App selectPractice. Sidebar remains full library.
**Tech Stack:** NSH0.8.1 TSX/Rust.
**Spec:** docs/superpowers/specs/2026-12-09-recent-projects-design.md
## Global Constraints
No data moves; old drafts compatible. Test config+drafts isolated. No Git repo; in-place work with ledger. Version0.12.0 build13.
## Review Focus
Autosave must preserve lastOpenedAt; missing/corrupt projects don't change opened date; explicit play only; sidebar/central duplicated titles must have scoped accessibility IDs; minimum window fit and startup-loading vs true empty state.
### Task1: open chronology
- [x] Add Rust draft roundtrip/legacy and public route tests that open updates but settings/position/separation checkpoints preserve date; RED.
- [x] Add fields, native metadata propagation on new/restore/duplicate/relocate; GREEN.
### Task2: startup UI
- [x] Pure recent selection test >5/legacy and UI click/continue/viewall/missing tests; RED.
- [x] Create src/recent.ts + src/startup.tsx; replace old recovery UI; GREEN.
### Task3: delivery
- [x] Full verify and independent review; realMac1100/1360 startup rendering, restart, open/play/viewall.
- [x] README/update version, package/sign and embedded runtime smoke.
