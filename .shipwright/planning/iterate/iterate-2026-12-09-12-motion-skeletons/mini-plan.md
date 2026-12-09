# Mini-plan: motion and loading placeholders (FR-01.64)

## Approach
Client only. No server route, no API field.

1. `components/common/Skeleton.tsx` + `styles/skeleton.css`: prototype-style card blocks (112 px, grey sweep). The sweep (`motion-shimmer` keyframe in `motion.css`, duration token `--motion-pulse`) runs only under `prefers-reduced-motion: no-preference`; reduced motion shows the same still blocks.
2. Wire it into the four network lists: Task Board (`BoardSkeleton`, phone pane or page container), Inbox, Triage, Projects (the gallery grid itself). Inbox and Triage keep the list back until every source above or among the rows has answered, so rows do not jump (layout shift below 0.1).
3. One page transition: on the phone, going into or back out of a task slides the page area (`lib/routeMotion.ts`, `hooks/useRouteEnterMotion.ts`, Web Animations with the motion tokens, no fill). Never under reduced motion, never between tabs, never on first load.

## Tests
Unit: Skeleton, routeMotion, useRouteEnterMotion, CSS guard (sweep only inside no-preference, no hidden-by-default). Playwright spec 120 on the isolated stack: skeleton then ready with layout shift under 0.1 at 390, 820, 1180 touch and 1440 mouse under reduced motion; nothing running after navigation; push animation with motion allowed; an error is not a skeleton.

## Alternative considered
View Transitions through the router (`viewTransition` on every link and navigate call): many call sites, and each would need the reduced-motion gate; one hook at the shell does the same for the only transition that means something.

## Risks
Inbox now waits for six sources before showing rows: a hung optional source (assistant items, fold reminders, reminder mail) keeps the skeleton up; all three fail fast today (no retry).
