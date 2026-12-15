# Review changed Mixcloud data

## Summary

Add **data changed** before “ready for import” and “needs review,” using a
yellow count badge. It opens a queue of imported records whose `data_changed`
flag is true.

Reuse the import form’s layout, prefilled with the latest Mixcloud data.
Reviewers can edit and **Save changes**, clearing the flag and advancing. Next
skips without clearing the flag.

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
- Cancel and navigation retain the flag; unsaved edits use the existing discard
  guard. There is no flag-only acknowledgment action.
- Successful actions remove the record from the session and reload rows/counts.
  Failed requests retain the draft and show an error.

## Backend and contracts

- Add `data_changed` to the status response and extend the queue category and
  preference types.
- Add `POST /api/admin/mixcloud-imports/review`, accepting the tracking ID,
  action (`apply`), opening source snapshot, and reviewed Show values. Return
  the resulting Show and tracking ID.
- Validate through existing Show normalization and relationship rules. Reuse
  `saveShowInTransaction` to update the linked Show; never create another Show.
- Lock the tracking row and perform the update and flag reset in one
  transaction. Reject missing/unlinked records. Return a conflict if source data
  changed after opening, requiring reload before saving can clear the flag.
- Compare the supplied opening snapshot against current source fields; no stored
  hash, migration, or change-history table.
- Keep authentication, lifecycle logging, error handling, and publication
  tracking consistent with existing mutations. Update authoritative UI/API docs.

## Chunked delivery and task state

User initially selected chunked development and approved the shared eligibility
implementation. User then requested all remaining work in one chunk, switching
the remainder to one-shot implementation. User subsequently removed the Keep
action and supplied the modal copy: “This show has been updated on mixcloud.
Clicking save updates the show in ODR's archive”. Implementation and focused
verification are complete; user review of the completed implementation remains
pending.

- [x] Shared eligibility rule and focused tests.
- [x] Status count, yellow launcher, and queue selection.
- [x] Transactional update mutation with stale-source protection.
- [x] Review modal, navigation, and state reloads.
- [x] API/database tests and browser acceptance.
- [ ] User review of the completed implementation.

Next action: user review at `http://127.0.0.1:3001/#mixcloud`. The disposable
`archive-mixcloud-review` stack remains running with three fake changed Shows.
No database migration is required.

Verification: typecheck, lint, docs checks, focused API/database tests, and all
six save-only review browser scenarios passed. The status/queue browser run
passed 39 of 40 tests; its one timing-sensitive back-button check passed on
isolated rerun. Desktop, 390px, and 320px screenshots were inspected using
agent-browser. The broader unit run passed 859 tests with 81 skipped and eight
server-setup failures in the container. The earlier broader modal run also
reported unrelated picker/edit-selector failures; those remain outside this
feature's changes.

## Verification and defaults

- Test counts, category separation, ordering, and existing queue behavior.
- Test updates, rejected keep requests, validation failures, rollback,
  stale-source conflicts, and preservation of archive-only fields.
- Browser-check yellow badge, prefilling, saving, navigation, discard
  protection, keyboard focus, and desktop/narrow layouts.
- Run focused tests, typecheck, lint, admin build, and documentation checks as
  applicable.

Skipped field-level diffs, hashes, and historical snapshots. Saving can
overwrite manual edits to source-backed fields.
