# Proposal

## Why

The existing web application leads with technical workflows, while household shoppers need a simple, plain-language way to ask questions and understand the agent's response. Add a consumer-first entry point without removing the technical views or weakening the deterministic pricing and Human-in-the-Loop safeguards.

## What Changes

- Add a chat-first Consumer mode with plain-language copy using selected Pasta UI registry components for messages, agent status/activity, and HITL approval. Make the existing Ingest, Evidence & History, Basket Split, and technical Agent views available through an explicit Admin mode switch.
- Keep Admin mode as a presentation-only switch, not an authorization boundary. Preserve the existing API contracts, all existing technical-view behavior, and the shared light/dark theme.
- Present only truthful run states supported by the current request/response flow: request in progress, awaiting HITL, completed, and error. Summarize completed tool activity in consumer-friendly language from returned audit events; do not expose system prompts, raw tool payloads, retrieved evidence, or hidden reasoning.
- Display shopping cost only when supplied by a backend response, preserving its amount and currency verbatim. Adapt the Pasta UI cost surface as needed to avoid client-side cost arithmetic or fabricated model-inference costs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-ui`: Add consumer and Admin modes, plain-language consumer chat and run/context feedback, and backend-sourced shopping-cost presentation while retaining existing technical workflows and HITL protections.

## Impact

- Affects the React application in `services/web/`, its component tests, and the web package configuration for selected components from the Pasta UI shadcn registry.
- Uses the existing `/v1/agent/ask`, `/v1/agent/hitl/resolve`, and basket-split response contracts; no backend or pricing API changes are planned.
- Consumer mode is not access-controlled. No authentication or role-management mechanism is introduced.
