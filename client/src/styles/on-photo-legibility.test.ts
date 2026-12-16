/*
 * ON-PHOTO LEGIBILITY FENCE (iterate-2026-07-17-onphoto-legibility-fix).
 *
 * The board CAMPAIGNS rail label, the inbox project group header + subtitle,
 * and the triage group headers ride BARE on the deck-golden photo (below the
 * 300px scrim band). They must therefore use the Weather-Deck ink tokens that
 * FLIP WHITE under `.on-photo` (`--ink` / `--muted`), NOT the legacy `--color-*`
 * aliases — which are computed at `:root` and do NOT flip (see the note in
 * `styles/type-scale.css`), so they stayed dark → invisible on the rigging /
 * low-contrast on the sky (Sven live-UI feedback).
 *
 * AC1 — this asserts each of those labels now uses the flipping token, not the
 *        bare alias (a class/token fence; jsdom can't measure real contrast, so
 *        the real proof is the regenerated visual baseline the orchestrator
 *        eyeballs).
 * AC4 — no `text-shadow` is (re)introduced on ANY of the touched surfaces
 *        (Sven rejected per-glyph shadows, #265 — the fix is the flipping token
 *        + solid/glass grounds, never a shadow).
 *
 * Prove it bites: revert any of those labels to `--color-text` / `--color-muted`,
 * or add a `text-shadow`, and this test goes RED.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Strip block comments (incl. JSX `{/* … *​/}`) + whole-line `//` so our own
 *  explanatory comments (which name the legacy tokens) never false-match. */
function strip(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function read(rel: string): string {
  return strip(readFileSync(path.join(SRC, rel), "utf8"));
}

const TOUCHED = [
  "components/external/CampaignsLane.tsx",
  "components/external/BoardStatusFilter.tsx",
  "components/external/TaskBoardColumns.tsx",
  "pages/inbox/InboxProjectSection.tsx",
  "pages/inbox/InboxRow.tsx",
  "pages/InboxPage.tsx",
  "pages/TriagePage.tsx",
  "components/triage/TriageGroupList.tsx",
  "components/triage/TriageListBody.tsx",
  "components/triage/TriageLane.tsx",
  "components/triage/TriageItemRow.tsx",
  "components/triage/TriageProjectStatus.tsx",
];

// @covers FR-01.30
describe("on-photo legibility — AC1 flipping-token fence", () => {
  it("board CAMPAIGNS label uses the flipping --muted token, not the legacy alias", () => {
    // The label is the lane head's; its colour lives in the board stylesheet.
    expect(read("styles/board.css")).toMatch(/\.board-lane-head \{[^}]*color: var\(--muted\);/);
    const src = read("components/external/CampaignsLane.tsx");
    expect(src).toContain("text-[var(--muted)]");
    expect(src).not.toMatch(/text-\[var\(--color-muted/);
    expect(src).not.toMatch(/hover:text-\[var\(--color-text/);
  });

  it("inbox project groups + cards are dark glass: explicit white tints, never a token that flips or the legacy aliases (iterate-2026-11-13-inbox-triage-look)", () => {
    // The group header is a SOLID pill and every card carries its own solid
    // glass ground (inbox-cards.css), so none of it rides bare on the photo any
    // more. White tints are stable under `.on-photo`; `--ink` / `--muted` would
    // flip, the legacy `--color-*` aliases are re-pointed INSIDE a card by the
    // `.inbox-card` scope only.
    // (iterate-2026-11-22-w2: the cards became compact Triage rows inside one
    // card per project; the filter chips are solid pills like the Triage summary.)
    // (iterate-2026-12-08-5-inbox: the row's white tints moved from the component's utility classes to row-card.css.)
    expect(read("pages/inbox/InboxProjectSection.tsx")).toMatch(/text-white\//);
    for (const rel of ["pages/inbox/InboxProjectSection.tsx", "pages/inbox/InboxRow.tsx", "components/common/RowCard.tsx"]) {
      const src = read(rel);
      expect(src, rel).not.toMatch(/text-\[var\(--(color-text|color-muted|ink|muted|body)\)\]/);
      expect(src, rel).not.toMatch(/color: "var\(--(ink|muted|color-text|color-muted)\)"/);
    }
    const row = strip(readFileSync(path.join(SRC, "styles/row-card.css"), "utf8"));
    expect(row).toMatch(/\.rowc\s*\{[^}]*color:\s*rgba\(255, 255, 255/);
    expect(row).not.toMatch(/var\(--(ink|muted|color-text|color-muted|body)\b/);
    expect(row).not.toMatch(/text-shadow/);
    const css = strip(readFileSync(path.join(SRC, "styles/inbox-cards.css"), "utf8"));
    expect(css).toMatch(/\.inbox-card\s*\{[^}]*--triage-lane-solid/);
    expect(css).toMatch(/\.inbox-group\s*\{[^}]*--triage-lane-solid/);
    // The filter pill is a light pill with fixed colours at every width (it must not follow a flipping token).
    expect(css).toMatch(/\.inbox-filter-chip\s*\{[^}]*background:\s*#fff;[^}]*color:\s*#1c1917/);
    expect(css).not.toMatch(/text-shadow/);
    // The Triage pills share that look: light with fixed colours, the chosen one dark.
    const triage = strip(readFileSync(path.join(SRC, "styles/triage-page.css"), "utf8"));
    expect(triage).toMatch(/\.triage-tile\s*\{[^}]*background:\s*#fff;[^}]*color:\s*#1c1917/);
    expect(triage).toMatch(/\.triage-tile\[aria-pressed="true"\]\s*\{[^}]*background:\s*#1c1917/);
  });

  it("triage lanes are dark glass: header + rows use explicit white tints, never a token that flips or the legacy aliases", () => {
    // iterate-2026-11-12-triage-lanes-rows: the headers moved INTO a dark glass
    // lane (same recipe as the board columns), so they no longer ride bare on
    // the photo. White tints are stable under `.on-photo`; any theme token here
    // would either flip or stay dark on the dark glass.
    // FR-01.38: the rows are the shared RowCard, whose colours are in CSS.
    expect(read("components/triage/TriageLane.tsx")).toMatch(/text-white\//);
    for (const rel of ["components/triage/TriageLane.tsx", "components/triage/TriageItemRow.tsx"]) {
      expect(read(rel), rel).not.toMatch(/text-\[var\(--(color-text|color-muted|ink|muted|body)\)\]/);
    }
    for (const rel of ["styles/row-card.css", "styles/triage-rows.css"]) {
      expect(read(rel), rel).not.toMatch(/color:\s*var\(--(color-text|color-muted|ink|muted|body)\)/);
    }
  });

  it("the Parked lane's hidden-parked hint (bare on-photo) uses the flipping tokens", () => {
    const src = read("components/triage/TriageListBody.tsx");
    const hint = src.match(/<p className="([^"]*)" data-testid="triage-parked-hidden-hint"/);
    expect(hint).not.toBeNull();
    expect(hint?.[1]).toMatch(/--muted/);
    expect(hint?.[1]).not.toMatch(/--color-muted/);
  });
});

// @covers FR-01.30
describe("on-photo legibility — grade-result band pill resets to solid-surface tokens (iterate-2026-08-26-grade-pill-contrast)", () => {
  // The GRADE door's head (ring + headline + band pill) rides BARE on the
  // scene photo, like the surfaces above — it is not wrapped in a `.iw-card`.
  // The pill draws `background: var(--inset)` / `color: var(--body)` inline.
  // `--inset` is never in rule 1's bare-chrome flip list, so it stays the
  // light default even under `.on-photo`; `--body` DOES flip to
  // `rgba(255,255,255,.9)` there. Without a class rule 2's solid-surface
  // reset targets, that pairing is white text on a light pill — invisible.
  // `.pill` is that hook (on-photo.css rule 2's selector list, and the class
  // `type-scale.css` names for exactly this: "grade pills").
  it("GradeResult's band pill carries a class the .on-photo solid-surface reset targets", () => {
    const src = read("components/wizard/IntentWizard/GradeResult.tsx");
    const band = src.match(/<span\s+className="([^"]*)"\s+data-testid="wizard-grade-band"/);
    expect(band, "wizard-grade-band span must carry a className before its data-testid").not.toBeNull();

    const onPhotoCss = readFileSync(path.join(SRC, "styles/on-photo.css"), "utf8");
    const resetRule = onPhotoCss.match(/\.on-photo\s+:is\(([^)]*)\)\s*\{[^}]*--body:/);
    expect(resetRule, "on-photo.css rule-2 solid-surface reset (targets --body) not found").not.toBeNull();
    const resetSelectors = (resetRule?.[1] ?? "").split(",").map((s) => s.trim().replace(/^\./, ""));

    const bandClasses = (band?.[1] ?? "").split(/\s+/).filter(Boolean);
    expect(
      bandClasses.some((c) => resetSelectors.includes(c)),
      `wizard-grade-band classes [${bandClasses.join(", ")}] must include one of the .on-photo reset selectors, else --body flips white while --inset stays light`,
    ).toBe(true);
  });
});

// @covers FR-01.30
describe("on-photo legibility — New-Project plan card phase list resets to solid-surface tokens (iterate-2026-09-19-fix-wizard-plan-card-white-text)", () => {
  // The New-Project wizard's "Here's what I understood." plan card renders a
  // white phase list (Project/Design/Plan/.../Deploy) with a per-phase
  // description in `--ink`. Like GradeResult's band pill above, this rides
  // inside `.on-photo`, which flips `--ink` to #fff (rule 1) and only resets
  // it back to dark-on-white (rule 2) for classes in on-photo.css's reset
  // list. Root cause: the phase-list container was a bare inline-styled
  // <div> — not in that list — so --ink stayed white on its own white
  // (`var(--card)`) background: invisible text (Sven screenshot report,
  // 2026-09-19). Fix: give it `.iw-card`, the exact class its sibling
  // envVarsRequired block already uses for the identical background/border/
  // radius/shadow (NewPathPlanCard.tsx).
  // Order-independent: matches the whole opening <div ...> tag for the
  // testid, then extracts className/style from within it, so attribute
  // reordering (or an attribute inserted between className and
  // data-testid) can't produce a misleading null-match RED (code-review
  // finding, iterate-2026-09-19).
  function findPlanPhasesTag(src: string): string {
    const tag = src.match(/<div\b[^>]*data-testid="wizard-plan-phases"[^>]*>/);
    expect(tag, "wizard-plan-phases opening tag not found").not.toBeNull();
    return tag?.[0] ?? "";
  }

  it("wizard-plan-phases container carries a class the .on-photo solid-surface reset targets", () => {
    const src = read("components/wizard/IntentWizard/NewPathPlanCard.tsx");
    const tag = findPlanPhasesTag(src);
    const classAttr = tag.match(/className="([^"]*)"/);
    expect(classAttr, "wizard-plan-phases container must carry a className").not.toBeNull();

    const onPhotoCss = readFileSync(path.join(SRC, "styles/on-photo.css"), "utf8");
    const resetRule = onPhotoCss.match(/\.on-photo\s+:is\(([^)]*)\)\s*\{[^}]*--ink:/);
    expect(resetRule, "on-photo.css rule-2 solid-surface reset (targets --ink) not found").not.toBeNull();
    const resetSelectors = (resetRule?.[1] ?? "").split(",").map((s) => s.trim().replace(/^\./, ""));

    const containerClasses = (classAttr?.[1] ?? "").split(/\s+/).filter(Boolean);
    expect(
      containerClasses.some((c) => resetSelectors.includes(c)),
      `wizard-plan-phases classes [${containerClasses.join(", ")}] must include one of the .on-photo reset selectors, else --ink flips white while the card background stays white`,
    ).toBe(true);
  });

  // External plan review finding (iterate-2026-09-19, glm, low severity): a
  // class-membership fence alone doesn't stop a FUTURE edit from re-adding an
  // opaque inline background directly on this container while keeping
  // `iw-card` — which would silently reintroduce white-on-white while this
  // test stayed green. Pin the "solid surfaces come from the whitelisted
  // class, not inline background/shadow overrides" rule directly.
  it("wizard-plan-phases container sets no inline background/boxShadow (must come from the .on-photo-reset class, not an inline override)", () => {
    const src = read("components/wizard/IntentWizard/NewPathPlanCard.tsx");
    const tag = findPlanPhasesTag(src);
    // Widened per code-review finding (iterate-2026-09-19): the original
    // /background\s*:/ pattern did not match the `backgroundColor` inline-
    // style key, which is the more idiomatic React spelling and would have
    // reintroduced the exact white-on-white defect this fence guards
    // against while staying green.
    expect(tag).not.toMatch(/background(Color|Image)?\s*:/i);
    expect(tag).not.toMatch(/boxShadow\s*:/);
  });
});

// @covers FR-01.30
describe("on-photo legibility — AC4 no text-shadow on the touched surfaces", () => {
  for (const rel of TOUCHED) {
    it(`${rel} introduces no text-shadow`, () => {
      const src = read(rel);
      expect(src).not.toMatch(/text-shadow/i);
      expect(src).not.toMatch(/textShadow/);
    });
  }
});

// @covers FR-01.38
describe("on-photo legibility — state labels on phone and tablet", () => {
  it("pins the tokens of the state pill and the session state to dark values", () => {
    const css = strip(readFileSync(path.join(SRC, "styles/touch-elements.css"), "utf8"));
    const rule = css.match(/html\[data-input="touch"\] :is\(\.sw-chip, \.sw-session-state\)\s*\{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/--body:\s*#44403C/);
    expect(rule?.[1]).toMatch(/--muted:\s*#79716B/);
  });
});

// @covers FR-01.38
describe("on-photo legibility - the Settings side navigation draws its own solid surface", () => {
  it("gives the list a background, because .card only resets tokens", () => {
    const css = strip(readFileSync(path.join(SRC, "styles/shell.css"), "utf8"));
    const rule = css.match(/\.settings-side-nav ul\s*\{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/background:\s*var\(--color-surface\)/);
  });
});
