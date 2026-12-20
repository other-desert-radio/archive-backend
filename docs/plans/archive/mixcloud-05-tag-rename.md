# PR 5 — Sync tag renames

Status: implementation and verification complete. The work began in reviewed
chunks; the editor requested one-shot completion for the remaining UI work. User
acceptance and live Mixcloud testing have not been recorded.

## Delivered behavior

- Full/partial tag edits validate locally before provider access. A changed
  normalized title updates existing linked Shows using their current remote tag
  lists and the saved pre-rename identity. Preserve unrelated tags and
  deduplicate the destination name. Absent matches succeed without a write and
  are logged.
- `syncShowTagChange` shares linkage checks, ambiguity warnings, locking,
  readback and snapshot reconciliation between deletion and rename. Archive
  assignments and DJ records are retained; color, review and effective no-op
  edits stay local.
- The rename coordinator resolves targets server-side, syncs sequentially, stops
  on rate limits and reports safe per-Show outcomes. Final publication-first
  locks protect the identity, duplicate-name and assignment/link rechecks.
- `/modify-tag` returns the existing saved Tag on success or a typed 409
  containing failed URLs and a signed retry token. Tokens bind editor, old
  identity, complete proposed edit and confirmed links for 15 minutes. The route
  verifies ownership, expiry, normalized edit and current identity before
  reusing successes.
- Partial failure leaves all submitted local fields unchanged. Rename anyway
  validates and saves locally without credential access or provider requests.
  Successful remote changes remain visible even if the local edit is cancelled.
- Edit Tag freezes the submitted edit beneath a recovery dialog with Retry,
  Rename anyway and Cancel. Pending requests block duplicate actions/dismissal;
  rate limits disable Retry while leaving local-only saving available. Errors
  retain recovery state. Tags refreshes only after a successful local save.
- `TagSyncFailures` shares failure copy, URL lists and countdown presentation
  with tag deletion. Existing modal shells provide focus containment, dismissal
  and scroll behavior. Numbered STEP comments explain the main flows.

## Verification

- Backend/API regression: 92 tests, 557 assertions, including disposable
  PostgreSQL endpoint, coordinator, per-Show snapshot and title-concurrency
  checks.
- Final unit suite: 986 passed, 87 opt-in database/publication tests skipped, 0
  failed; 66,367 assertions across 155 files. Ran with Bun 1.4.2, the test
  environment used by CI, a non-root runtime user and the hook fixture mounted.
- Focused loader checks: 39 tests and 78 assertions passed.
- Browser verification: 45 tests passed across Edit Tag, Delete Tag, inline
  review and tag-grid suites. Covered partial failure, renewed retry state,
  frozen edits, local-only override, errors, pending guards, cancellation,
  rate-limit delays, focus containment/restoration and narrow layouts.
- Used agent-browser against the authenticated disposable stack and inspected
  screenshots at desktop, 390px and 320px. Long URLs wrap and actions remain
  reachable. Captures: `/private/tmp/tag-rename-agent-desktop.png`,
  `/private/tmp/tag-rename-agent-390.png`,
  `/private/tmp/tag-rename-agent-320.png`.
- Typecheck, repository lint, documentation checks and the admin build passed.
  The build retains its existing PostCSS missing-from warning. Local Bun 1.3.8
  produces response-header failures; the pinned Bun 1.4.2 checks pass without
  changing auth code.
- Provider calls were simulated. Disposable databases, the UI test stack and the
  dedicated browser session were removed; the regular archive was untouched.

## Boundaries and remaining acceptance

No new dependency, database migration or endpoint was needed. Persistent
recovery is outside this PR; tokens and retries support the active dialog.
Failed remote changes can be edited manually through the supplied URLs.
Automated checks and agent visual inspection do not imply user acceptance or
live-provider validation.

Stable behavior is documented in
[API conventions](../../api-routes.md#sync-tag-renames-to-mixcloud) and the
[UI guide](../../ADMIN_UI_DESIGN.md).
