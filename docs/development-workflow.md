# Development Workflow (OpenSpec & Atomic PRs)

This project is built incrementally in **phases**, with **one atomic PR per phase** and mandatory OpenSpec artifacts (`@fission-ai/openspec`).

## PR & Commit Discipline

Every commit **must** include both a conventional title and a concise, informative commit description body summarizing the key changes and scope (never leave the description empty):

1. **Sync & Branch:** `git checkout -b phase-X/<slug>` from an up-to-date `main` (confirming the previous phase PR is merged).
2. **Commit 1 — `docs(spec): propose phase X - <title>`:** OpenSpec change artifacts only (`openspec/changes/<name>/` with `proposal.md`, `specs/`, `design.md`, and `tasks.md`). Pause for explicit user audit and approval before implementing (amend Commit 1 if adjustments are requested).
3. **Commit 2 — `feat(phase-X): implement <title>`:** Minimal, well-tested implementation satisfying every OpenSpec acceptance criterion.
4. **Commit 3 (optional, if applicable) — `test(phase-X): add <feature> smoke test`:** Add a runnable manual smoke test (e.g., under `services/ingestion/examples/`) to verify the phase end-to-end. Ask for explicit user approval before committing.
5. **Commit 4 (optional, if applicable) — `docs(phase-X): add <guide>`:** Add a new technical documentation entry under `docs/` (and link it in `README.md`) if the phase justifies it. Ask for explicit user approval before committing.
6. **Subsequent commits (if needed) — `fix(phase-X)` / `ci(phase-X): ...`:** Targeted fixes from review, testing, CI, or evals.

## Workspace Skill: `agent-rag-openspec`

This repository includes a reusable workspace skill at [`.agents/skills/agent-rag-openspec/SKILL.md`](../.agents/skills/agent-rag-openspec/SKILL.md) that encodes the Agent + Hybrid RAG architectural boundaries and OpenSpec + atomic PR workflow so coding agents can follow or adapt it across phases and other Agent + RAG projects.
