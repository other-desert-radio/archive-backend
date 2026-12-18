# Read-only uploaded-show confirmation

Mode: one-shot, requested by user.

- [x] Inspect upload preparation, save, callers, and existing browser coverage.
- [ ] Automatically save prepared uploads using the existing idempotent save
      endpoint.
- [ ] Replace review editor with read-only fetched data and original DJ/Special
      assignments; keep MIXCLOUD DATA and Close only.
- [ ] Update callers so save refreshes resource lists without replacing the
      confirmation.
- [ ] Update focused tests and authoritative docs; check desktop and phone
      layouts.
- [ ] Provide isolated preview using the specified public Mixcloud metadata,
      with no database writes.
- [ ] User review.

Keep archive title/date/description/relationships from the recorded upload when
saving; Mixcloud transport metadata comes from its validated snapshot. The
confirmation displays provider data and original assignments, and never offers
editing. Save failures must remain visible and recover through Unprocessed
Shows; never retry media uploads.
