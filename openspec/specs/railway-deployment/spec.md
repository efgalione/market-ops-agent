# railway-deployment Specification

## Purpose

Runs the Market Ops application on Railway with a persistent pgvector database and reproducible service configuration. Production releases are gated by CI, direct API and database endpoints remain private, and the public-demo API exposure is explicit.

## Requirements

### Requirement: Production Releases Are CI-Gated
The deployment workflow SHALL deploy application services only for a push to `main` after every CI check succeeds. It MUST NOT deploy pull-request changes.

#### Scenario: Deploying a verified main revision
- **WHEN** a push to `main` completes all CI checks successfully
- **THEN** the workflow deploys the application services to the configured Railway production environment

#### Scenario: A check fails or the event is a pull request
- **WHEN** any CI check fails or the workflow event is a pull request
- **THEN** no Railway production deployment is started

### Requirement: API Services and Database Have No Direct Public Domains
The production topology SHALL expose only the web UI directly through Railway public networking. The web UI SHALL proxy API requests to the private ingestion and agent services, and PostgreSQL SHALL remain private. API requests through the public web proxy are unauthenticated and publicly reachable.

#### Scenario: A browser makes an API request
- **WHEN** the web UI sends an ingestion or agent request
- **THEN** the request is routed through the web service to the corresponding private service without requiring a public API domain

#### Scenario: An external client targets an internal service
- **WHEN** an external client attempts to access ingestion, agent, or PostgreSQL directly
- **THEN** those services are not publicly reachable

#### Scenario: An external client uses the public web proxy
- **WHEN** an external client sends a request to a proxied API route on the public web domain
- **THEN** the request is forwarded without authentication, as documented for this public demo

### Requirement: PostgreSQL Data Persists Across Releases
The Railway PostgreSQL service SHALL support `pgvector` and retain its data across application releases. Existing schema and seed scripts SHALL be applied only during deliberate database bootstrap, never during routine application releases.

#### Scenario: Bootstrapping the Railway database
- **WHEN** an operator initializes a newly provisioned Railway PostgreSQL service
- **THEN** the repository's schema and seed scripts can be applied and the vector extension is available

#### Scenario: Releasing application services
- **WHEN** the application services are redeployed with an initialized database
- **THEN** existing database data is retained and initialization scripts are not replayed against it

### Requirement: Railway Services Bind to Their Assigned Ports
The web, ingestion, and agent services SHALL listen on the port assigned by Railway and provide an HTTP health endpoint suitable for Railway health checks.

#### Scenario: Railway assigns a runtime port
- **WHEN** Railway starts an application service with a `PORT` value
- **THEN** the service listens on that port and its configured health endpoint returns a successful response when ready

### Requirement: Deployment Configuration Does Not Expose Secrets
Railway credentials and database credentials SHALL be provided through Railway or GitHub Actions secret configuration, never committed to the repository or embedded in public web assets.

#### Scenario: Deploying without required credentials
- **WHEN** the deployment job lacks a required Railway credential or service configuration
- **THEN** deployment fails explicitly and reports the missing configuration without printing secret values

#### Scenario: Building public web assets
- **WHEN** the web UI is built for production
- **THEN** its assets contain no Railway token, database credential, or other server-side secret
