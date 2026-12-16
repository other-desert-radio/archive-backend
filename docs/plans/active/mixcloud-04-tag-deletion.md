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
