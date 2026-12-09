import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Skeleton } from "./Skeleton";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.resolve(HERE, "../../styles/skeleton.css"), "utf8").replace(/\r\n/g, "\n");

describe("Skeleton", () => {
  // @covers FR-01.64
  it("is a busy status region with a name and one block per row", () => {
    render(<Skeleton rows={3} label="Loading inbox" testId="s" />);
    const region = screen.getByRole("status", { name: "Loading inbox" });
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(region.querySelectorAll(".skel.skel--card")).toHaveLength(3);
  });

  // @covers FR-01.64
  it("defaults to four cards", () => {
    render(<Skeleton />);
    expect(document.querySelectorAll(".skel--card")).toHaveLength(4);
  });
});

describe("skeleton.css under reduced motion", () => {
  // @covers FR-01.64
  it("runs the sweep ONLY inside prefers-reduced-motion: no-preference", () => {
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/, "");
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)/);
    expect(outside).not.toMatch(/animation\s*:/);
  });

  // @covers FR-01.64
  it("keeps the gradient OUTSIDE the motion query, so the still blocks stay visible on the ground", () => {
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/, "");
    expect(outside).toMatch(/\.skel \{[^}]*linear-gradient\(90deg, var\(--skel-base\)[^}]*background-size: 200% 100%/);
    const inside = css.slice(css.indexOf("@media (prefers-reduced-motion: no-preference)"));
    expect(inside).not.toMatch(/gradient/);
    expect(inside).toMatch(/animation: motion-shimmer/);
  });

  // @covers FR-01.64
  it("never hides a block by default (no opacity 0 / visibility hidden)", () => {
    expect(css).not.toMatch(/opacity\s*:\s*0\b/);
    expect(css).not.toMatch(/visibility\s*:\s*hidden/);
  });

  // @covers FR-01.64
  it("takes its duration from the motion token, not a literal", () => {
    expect(css).toMatch(/animation:[^;]*var\(--motion-pulse\)/);
    expect(css).not.toMatch(/animation:[^;]*\d+m?s/);
  });
});
