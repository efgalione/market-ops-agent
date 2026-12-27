# Design

## Context

See `proposal.md` for motivation and `specs/web-ui/spec.md` for the behavior contract. The current React `App` selects among four technical views. The agent client returns a completed answer with a trace ID and audit events, or an `awaiting_hitl` action with a summary and structured payload. Requests are not streamed, and the agent API does not return model token usage or inference cost. Basket costs are available as backend-formatted strings.

Pasta UI components are copied from its shadcn registry into the application. The registry's `ContextBreakdown` expects token counts and a token limit; its `CostMeter` accepts numeric values and calculates totals and shares. Neither component can be used unchanged with the available API data and the deterministic pricing boundary.

## Goals / Non-Goals

**Goals:**

- Make Consumer mode the default and expose all current technical views through an explicit Admin mode switch.
- Reuse Pasta UI chat, status/activity, and approval components while sharing the existing light/dark theme.
- Show only run state, safe activity context, and shopping costs supported by existing response fields.

**Non-Goals:**

- Add agent streaming, token/context-window telemetry, model inference-cost accounting, authentication, or authorization.
- Change agent, ingestion, or analytics API contracts or move deterministic pricing logic into the browser.

## Decisions

### Keep both modes in the existing application shell

Add a mode selector to `App` while keeping the current technical tab selection and view components under Admin mode. Consumer mode becomes the initial mode on each page load; the existing persisted light/dark theme remains shared. Mode selection is a presentation choice only and is not stored or treated as a permission check.

An Admin-only route or a new authentication layer would expand the backend/security scope and is not supported by existing identity infrastructure.

### Build Consumer chat from Pasta UI registry components

Copy the selected message, prompt, agent-status/activity, and approval components from Pasta UI's `@pastaui` shadcn registry, adding only their declared dependencies and required CSS variables. Adapt styles through shared theme tokens rather than creating a second palette.

Use the existing client methods and response union. Show a generic in-progress state while the request is pending, the existing approval flow for `awaiting_hitl`, and the returned answer or error on completion. Since the server response is not streamed, do not present simulated tool-by-tool progress.

### Derive consumer context only from returned audit events

Map known audit-event tool names and statuses to concise consumer-facing activity labels. Render this through a Pasta UI activity surface; omit unknown events and the summary when there are no supported events. Do not expose raw tool inputs/outputs, retrieved evidence, or hidden/system prompts.

Do not use Pasta UI's token-based `ContextBreakdown`: no token counts or context-window limit are returned by the backend. Adding those metrics would require a separate telemetry/API proposal.

### Keep shopping-cost rendering display-only

Read the amount and currency from structured backend values, such as `estimated_total` and `currency` in a pending basket-confirmation payload or `total_cost` in a basket-split result. Validate the expected response shape, then render the original strings without parsing or summing them. Omit the cost surface when a structured amount is unavailable; do not infer model cost.

Adapt the visual structure of Pasta UI's Cost Meter to accept a preformatted backend amount rather than its numeric item list. Do not use its numeric aggregation, percentage, or `toFixed` calculations for shopping prices.

### Preserve technical views and their contracts

The existing Admin views continue to use their current API client and behavior. Consumer actions also use the current agent ask and HITL resolution endpoints; mutation remains gated by the backend's explicit approval flow.

## Risks / Trade-offs

- **Admin mode is not protected from other application users** → Label it as a presentation-only switch and do not represent it as access control; authentication requires a separate design.
- **No streaming means no live tool progress or context tokens** → Show only pending/completed/HITL/error states and activity recorded in the final audit events.
- **Pasta UI components may expect unavailable numeric telemetry** → Adapt only their display surfaces; omit unsupported metrics and preserve backend-provided monetary strings.
- **Copied registry components add dependencies and CSS variables** → Add only dependencies required by selected components and map their styles to the shared light/dark theme.

## Migration Plan

No backend, database, or data migration is required. The web UI change defaults to Consumer mode while retaining Admin access to the current technical views. Reverting the UI commit restores the existing technical-first shell.

## Open Questions

None.
