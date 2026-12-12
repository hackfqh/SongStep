# Next Lyric Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL superpowers:executing-plans. User approved inline execution.
**Goal:** Current lyric plus upcoming lyric and entry countdown in follow practice.
**Architecture:** Pure preview selector derives current/future/phase and beat-aware countdown; focused LyricPreview component retains TimedLyric. FollowPractice supplies project, lines, playback and target caption; responsive width via onLayout.
**Tech Stack:** NSH0.8.1 TypeScript/TSX.
**Spec:** docs/superpowers/specs/2026-12-09-next-lyric-design.md
## Global Constraints
No native data changes, dependencies, or audio modification. Existing target line stays independent. Tests isolated draft/settings. No Git repo, edit in place.
## Review Focus
End-exclusive boundaries and gaps; jump/loop back updates preview; selected target never overrides next; pre-roll freezes position so include remaining time; minimum-width and long lyrics must keep playback reachable.
### Task1
- [x] Write selector and UI component tests RED (boundary/gap/end/empty/variable beat, target independent, narrow layout/pre-roll).
- [x] Implement src/lyric-preview.tsx and integrate follow.tsx, tests GREEN.
### Task2
- [x] Independent review, scripts/verify, real Mac 1100/1360 screenshots and jump transitions.
- [x] README/version0.13.0 build14; full package/sign/runtime smoke.
