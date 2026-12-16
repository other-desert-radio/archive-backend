# PR 1 — Share the Mixcloud encoder and decoder

Move the existing title formatter and import parser into `src/utils/mixcloud/`.
Keep upload title generation and overrides, CLI import, and admin refresh
behavior stable. Start with title encoding and share additional metadata
encoding as the upload and edit callers need it.

Verify title formatting for DJ order, specials, and dates. Run the existing
legacy parser fixtures and exercise the upload title override.

The shared module exports `encodeMixcloudTitle` and `decodeMixcloudEntry`.
Implementation is complete. Diff review is pending.

## Existing entry points and acceptance

- The upload form calls `encodeMixcloudTitle` and sends the editor's final value
  separately as `mixcloud_title`. Preserve that override, the DJ order, optional
  Special, and UTC date handling, including incomplete form values.
- The shared decoder is `decodeMixcloudEntry`. Follow its consumers in CLI
  import (`src/db/import-mixcloud.ts`), admin refresh, and
  `persist-mixcloud.ts`. Preserve failed parses and decoder metadata, including
  parser version, key, and date source.
- Keep shared formatting independent of browser form state, database I/O, and
  HTTP multipart fields. PR 2 can reuse compatible metadata formatting once its
  edit request is verified.
- Start with `tests/admin-ui/generated-mixcloud-title.test.ts`,
  `tests/utils/mixcloud-parser.test.ts`,
  `tests/utils/mixcloud-title-parsers.test.ts`, and the existing upload and
  refresh checks. A successful refactor sends the same upload title and yields
  the same import suggestions for existing fixtures.

## Verification

- All 197 focused Bun tests passed with Bun 1.4.2 and disposable PostgreSQL.
- The browser title generation, override, reset, and refresh checks passed. A
  targeted browser check confirmed that a manual title is sent as
  `mixcloud_title`.
- Typecheck, admin build, lint, and documentation checks passed.
- The broader browser run passed 18 of 22 tests. The original code also
  reproduced the upload review tag-capitalization mismatch and the Edit button
  timeout. The tag mismatch affected three viewport sizes in the broader run.
