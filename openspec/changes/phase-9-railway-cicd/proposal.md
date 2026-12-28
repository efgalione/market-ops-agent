# Proposal

## Why

The repository's CI validates the web UI, ingestion API, agent, evaluations, and OpenSpec, but successful changes still require manual deployment. A Railway deployment should be reproducible, keep PostgreSQL data persistent, and never publish an unverified build or server-side credentials.

## What Changes

- Add Railway deployment configuration for the web UI, ingestion API, agent API, and PostgreSQL with `pgvector`.
- Extend GitHub Actions so Railway deployment runs only after every existing CI job succeeds on a push to `main`; pull requests remain deployment-free.
- Keep the web UI public while routing its API requests to private ingestion and agent services; keep PostgreSQL private and persistent.
- Document that proxied API routes are unauthenticated and publicly reachable through the web domain; authentication and abuse prevention are out of scope.
- Document required Railway services, initial database setup, GitHub Actions secrets/variables, runtime configuration, and rollback steps.

## Capabilities

### New Capabilities

- `railway-deployment`: Defines production service topology, initialization and persistence expectations, and CI-gated Railway releases.

### Modified Capabilities

None.

## Impact

- GitHub Actions workflow and service-specific container/deployment configuration.
- Runtime port and private service URL configuration for the web UI, ingestion API, and agent.
- PostgreSQL initialization with the existing SQL scripts and a persistent Railway volume.
- Railway project setup, GitHub repository configuration, and deployment documentation.

Railway resources, project identifiers, domains, and credentials must be configured outside the repository. The database is provisioned once and is not redeployed as part of routine application releases.
