# Read-only uploaded-show confirmation

Mode: one-shot, requested by user.

- [x] Inspect upload preparation, save, callers, and existing browser coverage.
- [x] Automatically save prepared uploads using the existing idempotent save
      endpoint.
- [x] Replace review editor with read-only fetched data and original DJ/Special
      assignments; keep MIXCLOUD DATA and Close only.
- [x] Update callers so save refreshes resource lists without replacing the
      confirmation.
- [x] Update focused tests and authoritative docs; check desktop and phone
      layouts.
- [x] Provide isolated preview using the specified public Mixcloud metadata,
      with no database writes.
- [ ] User review.

Keep archive title/date/description/relationships from the recorded upload when
saving; Mixcloud transport metadata comes from its validated snapshot. The
confirmation displays provider data and original assignments, and never offers
editing. Save failures must remain visible and recover through Unprocessed
Shows; never retry media uploads.

Completed: automatic save and read-only Show Imported confirmation; canonical
colored tags, picker DJ names in blocks, optional description/Special rows, and
MIXCLOUD DATA first with duration/cover in the main rows. The temporary preview
server, code, build output, and metadata fixture were removed at the user’s
request. Application changes remain intact.

Verification: 20 focused mocked browser tests and 14 loader tests passed;
typecheck, admin build, scoped Biome, docs check, and Markdown lint passed.
Desktop and 390px screenshots were inspected; browser tests also cover 320px. No
real upload or database mutation was performed. Next: user review.

Refinement: Show Imported now reuses MixcloudSourceData from the import modal,
including More/Less and uniform desktop label columns. Desktop, 390px, and 320px
mocked toggle/alignment checks passed. Shared source props accept only the
fields the component reads; import callers remain compatible.

Refinement: main title/date use the saved archive response (recorded editorial
values while saving), not the provider title/publication time. The standalone
published row is removed. The temporary preview was subsequently removed at the
user’s request.

Removed the Unprocessed Shows Refresh action and its callback. Lifecycle reloads
and local import/removal updates remain; there is no cross-session live
subscription. MessageModal supports no footer actions. Focused unit and browser
checks, typecheck, build, and documentation validation passed.
