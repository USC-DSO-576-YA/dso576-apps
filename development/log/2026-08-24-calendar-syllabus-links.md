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

Section 16317 was corrected after publication to 2:00–3:20 pm in both its
editable DOCX and published PDF, matching the app's 2:00 pm section start.
