# Bulk tag edit

## Decisions

- Chunked delivery: backend, UI, integration/docs, complete workflow tests.
- Global singleton database rules; generation remains in the shared utility.
- Seed hue 0–52 or 100–359, saturation 90–100%, lightness 50–68%, preferred
  lightness 67%, HSV brightness 95–100%.
- Preserve review status; exclude reviewed tags by default; target all tags.
- Preview and apply exact values atomically; reject stale previews.
- Preview responses omit `before`; originals stay private on the server.
- Remaining delivery stays in six review chunks: scaffolding, settings/preview
  APIs, apply API, modal UI, integration/docs, and final verification.

## Current checkpoint

- [x] Inspect generator, tag creation callers, schema, and development workflow.
- [x] User approved file structure and requested scaffolding.
- [x] Scaffold rules, settings loader, database types, and migration contracts.
- [x] User approved scaffolding and requested the next checkpoint.
- [x] Implement rules validation and generation with focused tests.
- [x] User approved rules/generation and requested the next checkpoint.
- [x] Implement migration/settings loading and integrate automatic creation.
- [x] User approved settings storage and creation integration by requesting
      next.
- [x] User approved settings and bulk preview/apply API file structure.
- [x] Create approved API files with responsibility comments only.
- [x] User requested scaffolding and confirmed the six-chunk sequence.
- [x] Scaffold API contracts, service, and handler entry points (chunk 1).
- [x] User approved API scaffolding by requesting next.
- [x] Implement authenticated settings and preview APIs (chunk 2).
- [x] User approved chunk 2 and requested atomic apply.
- [x] Implement atomic apply API (chunk 3).
- [x] User approved chunk 3 and requested modal UI.
- [x] Build modal UI (chunk 4).
- [ ] User review of chunk 4.
- [ ] Complete integration and authoritative docs (chunk 5).
- [ ] Complete workflow tests and visual acceptance (chunk 6).

## Limitations and next action

Migration 0054 now creates and seeds settings; apply it before deploying this
application version. Existing records and explicit-color creation retain their
behavior. Missing or invalid settings reject new automatic tags without a write.
Settings lookup uses the caller's transaction; no global cache is introduced.

Focused generation, service, Show/DJ persistence, and admin route checks pass.
Disposable PostgreSQL checks cover seed/constraints, missing/invalid settings,
custom automatic colors, rollback/reapply, concurrent creation, imports, and
uploaded saves. Stale migration lists in import/upload fixtures were updated.
The existing admin bundle was rebuilt before route checks.

Chunk 2 implements and registers settings retrieval and preview preparation.
Previews use a repeatable-read, read-only transaction and PostgreSQL lower().
Responses contain proposed tags/counts, exclusion status, and a 15-minute ID;
originals remain private. One active preview per user bounds retained snapshots;
a newer request supersedes an older preparation. Shutdown clears preview state.

Chunk 3 registers atomic apply. It checks ownership, expiry, repeated/concurrent
submission, and the full tag/settings snapshot under publication-state,
settings, and tag locks. Successful commit consumes the preview; database
rollback retains it for retry. Only title/color and supplied rules are written.
Metadata and review status are preserved. Disposable PostgreSQL checks cover
exact application, stale rejection, successful consumption, rollback/retry, and
settings persistence.

Chunk 4 adds the toolbar entry, shared form shell, editable hue intervals and
percentage rules, independent transformations, debounced previews, paired chips,
expiry/refresh handling, and save/cancel. Added the requested publication-lock
comment. Typecheck, build, lint, and loader tests pass.

Agent-browser acceptance used an isolated authenticated UI fixture server with
mocked persistence (no archive writes), at desktop, 390px, and 320px. Captured
and inspected screenshots under /tmp/bulk-tag-ui. Verified no horizontal
overflow, 40 scrolling paired previews, black/white text, stale-save input
retention, refresh and successful table update, Escape focus restoration, and
dirty-cancel confirmation. Full real-stack browser workflow remains for chunk 6.

Next: user review of chunk 4, then integration/docs (chunk 5).

## Modal review refinements

- Square toolbar button and borderless square checkboxes.
- Reviewed exclusion beside the preview; compact paired chips without captions.
- Preview refreshes on edits, expiry, and stale saves; no refresh button.
- Paired percentage sliders, adjacent numeric inputs, and illustrative color
  bars.
- Hue, Saturation, Lightness, and HSV brightness start collapsed; preferred
  lightness is grouped under Lightness.
- Focused color-bar/loader tests, typecheck, lint, and build pass. Agent-browser
  checks on an isolated fixture verified collapsed defaults, keyboard slider
  synchronization, automatic preview, and desktop/320px layout screenshots.
- User review remains pending; real-database browser workflow remains in
  chunk 6.

Final refinement verification: all four sections initially collapsed; sliders
update numeric values by keyboard; automatic preview becomes ready after edits;
minimum/maximum inputs align at 390px; no 320px overflow or per-tag captions.
Captured and inspected desktop/320px screenshots; checked 390px geometry. Full
Bun run: 877 passed, 82 skipped, three publication-stream tests failed only
because the sandbox blocked listen(). Rerunning the publication file outside the
sandbox passed all 19 tests, including those three. Database/browser end-to-end
coverage against the real isolated stack remains pending in chunk 6.

## Imported tag defaults

User requested one-shot implementation of lowercase provider defaults only.
Mixcloud imports lowercase unresolved source titles before editing.
Uploaded-show review initializes provider tags in lowercase, and backend
omitted-tags fallback also lowercases provider names. Submitted casing and
existing archive matches remain unchanged; no schema or shared tag-service
policy changes. Focused frontend/request tests (23) and disposable PostgreSQL
upload-save checks (4) pass, including lowercase fallback, explicit mixed-case
overrides, and reuse of an existing mixed-case tag. Typecheck, admin build,
lint, and docs checks pass.
