# 2026-07-08 — New course title + always-visible setup help

Two changes for the student-facing web app, per Peng.

## Course title

The course was renamed. Old: "Algorithmic Thinking with Python". New:
**"Python and Agentic Coding for Business Analytics"** (source of truth:
`course_contents/syllabus/syllabus.md` frontmatter `course_title`).

Updated all three website references:
- `web/src/content/site.ts` — `COURSE_TITLE` constant (the single source).
- `web/src/components/setup/SetupFooter.tsx` — now renders `{COURSE} · {COURSE_TITLE}`
  from `site.ts` instead of a hardcoded string, so it can't drift again.
- `web/src/lib/quiz/generate-more-prompt.ts` — the study-tutor prompt preamble.

## Always-visible setup help

Students get stuck WHILE inside a step, not before they begin — so the escape
hatch to Setup & IT help can't live only in the page footer. Added a new
`web/src/components/setup/StuckHelp.tsx`: a fixed pill ("Stuck on a step?
Setup & IT help") that stays on screen no matter how far into a chapter a
student has scrolled, linking to `/help`. Rendered once in `Pathway.tsx`
outside the walk/expert conditional so it shows in both modes. Styled in
`web/src/styles/setup.css` (`.stuck-help*`), cardinal fill, mobile-safe.

Verified: `npm test` (698 passed) + `npm run build` green; server-rendered
HTML on `/setup/mac` contains the pill and the new title; deployed to prod and
eyeballed live.
