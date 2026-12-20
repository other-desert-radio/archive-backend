# PR 6 — Persist pending Mixcloud show updates

Status: planned for after [PRs 1–5](../archive/mixcloud-outbound-edits.md).

Add **Pending Mixcloud updates** to the Shows page so editors can resume an
outbound show edit after closing the dialog. Start with show edits and manual
retries. Bulk tag-operation recovery is a separate decision.

## Proposed table

Use `mixcloud_pending_updates` with one outstanding row per cloudcast.

| Column            | Type                  | Purpose                                                                                                                                                |
| ----------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mixcloud_key`    | text, primary key     | Identifies the remote show.                                                                                                                            |
| `show_id`         | integer, foreign key  | Identifies the archive show and opens its editor.                                                                                                      |
| `revision`        | integer               | Advances when pending intent changes. An older attempt cannot clear newer work.                                                                        |
| `patch`           | jsonb                 | Validated outbound values for `name`, `tags`, `description`, and `tracklist`. Omitted fields stay as they are. Explicit empty values request clearing. |
| `remote_baseline` | jsonb                 | Last verified remote values for the fields in the patch. Distinguishes unavailable values from empty values.                                           |
| `updated_at`      | timestamptz           | When pending intent last changed.                                                                                                                      |
| `last_attempt_at` | timestamptz, nullable | When the last outbound attempt started.                                                                                                                |
| `last_error_code` | text, nullable        | A safe, actionable failure code.                                                                                                                       |

## Save and retry behavior

- Commit the archive save and pending patch together before calling Mixcloud. A
  restart after the commit leaves the update available for manual retry.
- Merge newer edits by field, keeping earlier pending fields while allowing the
  newest confirmed value to replace an older one. Preserve the Mixcloud alias
  exactly as confirmed.
- On retry, fetch the current cloudcast. Recognize fields that already match,
  and use the existing review flow before overwriting conflicting or unverified
  values. Coordinate overlapping attempts for the same show so stale payloads
  cannot overwrite newer ones. Guard completion with the pending revision.
- Reconcile confirmed fields with the import snapshot and clear them from the
  pending patch. Remove the row when every field is confirmed or the editor
  discards it.
- Keep the archive save when an editor discards a pending update.

## Shows page

Show the number of outstanding updates on the button. In the list, show the
archive title, Mixcloud link, pending fields, last attempt, and failure reason.
Offer **Review and retry** and **Discard pending update**.

## Verification

Cover restart recovery, an edit that changes a different field while one is
pending, overlapping attempts, an independent remote change, a timeout where
Mixcloud applied the edit, and discarding while keeping the archive save. Verify
that successful reconciliation does not create a false Data Changed notice.

## Relationship to existing state

The existing `mixcloud_uploads` table records new audio already uploaded
remotely before archive onboarding is complete. This table records metadata
still owed to Mixcloud after an archive save. `mixcloud_import` remains the last
observed remote snapshot used for Data Changed. It can hold confirmed source
values alongside an outbound patch that has yet to succeed.

Example: an alias write times out, then an editor saves a new description. Keep
both pending field values until confirmed. If the next GET already returns the
intended alias, retry only the description. If the remote description changed
independently, open the existing review before replacing it. Explicit
archive-only saves need a defined interaction with older pending fields before
this PR ships.
