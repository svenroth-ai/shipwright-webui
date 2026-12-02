# Architecture Brief: start-route contract file and a live-test gate

## The problem
Leadwright is about to generate a client for the WebUI start route, and nothing stops the route from changing under it silently. Separately, a few proofs need a real Claude Code process, and the repo has no sanctioned way to run those without them leaking into CI.

## What already exists here
- Unit tests for every refusal of the route, with fakes and a recording pty.
- Leadwright keeps a manifest of its own env-gated live suites and a drift test over it.
- Workflow files under .github/workflows run vitest for server and client.

## What would newly, permanently exist
A versioned JSON contract file under server/src/contracts/ that the route tests must keep in step with; a manifest file listing gated live tests with the requirement each proves, one env var, and a guard test over the workflow files; one gated live test.

## Options on the table
- **A:** A hand-written JSON contract file checked by a test that runs the real route and scans the sources for refusal codes.
- **B:** Generate the contract from route types or a schema library (zod, OpenAPI) and publish the generated file.
- **C:** Document the contract in prose only.
- **D:** For the live gate: an env-gated vitest file plus a manifest and guard test (as Leadwright does); or a separate non-vitest script; or do nothing and run live checks by hand.

## Constraints that are not negotiable
Leadwright vendors a plain file, so the contract must be a file in this repo. Live tests must never run in CI and never touch the operator real Leadwright files or daemon.
