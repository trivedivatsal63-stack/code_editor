# Hermes IDE — Roadmap

A Cursor-style desktop IDE. OpenCode is the coding brain (spawned locally, driven over its HTTP
API/SDK). Memory is a SQLite-backed store that remembers the project, the chat history, and the
user, with the reasoning/consolidation step delegated to OpenCode itself rather than a separate
local model.

## Decisions made so far

- **Brain**: OpenCode, spawned as a per-workspace `opencode serve` child process, driven via the
  official `@opencode-ai/sdk` (HTTP + SSE). Not MCP, not ACP — the officially documented,
  fully-typed integration path.
- **Models**: OpenCode's own free tier (`opencode/big-pickle`, no login/API key required) is the
  default and, for now, the *only* model path. No provider/API-key configuration UI yet —
  deliberately deferred until after the product ships (see M4).
- **Memory**: SQLite (`chat_turns`, `project_facts`, `user_prefs`, `decisions`, `embeddings`).
  Embeddings for recall use a local `nomic-embed-text` model via Ollama. The extraction/reasoning
  step ("what did we just learn?") runs as a hidden OpenCode session, reusing whatever
  provider/model OpenCode already has — no separate local reasoning model.
- **Stack**: npm workspaces monorepo, Electron + React + Monaco (`apps/desktop`), two shared
  packages (`packages/opencode-bridge`, `packages/memory`).

## M1 — Core loop — done

- [x] Monorepo scaffold, Electron + Vite + React + Monaco shell
- [x] File tree, tabs, editor, chat sidebar, memory panel (facts / preferences / decisions)
- [x] `opencode-bridge`: spawns `opencode serve` with the correct workspace `cwd`, manages
      sessions, streams SSE events
- [x] `memory` package: SQLite store, embedding-based recall, OpenCode-driven consolidation
- [x] Verified live, end to end: open a folder → chat message → OpenCode (free model, zero
      config) actually writes a file to disk with the requested content

## M2 — Full editor UX — next

- [ ] Integrated terminal (xterm.js; investigate reusing OpenCode's own PTY session API before
      reaching for `node-pty`)
- [ ] Inline diff review UI for AI-proposed edits (accept/reject, not just apply-blind)
- [ ] Multiple open tabs with dirty-state indicators
- [ ] Status bar: active model, memory engine status, workspace/git branch
- [ ] Settings panel scaffold (kept minimal — no provider config yet, see M4)

## M3 — Memory polish

- [ ] Memory inspector panel — view and correct what's been remembered, not just read-only
- [ ] Better recall ranking (dedupe facts, decay stale/contradicted entries)
- [ ] Per-project vs. cross-project memory scoping

## M4 — Packaging & installer

- [ ] `electron-builder` + NSIS → single downloadable `.exe`
- [ ] First-run onboarding (bundle the OpenCode CLI, no manual install step for the user)
- [ ] Provider/model configuration UI (bring-your-own-key for paid models) — intentionally
      deferred from M1, lands here once the core product is proven
- [ ] Auto-update via `electron-updater`

## M5 — Polish

- [ ] Error handling / resilience / crash recovery for the OpenCode subprocess
- [ ] Performance pass — the renderer bundle is currently ~8MB unsplit (Monaco), needs code
      splitting
- [ ] Crash reporting (no telemetry)

## Known issues / tech debt to revisit

- Renderer main bundle is one 8.1MB chunk — fine for dev, should be split before shipping
- Port allocation for `opencode serve` is a simple incrementing counter with no collision-retry
- Only one workspace/bridge/session at a time — no multi-window or multi-project support yet
