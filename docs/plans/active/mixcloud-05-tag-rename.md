# PR 5 — Sync tag renames

Reuse the tag-deletion PR's per-show update and failure dialog. When the archive
tag's name changes, replace the matching remote tag on every linked show that
uses it. Keep unrelated tags. Use the existing remote tag identity where
available. Skip Mixcloud writes for color-only edits and archive DJ edits.

Offer Retry for failed shows and **Rename anyway** to finish locally after a
partial failure. Verify partial failure and retry, a color-only edit, and a show
whose remote list already contains the new name.

## Current checkpoint

- Work in small chunks: structure, scaffolding, then implementation, with review
  between stages. Chunk 1 reviewed; Chunk 2 scaffolding is ready for review.
  Rename is not live.
- `CloudcastTagChange` now includes rename with the old identity in `tag` and
  the destination in `new_title`. The remote operation replaces and deduplicates
  matching tags, preserves unrelated tags, and verifies readback. Deletion
  behavior is preserved.
- Focused operation checks: 25 tests passed, including absent matches, retained
  provider keys, unexpected readback, and timeout confirmation. Typecheck and
  scoped Biome checks passed. No live provider requests were made.
- Renamed the per-Show helper to `syncShowTagChange`, accepting the shared
  `change` contract. Updated deletion's caller and renamed its database test.
  Comments explain linkage and snapshot safeguards. Rename still throws before
  database/provider access at this scaffold checkpoint.
- Scaffold verification: typecheck, scoped Biome, docs checks, and 25 remote
  operation tests passed. Per-Show and coordinator database tests skipped
  because no disposable database URL was supplied.
- Next after scaffold review: enable and verify per-Show rename reconciliation.
  Later chunks cover coordination/retries, endpoint integration, and the edit
  UI.
- If neither remote name exists, leave tags unchanged, count the Show as
  successful, and log the skip with tag/Show identity in the coordinator. The
  operation returns `skipped: "target_absent"` for that later logging.
- Editor review and live-provider acceptance remain outstanding.

## Handoff

Use the pre-rename tag identity to find the remote tag. Deduplicate when the new
name is already present, preserve unrelated tags, and treat an already applied
rename as success. Validate the proposed local name before sending remote
requests. Reuse the deletion PR's per-show outcomes and snapshot reconciliation.
**Rename anyway** commits the local rename without a further remote request.

## Code paths and acceptance examples

Start with `src/admin/routes/tags/routes/modify-tag.ts` and the tag edit modal.
Preserve the existing normalization, duplicate name checks, and local behavior
for review, full edit, and partial edit requests. Compare the saved name with
the validated target name so a color-only or effective no-op edit skips the
network.

For a rename from `Dub` to `Dubwise`, a linked remote list of `Dub, Ambient`
should become `Dubwise, Ambient`. If that show already has both names, remove
the old one and keep a single `Dubwise`. On partial failure, list failed URLs,
retry those shows, and keep the pre-rename remote identity available for the
retry. **Rename anyway** commits the archive rename and leaves any failed remote
changes available for manual editing through the supplied URLs.
