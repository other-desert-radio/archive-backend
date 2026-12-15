# Bulk tag edit

## Decisions

- Chunked delivery: backend, UI, integration/docs, complete workflow tests.
- Global singleton database rules; generation remains in the shared utility.
- Seed hue 0–52 or 100–359, saturation 90–100%, lightness 50–68%, preferred
  lightness 67%, HSV brightness 95–100%.
- Preserve review status; exclude reviewed tags by default; target all tags.
- Preview and apply exact values atomically; reject stale previews.

## Current checkpoint

- [x] Inspect generator, tag creation callers, schema, and development workflow.
- [x] User approved file structure and requested scaffolding.
- [x] Scaffold rules, settings loader, database types, and migration contracts.
- [x] User approved scaffolding and requested the next checkpoint.
- [x] Implement rules validation and generation with focused tests.
- [x] User approved rules/generation and requested the next checkpoint.
- [x] Implement migration/settings loading and integrate automatic creation.
- [ ] User review of settings storage and creation integration.
- [ ] Implement authenticated settings and preview/apply APIs.
- [ ] Build modal UI and complete visual acceptance.
- [ ] Complete integration, authoritative docs, and workflow testing.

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

Next: review this checkpoint, then define the minimal settings and preview/apply
API file structure and contracts before scaffolding that responsibility.
