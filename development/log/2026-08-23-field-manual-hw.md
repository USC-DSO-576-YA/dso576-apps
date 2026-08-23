# 2026-08-23 — `/hw` course field-manual prototype

The student app's interface is consistent and accessible, but `/hw` inherited
the same rounded-card hierarchy used across the product. That made a weekly
academic working page read like a generic SaaS landing surface: centered gate,
stacked floating cards, decorative serif hierarchy, and a false two-step list
where the deadline was presented as though it were part of the clone procedure.

This checkpoint makes `/hw` the first prototype for a quieter **USC course
field manual** direction, scoped under a new `.hw-page` hook so `/calendar` and
the rest of the application's content surfaces do not change before they are
reviewed. The shared masthead moves at the same time from a saturated product
bar to a white, rule-led institutional header with squared session controls:

- the page uses a wider document measure, compact sans hierarchy, hard rules,
  low-depth surfaces, and small editorial labels;
- the signed-in view separates the repository assignment from a true deadline
  `<aside>`; on narrow screens the due context is encountered first;
- the three clone commands are the actual ordered procedure and every Copy
  control has a distinct accessible name;
- the signed-out view puts the sign-in task and first-time Setup path into one
  deliberate on-ramp instead of two unrelated centered cards; and
- homework Markdown no longer borrows quiz `.qcontent`, fixing an existing
  cascade leak that blocked text selection and could render light inline code
  on a light background; and
- the shared masthead preserves every route and session state while giving the
  full app a quieter USC identity and a clearer active-route marker.

Authentication, homework data, clone URLs, due-time calculation, and copy
behavior are unchanged. Existing palette, contrast pairs, two-tone focus ring,
44px controls, 16px input floor, and reduced-motion behavior remain intact.

## Validation

- `npm test`: 1,071 passed; 2 existing integration tests skipped.
- `npm run build`: production build, lint, and type checks passed.
- Browser QA: `/hw` at desktop, 375 px, and 320 px; no horizontal overflow.
- Shared-shell smoke QA: `/class` and `/setup` kept the correct active route,
  stayed within the viewport, and emitted no browser console errors.
