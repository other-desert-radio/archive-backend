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
- [ ] User review of rules validation and generation.
- [ ] Implement migration/settings loading and integrate automatic creation.
- [ ] Implement authenticated settings and preview/apply APIs.
- [ ] Build modal UI and complete visual acceptance.
- [ ] Complete integration, authoritative docs, and workflow testing.

## Limitations and next action

Migration 0054 and settings loading still throw until implemented. Do not apply
the migration yet. Rules validation and optional rules-based generation are
implemented; existing callers retain legacy defaults until settings integration.
Generation checks rounded hex values, with exhaustive fallback for narrow
constraints. Next: review generation, then implement migration/settings loading
and automatic creation wiring.
