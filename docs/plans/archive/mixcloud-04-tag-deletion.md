# PR 4 — Sync tag deletions

Extend the existing Delete Tag dialog, which lists affected shows and DJs. On
confirmation, get the current remote tags for each linked show and remove the
matching tag while preserving unrelated remote tags. Mixcloud replaces the whole
tag list when tags are sent.

Delete the archive tag after all remote updates succeed or after the editor
selects **Delete anyway**. For partial failures, list just the failed URLs and
retry those shows. Recheck affected assignments before local deletion.

Verify mixed success and failure, deletion anyway, unlinked shows, and removing
the last tag.

## Review checkpoints

### Current checkpoint

- Backend chunks and endpoint wiring reviewed. UI structure approved;
  scaffolding added, awaiting review before implementation.
- The Show impact contract has an optional `mixcloud_key`, omitted when
  unlinked, following the repository's JSON absence convention.
- Impact query now reports linked import keys, omits unlinked keys, and rejects
  ambiguous multiple imports for one Show. Local deletion is unchanged.
- Chunk 2 uses `modifyCloudcastTag` with a delete-only change contract. Rename
  remains deferred. The operation is exported but is not called by live routes.
- Confirmed results return the cloudcast for later snapshot reconciliation;
  failures preserve provider details, including rate limits.
- Focused operation and provider-edit checks: 20 passed. Typecheck and scoped
  formatting/lint passed. No live provider requests were made.
- Chunk 3a defines named inputs and reuses the remote operation's result plus
  `stale` for changed or ambiguous linkage. It has no live callers.
- Chunk 3a passed its real disposable-database check (21 assertions), covering
  linkage, confirmed/failed/unconfirmed updates, preserved newer snapshots,
  propagated errors, and retained archive assignments. Mixcloud was simulated.
- Mixcloud updates are best effort; failures remain per Show, with local
  deletion available through the later Delete anyway action.
- Chunk 3b resolves targets, syncs sequentially, and retains per-Show failures.
  Verified successes skip unchanged links on retry; rate limits stop further
  remote requests. No live callers yet.
- Before normal deletion, locks on publication state, the tag, affected Shows,
  and import rows protect the assignment recheck. New targets return as pending.
  Delete anyway skips remote I/O; changed tag identity requires a fresh attempt.
- Publication state is locked first to match tag statement triggers. A real
  concurrent modify-tag regression verifies deletion commits without deadlock.
- Bulk and single-Show disposable-database checks passed (60 assertions total).
  Provider calls were simulated; no live cloudcasts were changed.
- Retry successes must be server-verified and bound to the tag identity by the
  later endpoint wiring. Browser claims of success must never be trusted.
- Existing `/remove-tag` now uses the coordinator and acting editor credentials.
  Normal success remains 200 `{id}`; partial sync returns 409 with safe failures
  and a signed retry token. Delete anyway skips credential and provider access.
- Retry tokens bind user, tag identity and confirmed targets for 15 minutes.
  Signature, owner, expiry and identity are checked before reusing successes;
  coordinator identity checking also protects the handoff from concurrent edits.
- Focused route/token/loader checks passed (27 tests). Real disposable-database
  endpoint/bulk/single-Show checks passed (69 assertions); Mixcloud was
  simulated.
- UI scaffold defines deleted/needs-attention results and a response-parser stub
  with no live callers. Existing loader and dialog behavior remain unchanged.
- Linked indicators will reuse the existing Mixcloud link arrow ↗. The dialog
  retains both impact lists, adds failed URLs and Retry/Delete anyway, and
  respects rate-limit delays while keeping local-only deletion available.
- Next: implement UI after scaffolding approval, then automated and mandatory
  desktop/390px/320px visual checks. Editor acceptance remains outstanding.
- TODO: Use `shows.mixcloud_key` after the future Show-key migration; this PR
  continues to resolve provider identity through linked import rows.

### Workflow

Build this PR in chunks. For each chunk, propose the smallest file tree and
describe what each file does. Wait for structure approval and a request for
scaffolding before adding scaffolding. Keep stubs off live routes. Wait for
scaffolding approval before implementing that chunk. Show the diff and focused
checks, then stop for review before starting the next chunk.

1. **Infrastructure.** Start with the impact query, its response type, and
   focused coverage for linked and unlinked Shows. Use the existing
   `mixcloud_import.show_id` association to identify linked Shows. A Show can
   have a Mixcloud URL and no import row. Keep the existing local deletion
   working at this checkpoint.
2. **One Mixcloud update.** Use the existing client to read a cloudcast's tags,
   remove the matching tag, and confirm the replacement. Show this operation and
   its checks independently of bulk deletion.
3. **Bulk deletion.** Wire the operation into the existing delete route. Resolve
   targets on the server, report per-show outcomes, retry remaining failures,
   and recheck assignments before committing the archive deletion.
4. **Admin UI.** Extend the existing dialog with linked-show indicators and
   failure actions. After the automated checks, hand off the linked/unlinked,
   partial failure, Retry, and Delete anyway cases for the editor's test.

The required `shows.mixcloud_key` migration is deferred. This PR targets Shows
through their linked import rows and uses `mixcloud_import.key` as the provider
identity. Build each checkpoint around the existing code and give later chunks
their own file and contract proposals.

## Handoff

Use `loadTagDeleteImpact` and the existing Delete Tag modal. Resolve linked
cloudcasts on the server. Update the remote tag list using the matching remote
identity where available. Read the current list each time and treat an already
absent tag as success. Honor rate limits and report individual outcomes. Share
the tag-change operation and failure UI with PR 5. Coordinate the shared failure
dialog with PR 3.

Successful remote changes are visible immediately even if a later show fails and
the local tag still exists. Make that state clear while the dialog is open.
**Delete anyway** commits the local deletion without another remote request. Use
the same snapshot reconciliation as show edits for confirmed tag changes.

## Code paths and acceptance examples

The current impact query is `src/admin/routes/tags/delete-impact.ts`. It reports
assigned shows and direct or inherited DJ relationships. The current delete
route removes the tag locally, and the UI already renders both lists. Keep both
lists visible and show which linked shows will receive a Mixcloud edit. Resolve
the targets again on confirmation because the preview is advisory.

For example, if three shows use the tag and one is unlinked, only the two linked
shows need remote requests. If just one remote request fails, show that URL and
retry it. If the editor picks **Delete anyway**, remove the archive tag and all
current assignments. Preserve unrelated remote tags and the archive deletion
behavior for DJs. If provider testing cannot establish how to clear the final
remote tag, surface that as a per-show failure.
