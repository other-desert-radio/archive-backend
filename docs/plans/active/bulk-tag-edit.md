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
- [ ] User review of API scaffolding.
- [ ] Implement authenticated settings and preview APIs (chunk 2).
- [ ] Implement atomic apply API (chunk 3).
- [ ] Build modal UI (chunk 4).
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

Chunk 1 establishes wire types, the preview service contract, and disconnected
handler stubs. Preview rows contain `after` and `excluded`, without `before`.
Service prepare/apply/close and the three handlers explicitly throw until their
implementation checkpoints. Existing route registration remains unchanged.

Intended flow: authenticated handler validates unknown request input, derives
the owner from the session, and calls the per-plugin service. Prepare retains
originals privately and returns proposed tags/counts; apply checks ownership,
expiry, and database state before saving the exact proposal in one transaction.
Settings responses use ISO timestamps. Invalid input returns 400, stale/expired
previews return 409, and unexpected storage failures return 500 with rollback.

Next: review scaffolding, then implement settings retrieval and preview (chunk
2).
