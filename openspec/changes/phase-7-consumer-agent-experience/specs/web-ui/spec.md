# Spec Delta

## ADDED Requirements

### Requirement: Consumer and Admin Modes
The web application SHALL open in a consumer-first interface with plain-language copy and provide an explicit switch to the existing technical Admin views. Both modes MUST use the same brand theme, typography, colors, and navigation tokens; the Admin switch is presentation-only and MUST NOT be treated as authentication or authorization.

#### Scenario: Household shopper opens the application
- **WHEN** a user opens the web application without selecting a mode
- **THEN** the application presents the consumer interface as the default

#### Scenario: User switches to Admin mode
- **WHEN** a user selects the Admin entry
- **THEN** the application makes the existing Agent & HITL, Basket Split, Ingest, and Evidence & History views available with their existing behavior and APIs

#### Scenario: User switches modes while using a theme
- **WHEN** a user moves between Consumer and Admin modes in light or dark theme
- **THEN** shared brand styling remains aligned and the selected theme is preserved

### Requirement: Consumer Agent Chat and Run Feedback
The consumer interface SHALL support plain-language interaction with the existing agent ask and HITL resolution contracts, showing only run states evidenced by the current request and response flow.

#### Scenario: Agent request is still in progress
- **WHEN** the agent request has not yet returned
- **THEN** the interface shows an accessible in-progress state without claiming unreported execution steps

#### Scenario: Agent request completes or fails
- **WHEN** the agent returns a completed response or a request error
- **THEN** the interface displays the response or a recoverable error, respectively

#### Scenario: Agent requests a consequential action
- **WHEN** the agent returns `awaiting_hitl`
- **THEN** the interface presents the action and its returned summary in plain language and requires an explicit approval or rejection through the existing HITL resolution contract before the mutation can proceed

### Requirement: Consumer-Safe Agent Activity Context
After a completed run, the consumer interface SHALL summarize tool activity only from audit events returned by the agent, using understandable labels and statuses. It MUST NOT expose system prompts, raw tool payloads, retrieved evidence text, or hidden reasoning.

#### Scenario: Completed run includes audit events
- **WHEN** a completed response contains audit events
- **THEN** the interface presents a concise consumer-safe summary based on those events

#### Scenario: Completed run has no audit events
- **WHEN** a completed response contains no audit events
- **THEN** the interface omits the activity summary instead of inventing context

### Requirement: Backend-Sourced Consumer Shopping Cost
The consumer interface SHALL display a shopping amount only when a backend response supplies a structured amount and currency, preserving their returned values without client-side numeric conversion, arithmetic, or inferred model cost.

#### Scenario: Backend returns a proposed basket amount
- **WHEN** a basket action response includes an amount and currency
- **THEN** the interface displays those backend values verbatim in the action context

#### Scenario: Backend does not return a structured shopping amount
- **WHEN** a response contains no structured amount and currency
- **THEN** the interface omits the shopping-cost display and does not estimate one
