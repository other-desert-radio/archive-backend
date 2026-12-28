# Mixcloud error diagnostics across admin operations

Status: future work. Implement in reviewable chunks when scheduled.

## Goal and current behavior

Show the upstream HTTP status and credential-redacted response body whenever a
Mixcloud operation fails. Cover arbitrary HTTP codes, non-JSON responses, and
HTTP success containing an application error or invalid confirmation.
Distinguish transport failures, empty bodies, and body-read failures.

Upload already carries `success: false`, `source: "mixcloud"`, optional
`providerStatus`, `responseBody`, and `failureStage` through the API to the
form. Use that contract as the starting point. Show reads currently retain
status in `MixcloudClientError` but discard the body. Edits retain status and
response-shape diagnostics. Import refresh has its own fetch implementation.

## Affected endpoints

All paths are relative to `/api/admin`.

| Endpoint                             | Provider operations                                         |
| ------------------------------------ | ----------------------------------------------------------- |
| `POST /mixcloud/upload`              | Existing implementation; regression coverage                |
| `POST /mixcloud/uploads/:id/prepare` | Fetch uploaded show                                         |
| `POST /shows/refresh-mixcloud`       | Fetch existing show metadata                                |
| `POST /shows/confirm-mixcloud-edit`  | Fetch, edit, verification fetch                             |
| `POST /shows/retry-mixcloud-edit`    | Retry edit and verify                                       |
| `POST /modify-tag`                   | Fetch/edit/verify affected shows                            |
| `POST /remove-tag`                   | Fetch/edit/verify affected shows                            |
| `POST /refresh-mixcloud`             | Fetch paginated cloudcast list                              |
| `GET /mixcloud/callback`             | Token exchange and account identity; special handling below |

## Implementation chunks

Apply the repository's chunked development workflow. Review each completed unit
before advancing. Inspect current contracts and callers again when work begins.

1. **Shared diagnostics and show reads.** Introduce a shared diagnostics type
   under `src/mixcloud/`, exported through its barrel. Extract the upload
   adapter's credential redaction into a shared helper and retain its regression
   tests. Extend `MixcloudClientError` in `src/mixcloud/client.ts` to carry
   sanitized diagnostics while preserving its existing codes and reasons. Read
   response text once and parse that text for validation. Wire prepare and show
   refresh through their route types, handlers, and UI loaders. Preserve
   preparation's processing/retry guidance alongside the diagnostic details.
2. **Edits and tag synchronization.** Extend failed results in
   `src/mixcloud/edit.ts` with sanitized diagnostics. Carry them through show
   edit confirmation/retry and tag rename/deletion coordinators into API replies
   and loaders. Identify the failed operation: initial fetch, edit, or
   verification fetch. Attach errors to each affected show in multi-show
   outcomes. Preserve existing partial-success, persisted recovery state, and
   retry semantics.
3. **Import refresh and integrated verification.** Add equivalent diagnostics to
   `src/admin/routes/mixcloud-imports/fetch-mixcloud.ts`, including page context
   without token-bearing URLs. Forward failures through refresh route contracts
   and its loader. Preserve current refresh persistence behavior. Update the API
   reference and verify all completed flows.
4. **OAuth diagnostics.** Capture sanitized token-exchange and identity failures
   server-side with request references. Preserve the callback's fixed redirect
   outcomes and expose a safe reference to the user. Provider response text
   stays out of redirect URLs. Any later authenticated diagnostics retrieval UI
   is a separate product decision.

## Contract and display requirements

- Retain archive HTTP status mappings and existing operation-specific outcomes.
  Keep provider status separately identifiable in JSON and in the UI.
- Forward provider details for every failed HTTP response, including 403, 429,
  and HTTP 200 with invalid data. Validate incoming API payloads in loaders.
- Render bodies as text. Redact known acting tokens, encoded tokens, and
  credential fields before returning or logging them. OAuth handling must also
  account for newly issued credentials and configured client secrets.
- Identify no-response failures explicitly. A failed write or failed readback
  can leave the provider outcome uncertain; preserve that uncertainty and
  existing recovery actions. A readback failure must not imply that the edit
  failed.
- Reuse existing result and exception structures. Introduce only shared types
  and redaction/display helpers that have actual callers. Update the existing
  error class's safe-to-log documentation when adding sanitized payloads.

## Verification and completion

Extend existing client, edit, import, route, and loader tests at each boundary.
Cover representative 403/413/429/500 responses, malformed/non-JSON bodies, HTTP
200 application errors, unreadable and empty bodies, transport timeouts,
credential redaction, partial tag failures, and successful writes with failed
verification. Preserve upload regression coverage.

Run focused tests, formatting, lint, typecheck, admin build, and
`bun run docs:check`. Follow the admin UI guide for authenticated browser
checks, including a non-413 failure and multi-show partial failure. Update
`docs/api-routes.md` as contracts change. Move this plan into active work when
scheduled and record review gates and blockers there.

At planning time, missing `p5` declarations/dependency in the DJ image generator
blocked typecheck and the admin build. Recheck this condition before
verification. The original upload incident still requires its production request
log to diagnose.
