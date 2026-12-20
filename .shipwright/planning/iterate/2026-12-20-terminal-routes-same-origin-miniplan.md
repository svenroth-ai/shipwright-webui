# Mini-plan: writes from a foreign web page are refused

1. Failing tests first: `server/src/lib/cross-site-write-gate.test.ts` (the decision matrix of the spec per policy mode, on a small Hono app with the real CORS middleware and the real `resolveTrustedOrigins` policy objects) and one test that a body-less terminal `close` from an untrusted origin never reaches the handler.
2. `server/src/lib/cross-site-write-gate.ts`: `createCrossSiteWriteGate(policy)` returning a Hono middleware; a pure `decide(method, headers, policy)` returning pass or a reason.
3. Mount in `server/src/index.ts` directly after the CORS block, one line.
4. Browser flow `client/e2e/flows/cross-site-write-refused.spec.ts` on the isolated stack: a page served from a foreign origin sends the three simple-request shapes; the terminal session survives; the WebUI's own Stop still ends it.
5. Run the terminal and chat browser flows and the smoke subset to prove AC-2.

Alternative considered: wrap only `createTerminalRoutes`. Rejected in the spec (the cause is general).
