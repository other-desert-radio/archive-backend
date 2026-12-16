# PR 1 — Share the Mixcloud encoder and decoder

Move the existing title formatter and import parser into `src/utils/mixcloud/`.
Keep upload title generation and overrides, CLI import, and admin refresh
behavior stable. Start with title encoding and share additional metadata
encoding as the upload and edit callers need it.

Verify title formatting for DJ order, specials, and dates. Run the existing
legacy parser fixtures and exercise the upload title override.

Review checkpoint: agree on the utility names and what moves before touching
either call path.

## Handoff

The starting points are the upload form's `generated-mixcloud-title.ts` and
`src/utils/mixcloud-parser/`. Update their existing imports and tests as part of
the move. Keep the title helper usable in the browser and on the server. Keep
parser versions, decoded values, and fallback behavior stable so the refactor
cannot create new Data Changed entries. API calls and preview wiring belong to
later PRs.

## Existing entry points and acceptance

- The upload form calls `generatedMixcloudTitle` and sends the editor's final
  value separately as `mixcloud_title`. Preserve that override, the DJ order,
  optional Special, and UTC date handling, including incomplete form values.
- The decoder is already shared as `parseMixcloudEntry`. Follow its consumers in
  CLI import (`src/db/import-mixcloud.ts`), admin refresh, and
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
