/*
 * external/design-review/serve.ts —
 * GET /api/external/projects/:projectId/designs/:rest{.+}.
 *
 * Serves the design phase's emitted review viewer + its relative assets
 * (`screens/*.html`, `flows/*.html`, css/js/images/fonts) so the WebUI can host
 * the viewer full-fidelity in a sandboxed iframe (AC1). This is DELIBERATELY
 * different from the generic `/file` read route (plan review R1):
 *
 *   - `.html` is served as **text/html** (not text/plain) so the viewer + the
 *     mockups actually RENDER — the whole point of this feature.
 *   - No `default-src 'none'` CSP that would blank the viewer's inline
 *     <script>/<style> or its nested screen iframes. Isolation comes from the
 *     `sandbox` CSP every response carries, error answers included (below),
 *     and the client-side iframe `sandbox` attribute, plus
 *     `frame-ancestors 'self'` on the viewer. `nosniff` is set: every served
 *     extension has an explicit MIME type, so it blanks nothing.
 *
 * The splat is rooted at `.shipwright/designs/` (NOT the project root, R5) so a
 * request can never reach elsewhere in the project; segments are URL-decoded
 * (screen names may contain spaces / non-ASCII). Only `index.html` gets the
 * feedback bridge injected (R4) — it overrides `window.showSaveFilePicker` so
 * the viewer's own `exportFeedback()` posts its markdown to the host instead of
 * downloading. Screen/flow files are served verbatim.
 *
 * Security posture (assistant-sessions WU 14D, closing the WU 4A3 doubt
 * review's self-approval path): a design artifact is agent-authored script,
 * and on the WebUI's own origin it could POST the operator routes (approve an
 * item, confirm an output, set trust) with a genuine `Sec-Fetch-Site:
 * same-origin` and the own Origin. So EVERY response here carries
 * `Content-Security-Policy: sandbox allow-scripts allow-modals; ...` (core/app-csp.ts; no
 * `allow-same-origin`): the browser gives the document an opaque origin
 * ("null") however it is opened (in the overlay, nested in the viewer, or
 * navigated to directly), its requests carry `Origin: null` and the operator
 * guard refuses them. The overlay's iframe drops `allow-same-origin` too.
 * Costs, accepted: the viewer's `localStorage` / `sessionStorage` are in-memory
 * stand-ins the bridge installs (its feedback draft and round counter last
 * only while the overlay is open; the server numbers the saved rounds), and
 * the bridge posts to its parent with target `*` (an opaque document cannot
 * name its parent's origin; the parent checks `event.source`). Only
 * `index.html` keeps `frame-ancestors 'self'`: the screens are framed by the
 * opaque viewer, whose origin no source expression can match.
 */

import { Hono } from "hono";
import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import path from "node:path";

import { pathGuard, realPathGuard } from "../../core/path-guard.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import { DESIGN_PAGE_CSP, DNS_PREFETCH_HEADER, DNS_PREFETCH_OFF } from "../../core/app-csp.js";

export interface DesignServeDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
}

/** MIME map that RENDERS (text/html for .html) — the opposite of the /file
 *  route's text/plain-everything policy. Unknown extensions → 415. */
const SERVE_MIME: Readonly<Record<string, string>> = Object.freeze({
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  eot: "application/vnd.ms-fontobject",
});

/** Every served document runs in an opaque origin (see the header): scripts and alert/confirm only. */
export const DESIGN_SANDBOX_CSP = DESIGN_PAGE_CSP;

/** The bridge injected into `index.html` (and nothing else). Overrides the File
 *  System Access save path so the viewer's existing `exportFeedback()` posts its
 *  markdown to the WebUI host. `write()` captures the blob text and posts it;
 *  it must NEVER reject (a throw would drop the viewer into its download
 *  fallback). The document is sandboxed into an opaque origin, so it posts with
 *  target `*` (it cannot name the parent's origin; `frame-ancestors 'self'`
 *  keeps the parent the WebUI, and the WebUI checks `event.source`), and it
 *  installs an in-memory `localStorage` and `sessionStorage` when the real ones
 *  are refused, so the viewer's unguarded storage calls keep working. */
const FEEDBACK_BRIDGE = `<script>
(function () {
  function post(text) {
    try {
      window.parent.postMessage(
        { type: "shipwright:design-feedback", markdown: String(text) },
        "*"
      );
    } catch (e) { /* never let a post error trip the viewer's download fallback */ }
  }
  function memoryStorage(name) {
    try { window[name].getItem("probe"); return; } catch (e) { /* refused in the opaque origin: stand in */ }
    var mem = {};
    var store = {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; },
      clear: function () { mem = {}; },
      key: function (i) { return Object.keys(mem)[i] || null; }
    };
    Object.defineProperty(store, "length", { get: function () { return Object.keys(mem).length; } });
    try { Object.defineProperty(window, name, { value: store, configurable: true }); } catch (e2) { /* the viewer falls back on its own */ }
  }
  memoryStorage("localStorage");
  memoryStorage("sessionStorage");
  window.showSaveFilePicker = function () {
    return Promise.resolve({
      createWritable: function () {
        return Promise.resolve({
          write: function (blob) {
            return Promise.resolve(
              blob && typeof blob.text === "function" ? blob.text() : blob
            ).then(post, function () { /* swallow */ });
          },
          close: function () { return Promise.resolve(); },
        });
      },
    });
  };
})();
</script>
`;

/** Insert the bridge before the first <script> (so the override is defined
 *  before the viewer script runs), else before </body>, else append. */
export function injectFeedbackBridge(html: string): string {
  const scriptIdx = html.search(/<script[\s>]/i);
  if (scriptIdx !== -1) {
    return html.slice(0, scriptIdx) + FEEDBACK_BRIDGE + html.slice(scriptIdx);
  }
  const bodyClose = html.search(/<\/body>/i);
  if (bodyClose !== -1) {
    return html.slice(0, bodyClose) + FEEDBACK_BRIDGE + html.slice(bodyClose);
  }
  return html + FEEDBACK_BRIDGE;
}

/** URL-decode each path segment; returns null on a malformed escape. */
function decodeSplat(splat: string): string | null {
  try {
    return splat
      .split("/")
      .map((seg) => decodeURIComponent(seg))
      .join("/");
  } catch {
    return null;
  }
}

export function registerDesignServe(app: Hono, deps: DesignServeDeps): void {
  const { getProjectById } = deps;

  app.get("/api/external/projects/:projectId/designs/:rest{.+}", async (c) => {
    // Set first so EVERY answer carries them, the error answers below included (hono keeps
    // headers set with c.header on c.json). index.html widens the CSP with frame-ancestors further down.
    c.header("Content-Security-Policy", DESIGN_SANDBOX_CSP);
    c.header("X-Content-Type-Options", "nosniff");
    c.header(DNS_PREFETCH_HEADER, DNS_PREFETCH_OFF);
    const projectId = c.req.param("projectId");
    const project = getProjectById?.(projectId);
    if (!project) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    if (!project.path) {
      return c.json({ error: "project_path_unavailable", projectId }, 400);
    }

    const rawSplat = c.req.param("rest");
    const splat = decodeSplat(rawSplat ?? "");
    if (splat === null || splat.length === 0) {
      return c.json({ error: "path_required" }, 400);
    }

    // Root the guard at `.shipwright/designs` — a request can never escape the
    // designs subtree into the rest of the project (plan review R5).
    const designsRoot = path.join(project.path, ".shipwright", "designs");
    const guard = pathGuard(designsRoot, splat);
    if (!guard.ok) {
      const err = guard.reason === "traversal" ? "path_traversal" : guard.reason;
      return c.json({ error: err, detail: guard.reason }, 400);
    }

    let st;
    try {
      st = await stat(guard.absolute);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") return c.json({ error: "not_found", path: splat }, 404);
      return c.json({ error: "stat_failed", detail: String(err).slice(0, 200) }, 500);
    }
    if (!st.isFile()) return c.json({ error: "not_a_file", path: splat }, 400);

    const realGuard = realPathGuard(designsRoot, guard.absolute);
    if (!realGuard.ok) {
      return c.json({ error: "path_traversal", detail: realGuard.reason }, 400);
    }

    const ext = extname(guard.absolute).toLowerCase().slice(1);
    const mime = SERVE_MIME[ext];
    if (!mime) {
      return c.json({ error: "unsupported_asset", extension: ext || null }, 415);
    }

    let buf: Buffer;
    try {
      buf = readFileSync(realGuard.absolute);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") return c.json({ error: "not_found", path: splat }, 404);
      return c.json({ error: "read_failed", detail: String(err).slice(0, 200) }, 500);
    }

    c.header("Content-Type", mime);
    // An opaque origin for every document (never the WebUI's own: see the header); do NOT set
    // default-src 'none' — the viewer must execute its own inline script and frame its screens. nosniff
    // (set above) is safe: every served extension has an explicit MIME type. Only the viewer itself
    // (framed by the WebUI) keeps frame-ancestors 'self'; its screens are framed by the opaque viewer.
    // The viewer is the designs folder's ROOT index.html only; a nested index.html is a screen.
    const isIndex = path.relative(designsRoot, guard.absolute).toLowerCase() === "index.html";
    c.header("Content-Security-Policy", isIndex ? `${DESIGN_SANDBOX_CSP}; frame-ancestors 'self'` : DESIGN_SANDBOX_CSP);
    c.header("Cache-Control", "no-store");

    if (isIndex) {
      return c.body(injectFeedbackBridge(buf.toString("utf-8")));
    }
    return c.body(new Uint8Array(buf));
  });
}
