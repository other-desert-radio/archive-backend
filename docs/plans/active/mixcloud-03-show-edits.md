# PR 3 — Preview and sync show edits

1. Opening Edit Show fetches the linked Mixcloud show and compares it with the
   last stored snapshot. If Mixcloud changed, show a **Review Mixcloud changes**
   notice that opens the existing Data Changed review and preserves the edit
   draft.
2. Save opens a Mixcloud preview of the fields being sent. Title is editable.
   **Cancel** returns to the draft. Outbound scope is title, tags, description,
   and tracklist.
3. Confirmation commits the archive edit and attempts Mixcloud. On failure,
   report that the archive saved and show the failed URL with Retry. Retry
   targets the same archive revision without saving it again. A newer revision
   supersedes an older retry.
4. After success, reconcile the confirmed outbound fields with the linked import
   snapshot and preserve existing review flags.

## Chunk progress

- Chunk 1 implements the linked-show refresh, import detail baselines, and Edit
  Show review entry point.
- Chunk 2 implements the outbound preview and archive-only save.
- Chunk 3a implements confirmation, conflict review, and separate archive and
  Mixcloud outcomes. Review of the chunk is pending.
- Chunk 3b adds same-revision retry in the save outcome dialog.
- Chunk 4 verifies outbound writes with readback and updates the confirmed
  import snapshot fields. Review of the chunk is pending.
- Chunk 5 remains the manual clear testing checkpoint.

## Preview and conflict behavior

- If a detail read fails or a field is missing, allow an archive-only save.
  Require explicit confirmation before replacing a remote value the editor could
  not verify.
- Recheck before writing to catch changes made while the form was open. Proposed
  behavior is to ask the editor to resolve overlapping changes before replacing
  those fields. Send only changed fields, with complete lists when sending tags
  or tracklist.
- Prefill the existing Mixcloud alias and offer the generated title as a
  suggestion when relevant. The title confirmed in the preview always wins on
  Mixcloud. For example, saving `Night Shift Vol. 2` in the archive and
  confirming `ODR After Hours #12` in the preview leaves each title as entered.

Verify a linked show with and without remote changes, a show without a Mixcloud
link, failure and retry, and successful save followed by refresh.

## Manual testing chunk — Clear Mixcloud metadata

Run this chunk after Edit Show can preview and send Mixcloud edits. Use a
designated linked test show with a description, exactly one tag, and a
tracklist. Save its starting values and restore them after testing.

Test each clear separately through Edit Show:

1. Clear the description. Send an explicit multipart `description` field with an
   empty value and verify that Mixcloud removes the existing description.
2. Remove the last tag. Verify a provider encoding that explicitly replaces the
   tag list with an empty list.
3. Remove the entire tracklist. Verify a provider encoding that explicitly
   replaces the section list with an empty list, including tracks and chapters.

The PR 2 client currently rejects all three explicit clears locally. As part of
this chunk, wire each candidate encoding through the client for the designated
test show so the UI test reaches Mixcloud. An empty tag or tracklist array emits
zero indexed multipart fields with the current encoder, which Mixcloud can
interpret as omission. Keep omitted fields as “leave unchanged.”

For each case, check that the preview shows the intended clear, the archive save
succeeds, and Mixcloud readback confirms the field is empty before updating the
import snapshot. If the API omits the field, record that it could not confirm
the clear and check the Mixcloud website separately. Record the working
encodings and add focused coverage for each supported clear. Keep any unverified
clear unavailable in the normal outbound flow and preserve the archive-only save
option.

## Single-show review and snapshot

The bulk refresh fetches paginated results and records name, tags, URLs, images,
duration, creation time, and parser suggestions. The existing Data Changed
review preserves the archive description and tracklist and uses the decoded
remote title to prefill the archive title. In the revised review, display the
remote alias independently. Preserve the archive title by default and make any
adoption of a remote title into the archive an explicit choice.

Use the individual read to enrich the snapshot and review on opening a linked
show or its Data Changed dialog. Keep bulk refresh at its existing request
count. Missing fields on a bulk page must leave details from individual reads
intact. The first available read of a field establishes its baseline. Show
previously unseen remote values to the editor if an outgoing edit would replace
them. Treat an explicit empty value as distinct from an unavailable one.

For description and tracklist, use PR 2's results to decide which fields can be
compared and offered for explicit adoption in the review. Leave the archive
values in place when the detail is unavailable. Tracklist comparisons need to
preserve order, chapters, and timestamps. A title, tag, description, or
tracklist conflict shown in review should identify the archive draft and the
remote value. Preserve the draft on return from review and revalidate against
any archive changes it made.

Apply only confirmed outbound fields to the import snapshot. Preserve pending
review and avoid replacing a newer observed remote value with an older readback.
Verify that the next bulk refresh retains individual details and surfaces
unrelated remote edits. Keep failed retries scoped to the open dialog.

## Code paths and acceptance examples

- Start at `src/admin-ui/components/shows/onboarding-modal/edit-show-modal/` and
  the existing show form. Keep the current archive save contract working for
  archive-only callers, including imports and the existing Data Changed apply
  flow. Resolve the provider key server-side from the linked import row. Both
  normal imports and saved uploads use that linkage.
- Reuse the review form under
  `src/admin-ui/components/mixcloud/onboarding-modal/import-show-form/`. The
  review source contract is in `src/utils/mixcloud-review-source.ts`. The server
  already compares the submitted source with the locked row in
  `review-mixcloud-import.ts`. Maintain its stale-source protection when
  extending it.
- Use the last fetched remote title as the alias prefill and show the generated
  suggestion when title inputs change. Example: changing the archive title from
  `Night Shift` to `Night Shift Vol. 2` while confirming `ODR After Hours #12`
  leaves the two titles distinct. A description-only edit preserves the alias.
  Changing a DJ from the DJ editor sends no write.
- Example conflict: Mixcloud gained a tag since the last snapshot and the editor
  changes the tracklist. Show the review notice and preserve the remote tags. If
  both sides changed the tracklist, require explicit resolution before replacing
  it. A failed detail fetch leaves the archive-only save available, with
  explicit confirmation required to send unverified remote replacements.
- Compare and reconcile through `persist-mixcloud.ts` and its tests. Example:
  the editor changes the alias and readback confirms it, while an unrelated tag
  has changed remotely. Record the confirmed alias in the baseline and keep the
  tag difference eligible for review. An already-set `data_changed` flag stays
  set. Bulk data without detail fields must leave the last individual details
  intact.
- Exercise the existing Data Changed browser tests alongside new focused
  coverage for the notice, draft restoration, editable alias, archive save plus
  Mixcloud failure, same-revision Retry, and an edit made while the dialog is
  open.
