# Railway Deployment Guide

This guide deploys the web UI, ingestion API, and agent API to Railway. PostgreSQL is provided by Railway's managed PostgreSQL service. Only the web service receives a Railway public domain; browser requests to both APIs pass through its Nginx proxy over Railway private networking.

> **Public demo warning:** The proxy does not authenticate requests. Anyone on the internet who can reach the Web domain can call the ingestion and agent APIs through `/api/ingestion/*` and `/api/agent/*`. Ingestion can write data, and agent requests can consume Gemini quota. Do not send private or sensitive data to this deployment. Authentication, abuse prevention, and rate limiting are not included in this phase.

## 1. Create the Railway services

Create a Railway project with a `production` environment and add four services in that environment:

| Service name | Service type | Public access |
| --- | --- | --- |
| `Postgres` | Railway-managed PostgreSQL | No public endpoint |
| `Ingestion` | Empty service; deployed from `services/ingestion/Dockerfile` | No direct public domain; reachable through Web proxy |
| `Agent` | Empty service; deployed from `services/agent/Dockerfile` | No direct public domain; reachable through Web proxy |
| `Web` | Empty service; deployed from `services/web/Dockerfile` | Public HTTPS domain |

Use these exact service names when configuring Railway reference variables below. Leave the application services' root directories unset: the CI workflow uploads each service directory as its deployment root. Do not create public domains or TCP proxies for PostgreSQL, Ingestion, or Agent. Although the API services have no direct public domains, their routes are public through Web as described above.

Railway's managed PostgreSQL image includes the `vector` extension. Railway manages database storage; do not add a separate volume or redeploy PostgreSQL as part of routine application releases.

## 2. Initialize the database once

Install the Railway CLI and `psql`, authenticate, and link the repository root to the Railway project:

```bash
railway login
railway link
```

Connect over Railway's private SSH tunnel. This does not require making the database public:

```bash
railway connect Postgres --environment production --ssh
```

At the `psql` prompt, run the repository SQL files in order:

```text
\i db/init/001_schema.sql
\i db/init/002_seed.sql
\i db/init/003_phase4_cadence_and_preferences.sql
\i db/init/004_phase8_sipc_seed.sql
```

Verify the vector extension was created:

```sql
SELECT extname FROM pg_extension WHERE extname = 'vector';
```

These are initial bootstrap scripts, not an automated migration system. Do not rerun them as part of a release or against an existing production database. Use reviewed migrations and a database backup for later schema changes.

## 3. Configure Railway service variables

Configure variables in the corresponding service's Railway **Variables** settings. Railway reference values resolve within the same project environment.

### Ingestion

```text
DATABASE_URL=${{ Postgres.DATABASE_URL }}
GEMINI_API_KEY=<secret>
```

Railway provides `PORT`; the container listens on that value. Set the service healthcheck path to `/health`.

### Agent

```text
AGENT_API_BASE_URL=http://${{ Ingestion.RAILWAY_PRIVATE_DOMAIN }}:${{ Ingestion.PORT }}
GEMINI_API_KEY=<secret>
```

Railway provides `PORT`; the container listens on that value, preserving `AGENT_PORT` as the local-development fallback. Set the service healthcheck path to `/health`.

### Web

```text
INGESTION_UPSTREAM=http://${{ Ingestion.RAILWAY_PRIVATE_DOMAIN }}:${{ Ingestion.PORT }}
AGENT_UPSTREAM=http://${{ Agent.RAILWAY_PRIVATE_DOMAIN }}:${{ Agent.PORT }}
```

Railway provides `PORT` to the Nginx container. Set the service healthcheck path to `/health` and generate the public HTTPS domain only for this service. The frontend keeps its relative `/api/ingestion` and `/api/agent` URLs; Nginx removes those prefixes and proxies requests to the private APIs.

Keep `GEMINI_API_KEY` in Railway variables as a secret. Do not put it, the database URL, or any Railway token in `services/web` build variables or public assets.

## 4. Configure GitHub Actions

In the repository's **Settings → Secrets and variables → Actions**, add:

**Secret**

| Name | Value |
| --- | --- |
| `RAILWAY_TOKEN` | A Railway project token scoped to this project |

**Repository variables**

| Name | Value |
| --- | --- |
| `RAILWAY_PROJECT_ID` | Railway project ID |
| `RAILWAY_ENVIRONMENT_NAME` | `production` |
| `RAILWAY_INGESTION_SERVICE_ID` | Service ID of `Ingestion` |
| `RAILWAY_AGENT_SERVICE_ID` | Service ID of `Agent` |
| `RAILWAY_WEB_SERVICE_ID` | Service ID of `Web` |
| `RAILWAY_WEB_URL` | Public HTTPS URL of `Web`, without a trailing slash |

The Railway token is provided only to the production deploy job. The job runs only for pushes to `main` and depends on all existing checks plus the container build and health checks. Pull requests never deploy. Missing variables or secrets cause a visible deployment failure; they are not silently skipped.

## 5. Deploy and verify

After the phase is merged to `main`, GitHub Actions deploys Ingestion, Agent, then Web. The workflow checks the public web health endpoint and both proxied API health endpoints:

```bash
curl --fail "$RAILWAY_WEB_URL/health"
curl --fail "$RAILWAY_WEB_URL/api/ingestion/health"
curl --fail "$RAILWAY_WEB_URL/api/agent/health"
```

The ingestion check also requires `db_configured` and `retriever_configured` to be true. A `502` from an API path usually means its Railway private-domain or `PORT` reference is incorrect, or the target service is not healthy. A failed ingestion configuration check usually means `DATABASE_URL` or `GEMINI_API_KEY` is missing.

## 6. Roll back an application release

Use the Railway deployment history to redeploy the previous successful application versions for Ingestion, Agent, and Web. Keep the web service public and APIs private. Do not delete, replace, or roll back the PostgreSQL service or its managed data.

## Official Railway references

- [CLI](https://docs.railway.com/cli)
- [Private Networking](https://docs.railway.com/networking/private-networking)
- [PostgreSQL](https://docs.railway.com/databases/postgresql)
- [Variables](https://docs.railway.com/variables)
- [Healthchecks](https://docs.railway.com/deployments/healthchecks)
