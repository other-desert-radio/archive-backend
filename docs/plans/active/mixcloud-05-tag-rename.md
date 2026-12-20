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
  between stages. Retry tokens reviewed; API scaffolding is ready for review.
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
  Comments explain linkage and snapshot safeguards. Rename now uses the same
  reconciliation as deletion. Ambiguous import links log a warning for either
  operation and return stale before provider access.
- Implementation verification: 28 focused tests passed with 146 assertions,
  including real disposable-database per-Show and deletion coordinator checks.
  Coverage includes rename deduplication, absent matches, ambiguity warnings,
  failed/unconfirmed edits, preserved snapshots, propagated errors, and
  unchanged archive tags/assignments. Typecheck and scoped Biome passed. The
  disposable PostgreSQL container was removed; Mixcloud calls were simulated.
- Shared per-Show outcome types now live in `tag-sync-types.ts`; deletion
  imports them without changing its behavior. `coordinateTagRename` has named
  contracts and comments explaining remote Show tag-list updates and the local
  rename. Numbered STEP comments explain validation, old identity, duplicate
  checks, per-Show sync, locked rechecks, and the local commit.
- The coordinator now syncs linked Shows sequentially, logs absent-tag skips,
  stops on rate limits, retains safe failure URLs, and reuses server-verified
  successes for unchanged links. Retry callers must bind successes to the
  proposed edit as well as the old tag identity. No live callers yet.
- Local validation precedes remote requests. Partial failure preserves all
  submitted local fields; Rename anyway validates and saves without provider
  access. Color/no-op edits stay local. Final checks use publication-first lock
  order and recheck identity, duplicate names, assignments, and provider links.
- Coordinator verification: 43 focused tests passed with 231 assertions across
  five files, including real disposable-database rename/deletion regressions.
  Tests cover partial failure/retry, local-only saves, metadata validation,
  absent-tag logs, rate limits, new assignments, relinked Shows, concurrent tag
  edits, duplicate-name races, and propagated local save errors.
- Retry-token implementation defines `TagRenameRetryState`,
  `signTagRenameRetry`, and `readTagRenameRetry`. The payload binds editor, old
  tag identity, complete proposed metadata edit, confirmed Show links, and a
  15-minute expiry. Signing uses the existing HMAC pattern with a
  rename-specific purpose; reading verifies signature, payload shape, and
  agreement between edit/tag IDs. No live callers. As with deletion, the route
  must check owner, expiry, current identity, and normalized proposed edit
  before reusing successes.
- Retry-token verification: 28 tests passed with 51 assertions across rename and
  deletion token suites. Covers full/partial edits, empty/omitted metadata,
  tampering, malformed payloads, mismatched IDs, and separate token purposes.
  Typecheck and scoped Biome passed.
- API scaffold adds a separate `ModifyTagApiRequest` contract for metadata edits
  with an optional retry token or Rename anyway action; review requests cannot
  carry sync controls. The existing live request contract remains in use until
  implementation. The response type includes a future typed 409 result.
- The route passes Mixcloud/auth dependencies into the handler, currently
  unused. STEP comments explain the scaffold boundary; existing local behavior
  is intact. Endpoint database test coverage is outlined but not implemented.
- Scaffold checks: typecheck, scoped Biome, and docs checks passed. Focused
  route, token, and loader checks: 35 passed, 2 route tests failed with
  `ERR_HTTP_HEADERS_SENT` (deleted target and uniqueness-error mapping). Both
  failures reproduce using pre-scaffold HEAD files in a temporary baseline copy.
- Next after scaffold review: implement endpoint orchestration and checks,
  update authoritative API docs, then proceed to the edit UI.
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
