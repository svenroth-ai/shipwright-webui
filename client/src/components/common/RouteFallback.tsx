/*
 * RouteFallback — the still placeholder shown in the content area while a
 * screen's code loads on a hard reload or deep link (FR-01.38). A static block:
 * no animation, no spinner, no overflow, no colour. It only reserves the area
 * so the navigation around it stays put (DO-NOT #27: scroll belongs to the route).
 */
export function RouteFallback() {
  return <div className="flex-1 min-h-0" data-testid="route-fallback" aria-busy="true" />;
}
