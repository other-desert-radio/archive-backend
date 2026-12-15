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
- [ ] User review of scaffolding.
- [ ] Implement rules validation and generation with focused tests.
- [ ] Implement migration/settings loading and integrate automatic creation.
- [ ] Implement authenticated settings and preview/apply APIs.
- [ ] Build modal UI and complete visual acceptance.
- [ ] Complete integration, authoritative docs, and workflow testing.

## Limitations and next action

Scaffolding is intentionally disconnected from live tag creation. Migration
0054, rules validation, and settings loading throw until implemented. Do not
apply the migration yet. Next: approve scaffolding and implement
rules/generation first.
