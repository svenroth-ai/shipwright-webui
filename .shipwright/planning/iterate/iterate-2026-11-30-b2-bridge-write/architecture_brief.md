# Architecture Brief: b2-bridge-write

## The problem

The Command Center can still write Leadwright's old files (organization chart, daemon
configuration, charters) through its lead setup wizard and a secret-protected file
route, but since Leadwright moved its assistants into its own state file nothing reads
those files: a finished wizard creates a lead that never appears. Later units must
change Leadwright's assistants from the browser (create, approve, edit), and Leadwright
only accepts such changes through its own command-line tool, partly with an operator
secret the browser must never hold.

## What already exists here

- A pre-flight call that runs Leadwright's setup check as a child process from a
  configured Leadwright checkout (no shell, fail closed when unset).
- A trusted-origin policy (loopback by default, Tailscale profile, explicit list) used
  by the server's origin checks.
- The secret-protected `/api/external/org/*` routes and the browser's `/api/org/*`
  routes, sharing pure cores.
- A cached, schema-validated reader of Leadwright's state file (previous unit).

## What would newly, permanently exist

A server-side client for Leadwright's command-line tool, pinned to a vendored copy of
its published command contract (version, exit codes, reply shapes), that maps its
answers to HTTP and passes the operator secret on its input only; a reader of the
operator secret following Leadwright's secrets contract; and a request guard for
routes acting with that secret (same-origin marker plus trusted origin, every call
written to an audit file in the WebUI data folder). Kept correct by a contract test
against Leadwright's published contract and by the units that mount the guard.

## Options on the table

- **A:** Freeze every legacy write (409, nothing written) and add the CLI client,
  secret reader and guard now, before any unit needs them.
- **B:** Freeze the legacy writes only; each later unit builds its own CLI call and
  checks.
- **C:** Keep the legacy wizard writing and hide it in the UI only.
- **D:** Write Leadwright's state file directly from the WebUI under a lock.
- **E:** Do nothing until the new wizard lands.

## Constraints that are not negotiable

- Leadwright's files are written only by Leadwright, through its CLI.
- The operator secret never reaches the browser, a command line or a child's
  environment.
- The origin policy is the existing one, not a second list.
- Leadwright's published contract version is the interface; a change must fail a test.
