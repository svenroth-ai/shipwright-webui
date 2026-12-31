/*
 * Content-Security-Policy of the pages the WebUI serves. Text from a repository (chat, Inbox,
 * documents, HTML preview, mockups) must not make the operator's browser load anything from a
 * foreign host without a click, so passive resources come from the own server (plus data:/blob:).
 * The one exception is Google Fonts, which mockups and HTML pages link (the owner's decision).
 *
 * No imports: client/vite.config.ts reads this file too, so the dev server sends the same policy.
 */

const GOOGLE_FONT_CSS = "https://fonts.googleapis.com";
const GOOGLE_FONT_FILES = "https://fonts.gstatic.com";

const PASSIVE_SOURCES = [
  "default-src 'self'",
  `style-src 'self' 'unsafe-inline' ${GOOGLE_FONT_CSS}`,
  "img-src 'self' data: blob:",
  `font-src 'self' data: ${GOOGLE_FONT_FILES}`,
  "media-src 'self' data: blob:",
  "frame-src 'self'",
  "object-src 'none'",
];

/**
 * The app page, built (core/static-delivery.ts) and dev (vite). The HTML preview is a srcdoc frame
 * and inherits this policy, so inline scripts stay allowed here (interactive pages, vite's preamble).
 */
export const APP_CSP = [
  ...PASSIVE_SOURCES,
  "script-src 'self' 'unsafe-inline'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

/**
 * Sent with every page: Chromium resolves the host of a rendered link before any click, so a secret written
 * into a host name would leave the machine. No policy directive governs that; this header does.
 */
export const DNS_PREFETCH_HEADER = "X-DNS-Prefetch-Control";
export const DNS_PREFETCH_OFF = "off";

/**
 * Design mockup responses: agent-authored pages in an opaque origin. Their scripts run, but may
 * neither load from nor connect to a foreign host.
 */
export const DESIGN_PAGE_CSP = [
  "sandbox allow-scripts allow-modals",
  ...PASSIVE_SOURCES,
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "connect-src 'none'",
].join("; ");
