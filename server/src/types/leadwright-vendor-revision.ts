/*
 * leadwright-vendor-revision.ts — which Leadwright the vendored copies in
 * server/src/vendor/leadwright/ were taken from, and the oldest Leadwright
 * this WebUI works with (wake-session WU 4, FR-01.78; carry-over from the
 * brief: "record the minimum compatible vendored Leadwright revision with a
 * compatibility check").
 *
 * Why a minimum exists: Leadwright 4a927cc (wake-session unit 2B, PR 184)
 * changed the `allowedTools` grammar of `task-launch-spec` from tool names to
 * permission rules and moved the CLI contract to version 2. The start route
 * (assistant-start/launch-spec-check.ts) refuses a launch spec of the old
 * grammar, and `runLeadwrightCli` refuses every reply of another contract
 * version, so an older Leadwright cannot start a task at all: that refusal
 * IS the runtime compatibility check. This module only names the revision, so
 * a person (and the test next to it) can say which Leadwright to update to.
 * The base compatibility revision is on Leadwright main. The local budget extension is recorded separately.
 */

/**
 * The Leadwright commit the vendored schemas and contract were copied from, byte for byte (no local edits: the
 * optional mcpConfigPath reply field of task-launch-spec is part of Leadwright's own contract at this commit).
 */
export const VENDORED_LEADWRIGHT_REVISION = "78f8b1ff3bc9ef67a91db70e20b0cee0e0ae5759";

/** Source of the vendored state and CLI contracts carrying the optional managed budget fields. */
export const VENDORED_LEADWRIGHT_BUDGET_REVISION = "ba73a5d944d840af44324a7015918f6466fb8299";

/** Source of the vendored CLI and state contracts carrying local onboarding and observation scopes. */
export const VENDORED_LEADWRIGHT_ONBOARDING_REVISION = "482c6ed72d5694254cb5e88d3aee02299600e3b0";

/** Source of both generated CLI and state contracts for historical observation. */
export const VENDORED_LEADWRIGHT_HISTORY_REVISION = "d37694fdac345af1437e4ec53e033012cd1ad05a";

/** Source of the preflight input, opt-in observation modes and assistant communication contracts. */
export const VENDORED_LEADWRIGHT_MESSAGING_REVISION = "19f2880a5c9230f397084e7c1a10bbe20d8e43a5";

/**
 * The oldest Leadwright commit this WebUI works with. 4a927cc is the first of CLI contract version 2 (it can start
 * a task); e5ea56f (wake-session 3B) is the first that accepts `item approve --if-match <rev>` and writes the item
 * fields `answerLength`, `answerSha256`, `notice`, `decidedBy: operator-turn:*`, `consentText` that the Inbox and the
 * answer route (WU 5, FR-01.79) read. The contract version stays 2, so the runtime check cannot tell the two apart;
 * the operator updates Leadwright to this revision or newer. f67d6d6 (PR 199) is the first with `skill write` and a hash
 * in `skill show`, which saving a SKILL.md needs (FR-01.81); with an older one the editor says so on open.
 */
export const MIN_COMPATIBLE_LEADWRIGHT_REVISION = "f67d6d6";

/** The CLI contract version of that Leadwright; a CLI of any other version is refused (leadwright-cli-client.ts). */
export const MIN_COMPATIBLE_LEADWRIGHT_CONTRACT_VERSION = 2;

export type LeadwrightCompatibility = { compatible: true } | { compatible: false; reason: string };

/** Whether a Leadwright CLI that reports `contractVersion` can be used, with the sentence to show when it cannot. */
export function leadwrightCompatibility(contractVersion: unknown): LeadwrightCompatibility {
  if (contractVersion === MIN_COMPATIBLE_LEADWRIGHT_CONTRACT_VERSION) return { compatible: true };
  const found = typeof contractVersion === "number" ? `version ${contractVersion}` : "no contract version";
  return {
    compatible: false,
    reason: `This Command Center works with Leadwright command contract version ${MIN_COMPATIBLE_LEADWRIGHT_CONTRACT_VERSION} (Leadwright ${MIN_COMPATIBLE_LEADWRIGHT_REVISION} or newer); the installed Leadwright reports ${found}.`,
  };
}
