# Phase 6 Tasks: React + Tailwind CSS UI/UX

## 1. OpenSpec Proposal & Validation
- [x] Create `openspec/changes/phase-6-react-ui-ux/{proposal.md,specs/,design.md,tasks.md}`
- [ ] Pass `openspec validate --all --strict --no-interactive` with zero warnings

## 2. FastAPI Bridge Additions (`services/ingestion/`)
- [ ] Define `IngestionServiceProtocol`, `IngestTextRequest`, and `IngestTextResult` (`extra="forbid"`)
- [ ] Add `POST /v1/ingest` and `CORSMiddleware` (exposing `X-Trace-Id`) to `create_app()`
- [ ] Add unit tests covering `/v1/ingest` (200, 422, 503) and CORS headers (>= 90% coverage)

## 3. Strands Agent HTTP Server & Async HITL (`services/agent/`)
- [ ] Implement `createHttpHitlManager()` and `createAgentHttpServer()` (`GET /health`, `POST /v1/agent/ask`, `POST /v1/agent/hitl/resolve`)
- [ ] Add `npm run serve` script and Zod `.strict()` request validation
- [ ] Add unit tests covering ask, async HITL approval/rejection, and 404/400 error paths (>= 90% coverage)

## 4. React + Tailwind CSS Frontend (`services/web/`)
- [ ] Scaffold Vite + React + TypeScript + Tailwind CSS + Vitest + React Testing Library + ESLint configuration
- [ ] Implement typed API client (`src/api/client.ts`) with `X-Trace-Id` propagation and structured error handling
- [ ] Implement Ingest, Evidence & History, Basket Split, and Agent & HITL views
- [ ] Add unit/component tests achieving >= 90% coverage, passing `npm run lint`, `npm run typecheck`, and `npm run build`

## 5. E2E & CI Integration
- [ ] Add Playwright browser E2E tests covering all 4 views and HITL approval/rejection
- [ ] Update `.github/workflows/ci.yml` with `web-checks` and updated `e2e-integration`
- [ ] Run full CI verification suite locally (`pytest --cov`, `ruff`, `uv build`, `services/agent` checks, `services/web` checks, Playwright E2E, `evals`, and `openspec validate --all --strict --no-interactive`)
