# Phase 6 Tasks: React + Tailwind CSS UI/UX

## 1. OpenSpec Proposal & Validation
- [x] Create `openspec/changes/phase-6-react-ui-ux/{proposal.md,specs/,design.md,tasks.md}`
- [x] Pass `openspec validate --all --strict --no-interactive` with zero warnings

## 2. FastAPI Bridge Additions (`services/ingestion/`)
- [x] Define `IngestionServiceProtocol`, `IngestTextRequest`, and `IngestTextResult` (`extra="forbid"`)
- [x] Add `POST /v1/ingest` and `CORSMiddleware` (exposing `X-Trace-Id`) to `create_app()`
- [x] Add unit tests covering `/v1/ingest` (200, 422, 503) and CORS headers (>= 90% coverage)

## 3. Strands Agent HTTP Server & Async HITL (`services/agent/`)
- [x] Implement `createHttpHitlManager()` and `createAgentHttpServer()` (`GET /health`, `POST /v1/agent/ask`, `POST /v1/agent/hitl/resolve`)
- [x] Add `npm run serve` script and Zod `.strict()` request validation
- [x] Add unit tests covering ask, async HITL approval/rejection, and 404/400 error paths (>= 90% coverage)

## 4. React + Tailwind CSS Frontend (`services/web/`)
- [x] Scaffold Vite + React + TypeScript + Tailwind CSS + Vitest + React Testing Library + ESLint configuration
- [x] Implement typed API client (`src/api/client.ts`) with `X-Trace-Id` propagation and structured error handling
- [x] Implement Ingest, Evidence & History, Basket Split, and Agent & HITL views
- [x] Add unit/component tests achieving >= 90% coverage, passing `npm run lint`, `npm run typecheck`, and `npm run build`

## 5. E2E & CI Integration
- [x] Update `.github/workflows/ci.yml` with `web-checks`
- [x] Run full CI verification suite locally (`pytest --cov`, `ruff`, `uv build`, `services/agent` checks, `services/web` checks, `evals`, and `openspec validate --all --strict --no-interactive`)
