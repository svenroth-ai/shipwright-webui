import { describe, expect, it } from "vitest";

import { MOTION_DURATION, MOTION_EASING } from "./motion";
import { ROUTE_ENTER_TIMING, routeDepth, routeDirection, routeEnterKeyframes } from "./routeMotion";

describe("routeMotion", () => {
  // @covers FR-01.64
  it("treats a task as the only pushed screen", () => {
    expect(routeDepth("/tasks/abc")).toBe(2);
    for (const p of ["/", "/inbox", "/triage", "/projects", "/more", "/projects/x/log"]) expect(routeDepth(p)).toBe(1);
  });

  // @covers FR-01.64
  it("pushes into a task, pops out of it and stays still between tabs", () => {
    expect(routeDirection("/inbox", "/tasks/a")).toBe("push");
    expect(routeDirection("/tasks/a", "/")).toBe("pop");
    expect(routeDirection("/", "/inbox")).toBeNull();
    expect(routeDirection("/tasks/a", "/tasks/b")).toBeNull();
  });

  // @covers FR-01.64
  it("ends on the plain final state and uses the motion tokens", () => {
    const [from, to] = routeEnterKeyframes("push");
    expect(from.transform).toBe("translateX(20px)");
    expect(routeEnterKeyframes("pop")[0].transform).toBe("translateX(-20px)");
    expect(to).toEqual({ transform: "none", opacity: 1 });
    expect(ROUTE_ENTER_TIMING.duration).toBe(MOTION_DURATION.slow);
    expect(ROUTE_ENTER_TIMING.easing).toBe(MOTION_EASING.entrance);
    expect(ROUTE_ENTER_TIMING.fill).toBeUndefined();
  });
});
