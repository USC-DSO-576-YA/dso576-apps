# Calendar syllabus links (2026-08-24)

The signed-in `/calendar` page now offers a **Course syllabus** link when a
section-specific PDF has been published. The API selects the URL from the
student's section id; students do not choose among section numbers.

Published Fall 2026 YA syllabi:

- `ya_a` → Section 16315
- `ya_b` → Section 16316
- `ya_c` → Section 16317

The three instructor-supplied DOCX files were converted to PDFs and visually
checked before being placed in `web/public/syllabi/`. Sections without a
published PDF receive `syllabus_url: null`, and the link is omitted.

The Section 16317 source says 1:00–2:20 pm, while the current app section data
says 2:00 pm. This change intentionally does not alter scheduling data; that
discrepancy requires a separate calendar/schedule decision.
