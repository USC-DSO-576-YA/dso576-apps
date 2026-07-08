# 2026-07-08 — TopBar tab reorder

Reordered the student top-nav tabs in `web/src/components/shared/TopBar.tsx`
(the `TABS` array) at Peng's request.

- Old order: Quiz · Class · HW · Setup · Me
- New order: Setup · HW · Class · Quiz · Me

Pure presentation change — array order only; hrefs/labels unchanged, no route
or auth impact. `npm test` (698 passed) + `npm run build` green; deployed to
production (https://dso576.vercel.app) via `vercel --prod`.
