# development/ — plans + dated logs

History and planning for the DSO-576 app. **Reference documentation lives in
`../docs/` (start at `docs/OVERVIEW.md`)** — this folder is the record of what
was decided and done, not how the system works today.

```
development/
  log/       dated work logs — one file per piece of work:
             YYYY-MM-DD-<topic>.md (append a new file; don't rewrite old ones)
  memory/    DURABLE agent memory — the ONE part of this folder that is
             current reference, not history. READ memory/README.md before
             major work (cutover procedures, working conventions, the
             no-identities rule)
  shared/    program-level decision records, kept as HISTORY — each carries a
             banner saying what was built and what has since been superseded:
             FERPA_DEIDENT_PLAN.md (the pseudonymity cutover — most cited),
             CONSOLIDATION_PLAN.md, PREVIEW_MODE_PLAN.md, the older
             MIGRATION_PLAN.md, and Peng's feedback on them
  course_website/      \
  in_class_work_app/    } retired per-app logs from the three-app era
  practice_quiz_demo/  /  (closed 2026-07-06; final pointer entry on top)
```

## Logging your work (every change — see the root `CLAUDE.md` contract)

Create `development/log/YYYY-MM-DD-<topic>.md` with:

- what changed and why (a few lines is fine; big phases get big logs)
- key file paths
- test/build state (`npm test` + `npm run build` results)
- anything a future session must know (deviations, pending steps, caveats)

Plans for future multi-step work also go here (a dated plan file, or
`shared/` if it's a major program like the consolidation).
