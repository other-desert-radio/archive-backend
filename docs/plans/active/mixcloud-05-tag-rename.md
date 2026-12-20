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
  between stages. UI parser reviewed; combined loader/modal recovery scaffolding
  is ready for review. Renames sync through the API; UI recovery is pending.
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
  proposed edit as well as the old tag identity. The modify-tag route now calls
  it.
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
  agreement between edit/tag IDs. The route checks owner, expiry, current
  identity, and normalized proposed edit before reusing successes.
- Retry-token verification: 28 tests passed with 51 assertions across rename and
  deletion token suites. Covers full/partial edits, empty/omitted metadata,
  tampering, malformed payloads, mismatched IDs, and separate token purposes.
  Typecheck and scoped Biome passed.
- API uses a separate `ModifyTagApiRequest` contract for metadata edits with an
  optional retry token or Rename anyway action; review requests cannot carry
  sync controls. Success remains 200 with TagsJSON; partial failure is 409 with
  safe failures and a signed retry token. Invalid/stale retries return 400;
  missing tags return 404. Rename anyway bypasses credential/provider access.
- Numbered STEP comments explain API validation, retry verification, local-only
  saves, coordinator calls, and responses. Authoritative API docs are updated.
- API verification: 92 tests passed with 557 assertions across 11 files,
  including real disposable-database endpoint, coordinator, snapshot, and title
  concurrency checks. Updated the title-concurrency fixture's placeholder
  relationship tables for the route's assignment reads. Typecheck, scoped Biome,
  docs checks, and Markdown lint passed.
- Local Bun 1.3.8 produces response-header failures also seen before this work.
  All checks above passed with the project's pinned Bun 1.4.2 in the cached
  integration Docker image. Auth code is unchanged. Provider calls were
  simulated.
- UI parser implements `TagRenameResult` (saved tag or needs-attention details
  with retryAt) and `readTagRenameResponse` with numbered STEP comments. It
  validates saved fields and failure URLs/tokens, follows deletion's rate-limit
  timing, and preserves actionable errors. No live callers; the existing loader
  stays intact until the modal can consume both outcomes.
- Parser verification: 38 rename/deletion loader tests passed with 74
  assertions. Typecheck, scoped Biome, and admin build passed. The build emitted
  the existing PostCSS missing-from warning. No interaction/layout changes yet.
- Combined UI scaffold accepts the API request type in the loader and changes
  EditTagModal's submission contract to return TagRenameResult. The page adapts
  the existing successful loader response into the saved branch. Partial results
  explicitly throw until recovery is implemented; the live loader still throws
  on 409, so existing behavior stays intact. STEP comments describe the handoff.
- Scaffold verification: 24 loader/parser tests, typecheck, scoped Biome, and
  admin build passed. Browser scenarios are outlined; no visual changes yet.
- Next after scaffold review: connect the parser, retain submitted edits, add
  recovery actions and rate-limit guards, then run browser acceptance. Shared
  failure presentation with deletion remains a later chunk. User review of the
  completed API checkpoint remains outstanding.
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
