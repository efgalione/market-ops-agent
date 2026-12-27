# Tasks

## 1. Pasta UI Foundation

- [ ] 1.1 Configure the web app to add selected Pasta UI registry components and only their required dependencies and CSS variables; verify `npm run build` succeeds in `services/web/`.

## 2. Consumer and Admin Shell

- [ ] 2.1 Add Consumer as the initial mode and an explicit presentation-only Admin switch that preserves access to all four existing technical views; add component tests for the default, all Admin views, and shared light/dark theme behavior, then verify `npm run test:coverage` passes in `services/web/`.

## 3. Consumer Agent Experience

- [ ] 3.1 Build the consumer chat with Pasta UI message, prompt, and agent-status components using the existing agent client; add tests for pending, completed, and recoverable error states without asserting simulated streaming progress.
- [ ] 3.2 Render consumer-safe activity from allowlisted returned audit events and omit unsupported or absent activity; add tests proving raw tool payloads and retrieved text are not exposed.
- [ ] 3.3 Preserve the existing HITL request/resolve flow in the consumer approval surface; add tests that the action stays pending until explicit approval or rejection.
- [ ] 3.4 Display only structured backend shopping amounts and currency without client-side number conversion or arithmetic; add tests for exact string preservation and omission when values are absent.
- [ ] 3.5 Update `docs/web-ui-guide.md` with the Consumer/Admin modes, Pasta UI integration, and truthful status/context/cost limits; verify the documented API behavior matches the existing contracts.

## 4. Integration Verification

- [ ] 4.1 Run `npm run test:coverage`, `npm run lint`, `npm run typecheck`, and `npm run build` from `services/web/`; resolve failures without changing backend contracts or technical-view behavior.
