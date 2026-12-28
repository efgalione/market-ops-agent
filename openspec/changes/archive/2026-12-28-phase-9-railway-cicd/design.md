# Design

## Context

The current GitHub Actions workflow has independent checks for Python ingestion, the TypeScript agent, the web UI, E2E integration, OpenSpec, and offline evaluations. The ingestion and agent services expose health endpoints, but the agent defaults to port `3001` and the ingestion app is currently launched on local port `8000`. The web client already defaults to relative `/api/ingestion` and `/api/agent` paths in development.

## Goals / Non-Goals

**Goals:**
- Deliver four Railway services: a persistent PostgreSQL/`pgvector` database, private ingestion and agent APIs, and a public web UI.
- Make browser-to-API requests traverse the web service, not public API domains.
- Automatically deploy application services from the verified `main` revision, with no deployment credentials available to pull-request jobs.
- Keep database provisioning and data persistence separate from routine application releases.

**Non-Goals:**
- Creating or managing the Railway account/project, custom domains, billing, volumes, or GitHub repository secrets through CI.
- Automatically deploying database changes or replaying seed scripts on an existing database volume.
- Adding authentication or changing application business behavior.

## Decisions

- **Use separate containerized Railway services.** Give the web, ingestion, and agent independently configured Docker builds. Deploy them using Railway CLI service identifiers supplied as GitHub repository variables and one Railway token supplied as a secret. The workflow deploys application services only; the operator provisions the managed database once, and Railway manages its persistent storage. This avoids restarting a stateful database during ordinary application deploys. Alternative: deploy all services on every main push, which couples stateless releases to database availability and risks unnecessary restarts.
- **Use a web-service reverse proxy for API traffic.** Keep the browser's existing relative API paths and have the production web container proxy those paths to Railway private-network service addresses, stripping the `/api/ingestion` and `/api/agent` prefixes to match current API routes. Keep API and database services without public domains. The user selected a public demo and accepted that proxy routes remain anonymous and publicly reachable; the guide will make this limitation explicit. Alternative: compile public API URLs into the static bundle, which also requires public API exposure and browser CORS configuration.
- **Use Railway's assigned `PORT` at runtime.** Configure the agent, ingestion server, and web proxy to listen on `PORT`, while retaining existing local defaults for development. Configure health checks against the existing `/health` endpoints.
- **Use Railway's managed PostgreSQL service.** Railway's PostgreSQL image includes the `vector` extension; apply the existing SQL scripts once through a Railway database connection during deliberate bootstrap. Keep database credentials and private `DATABASE_URL` references in Railway variables. Alternative: maintain a custom PostgreSQL image and volume, which duplicates Railway's managed database support and adds avoidable operational work.
- **Gate deployment on the complete CI workflow.** Make the deploy job depend on all current checks and restrict it to `push` events on `main`. Do not grant the Railway token to pull-request jobs. Fail clearly when the token or required service identifiers are absent.
- **Document one-time setup and recovery.** Include the database volume and initialization requirements, private service references, API proxy variables, GitHub Actions secrets/variables, and rollback procedure. A redeploy must not delete or recreate the database volume.

## Risks / Trade-offs

- **Incorrect private service references prevent proxy/API connectivity** → document exact variables and validate health and API access through the web service after setup.
- **A missing Railway token or service ID blocks deployment** → validate required configuration before invoking Railway CLI and report the missing key without exposing values.
- **Anonymous callers can invoke APIs through the public web proxy and consume Gemini quota** → explicitly label this a public demo, avoid sensitive input, monitor usage, and add authentication/rate limiting before production use.
- **Initial SQL scripts are not a migration framework** → apply them only during deliberate database bootstrap and document that schema evolution requires explicit migrations.
- **Private networking or proxy configuration differs between Railway environments** → verify a production-like deployment with all APIs private before declaring the setup complete.

## Migration Plan

1. Create the Railway project and a managed PostgreSQL service; confirm `vector` is available and apply the existing SQL initialization scripts once using a Railway database connection.
2. Create the private ingestion and agent services and the public web service; set private service references, database URL, model credentials, proxy upstreams, and health checks.
3. Add the Railway token as a GitHub Actions secret and service identifiers as repository variables.
4. Merge the phase branch. Verify a successful `main` CI run deploys the three application services, then verify health and browser API calls through the public web origin.
5. To roll back an application release, redeploy the prior Railway application deployment. Do not remove or replace the PostgreSQL volume.
