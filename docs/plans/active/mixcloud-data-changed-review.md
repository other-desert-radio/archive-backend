# Review changed Mixcloud data

## Summary

Add **data changed** beside “ready for import” and “needs review,” using a
yellow count badge. It opens a queue of imported records whose `data_changed`
flag is true.

Reuse the import form’s layout, prefilled with the latest Mixcloud data.
Reviewers can edit and **Save changes**, or choose **Keep existing Show**. Both
clear the flag and advance; Next skips without clearing it.

## Behavior and implementation

- Count only rows with a linked Show and `data_changed = true`. Keep the two
  existing import categories unchanged.
- Reuse queue ordering, position count, previous/next navigation, back-to-start,
  focus restoration, and unsaved-edit confirmation. Disable the launcher when
  empty, loading, refreshing, or another queue is open.
- Title the modal **Review changed data**. Reuse title, date, DJs/Special, tags,
  duration, source details, validation, and onboarding controls. Omit the
  import-exclusion control.
- Prefill source-backed fields from the latest Mixcloud row. Save replaces the
  existing Show’s title, date, duration, URL, images, DJs, and tags with the
  reviewed values.
- Preserve the Show’s ID, creation time, description, and tracklist. Initialize
  Special from the existing Show and preserve it unless explicitly changed.
- **Keep existing Show** changes only the review flag. Cancel and navigation
  retain the flag; unsaved edits use the existing discard guard.
- Successful actions remove the record from the session and reload rows/counts.
  Failed requests retain the draft and show an error.

## Backend and contracts

- Add `data_changed` to the status response and extend the queue category and
  preference types.
- Add `POST /api/admin/mixcloud-imports/review`, accepting the tracking ID,
  action (`apply` or `keep`), opening source snapshot, and reviewed Show values
  for `apply`. Return the resulting Show and tracking ID.
- Validate through existing Show normalization and relationship rules. Reuse
  `saveShowInTransaction` to update the linked Show; never create another Show.
- Lock the tracking row and perform the update and flag reset in one
  transaction. Reject missing/unlinked records. Return a conflict if source data
  changed after opening, requiring reload before either action can clear the
  flag.
- Compare the supplied opening snapshot against current source fields; no stored
  hash, migration, or change-history table.
- Keep authentication, lifecycle logging, error handling, and publication
  tracking consistent with existing mutations. Update authoritative UI/API docs.

## Chunked delivery and task state

User selected chunked development and confirmed apply/keep actions and queue
navigation. The proposed file structure is approved. The first chunk has an
off-path eligibility stub and queue-category contract; behavior implementation
and user review remain pending. No current blockers.

Follow **structure → scaffolding → implementation** separately for each
responsibility, stopping at the review checkpoints in
[Development modes](../../DEVELOPMENT.md#development-modes):

- [ ] **Status and launcher:** count contract, category membership, yellow
      badge, queue selection.
- [ ] **Review mutation:** validated apply/keep action, transactional
      persistence, stale-source protection.
- [ ] **Modal and integration:** reuse form/queue behavior, wire actions,
      refresh state, complete browser acceptance.
- [ ] User review of the completed implementation.

Current checkpoint: review the status-and-launcher scaffolding. Its shared
contracts are in `src/utils/mixcloud-import-status.ts`, already exported through
the utilities barrel:

- `MixcloudImportQueueCategory`: existing pending-import categories plus
  `data_changed`; the existing classifier still handles pending imports only.
- `isChangedMixcloudImport(row)`: eligibility input consists of `show_id` and
  `data_changed`; output is a boolean. Its body explicitly throws until
  implemented and has no live callers.

Planned flow: tracking rows → shared eligibility → status count and queue
selection → toolbar launcher. The eligibility helper has no I/O or side effects;
its scaffold throws rather than reporting fabricated eligibility.

Next action after scaffolding approval: implement eligibility and its focused
tests, then continue the count/launcher wiring within this chunk. Do not connect
changed rows to the create-only import form before review integration exists.
Show the detailed file tree only for the current chunk; avoid scaffolding later
chunks prematurely.

## Verification and defaults

- Test counts, category separation, ordering, and existing queue behavior.
- Test apply, keep, validation failures, rollback, stale-source conflicts, and
  preservation of archive-only fields.
- Browser-check yellow badge, prefilling, both actions, navigation, discard
  protection, keyboard focus, and desktop/narrow layouts.
- Run focused tests, typecheck, lint, admin build, and documentation checks as
  applicable.

Skipped field-level diffs, hashes, and historical snapshots. Saving can
overwrite manual edits to source-backed fields; the modal will state this
explicitly.
