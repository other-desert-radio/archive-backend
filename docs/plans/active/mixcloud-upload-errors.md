# Mixcloud upload errors

Forward every failed provider upload's existing sanitized diagnostics through
the API to the admin form. Follow-up show preparation is a separate flow.

- Completed chunk 1 implementation: added the provider failure variant to
  `MixcloudUploadResponse` with `source: "mixcloud"`, optional `providerStatus`,
  `responseBody`, and `failureStage`.
- Chunk 1 approved by user. Typecheck is blocked by missing p5 declarations and
  an implicit-any error in the DJ image generator. Formatter passed.
- Next, after review, chunk 2 forwards adapter failures through the upload
  handler and verifies provider 403/500 status and body in route tests.
- Chunk 3 updates the loader to display all provider failures, verifies missing
  diagnostics and recovery behavior, updates API docs, and checks the UI.

Keep the archive HTTP status mapping and adapter credential redaction. Provider
diagnostics precede browser status fallbacks. A request without a provider
response must describe the upload outcome as unknown.
