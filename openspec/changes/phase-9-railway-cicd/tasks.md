# Tasks

## 1. Containerized Railway Services

- [x] 1.1 Add production Dockerfiles for ingestion and agent; preserve local port defaults while honoring Railway `PORT`, and verify Docker builds plus health endpoints.
- [x] 1.2 Add a web container that serves the built UI and proxies relative API paths to private service URLs; verify route rewriting, proxy configuration, and that production assets contain no server-side secrets.
- [x] 1.3 Use Railway's managed PostgreSQL service with its `vector` extension; verify the existing initialization SQL scripts can be applied through a Railway database connection without exposing a public database endpoint.

## 2. Railway CI/CD Workflow

- [x] 2.1 Extend the GitHub Actions workflow with a deploy job that depends on every existing check and runs only for successful pushes to `main`; verify PRs and failed checks cannot deploy.
- [x] 2.2 Deploy the three application services with Railway CLI using externally configured service identifiers and token; verify missing configuration fails explicitly without printing secrets.
- [x] 2.3 Add deployment-specific checks for image builds, runtime ports, health endpoints, and web-to-private-API routing; run the focused tests and workflow validation.

## 3. Deployment Operations Documentation

- [x] 3.1 Document Railway service creation, pgvector initialization, private service references, public-demo API exposure, runtime variables, GitHub Actions secret/variable names, initial deployment, and rollback; verify commands and setup steps against the implementation.
- [x] 3.2 Link the Railway deployment guide from the README and verify all referenced paths and configuration names exist.

## 4. Integration Verification

- [x] 4.1 Run ingestion and agent unit tests, lint, formatting/type checks, and package builds; verify existing coverage thresholds remain satisfied.
- [x] 4.2 Run web tests, lint, type checks, build, and the Playwright RAG + Agent E2E suite; verify the existing API proxy behavior remains intact.
- [x] 4.3 Run offline evaluations and `openspec validate --all --strict --no-interactive`; verify every CI check passes with no warnings.

## Workflow follow-up

- After this phase is merged, archive `phase-9-railway-cicd` in a separate `chore/archive-phase-9` PR.
