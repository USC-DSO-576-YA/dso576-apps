# 2026-07-18 — Fix invisible text on hovered anchor buttons (setup)

## Symptom

On /setup/[os], hovering or clicking link-styled buttons (e.g. the
"Open github.com/signup" `<a class="btn btn-primary">`) made the label
disappear — text and background both rendered cardinal-dark.

## Cause

`base.css` had an unscoped `a:hover { color: var(--cardinal-dark) }`.
Its specificity (0-1-1) beats a single-class selector like `.btn-primary`
(0-1-0), so every classed anchor that doesn't restate `color` in its own
`:hover` rule got its text forced to cardinal-dark. On `.btn-primary:hover`
(background cardinal-dark) that meant text-on-same-color — invisible. Plain
`<button>` elements were unaffected, which is why only the anchor-based
buttons broke.

## Fix

- `base.css`: scope the prose-link darkening to unclassed anchors —
  `a:not([class]):hover`. Component anchors (`.btn`, `.home-card`,
  `.os-card`, top-bar pills…) now fully own their hover styling.
- `components.css`: state hover `color` explicitly on `.btn:hover`
  (`var(--text)`) and `.btn-primary:hover` (`#fff`) so the button look
  doesn't depend on inheritance order.

## Verification

`npm test` (701 passed) + `npm run build` green. Verified in Chrome on the
Vercel preview: hovered `<a class="btn btn-primary">` computes
`color: rgb(255,255,255)` on `background: rgb(122,0,0)`; step-by-step
"Next" button and OS cards unaffected. Promoted to production.
