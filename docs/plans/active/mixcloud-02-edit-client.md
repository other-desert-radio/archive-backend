# PR 2 — Add single-show reads and metadata uploads

Reuse the existing single-show fetch used by upload preparation and extend its
response validation where needed. Use the existing server-side Mixcloud
connection and stored cloudcast key. The individual show is available at
`GET /{username}/{show-slug}/`. Metadata edits go to
`POST /upload/{username}/{show-slug}/edit/`.

Test multipart field names, omitted versus empty fields, and provider failures.
Use a designated test show to verify editing a website upload, clearing the last
tag or tracklist, which fields the individual read exposes, and how soon a
successful write is visible. The current cloudcast validator expects
`updated_time`. Check whether it reliably changes on metadata edits before using
it as a signal.

[Mixcloud API documentation](https://www.mixcloud.com/developers/#editing-uploads)

## Handoff to the show and tag PRs

- Expose a single-show GET and a metadata upload for an existing show. Leave the
  existing new-show audio upload flow intact.
- Return typed results for successful writes and for authorization, missing
  show, rate limiting, timeout, and unexpected responses. Use existing
  credential handling and keep credentials out of diagnostics.
- Record a sanitized example of the individual read response. Check description,
  tracks, chapters, timestamps, successfully clearing values, and whether an
  unavailable field can be distinguished from an empty one. Test reading a
  representative website upload and an API upload. Document any differences
  before PR 3 relies on them.
- Keep the client independent of archive saves, import snapshots, and modal
  behavior.

## Starting points and provider notes

- `src/mixcloud/client.ts` already exposes `getCloudcast`. The pending upload
  preparation route calls it with the stored key. Extend that path without
  making detail fields mandatory for existing upload preparation or bulk
  refresh.
- `src/mixcloud/cloudcast.ts` owns the current response patterns.
  `src/mixcloud/upload.ts` and the upload receive route show existing tag and
  section field names, validation, and provider error handling. The edit call
  targets an existing key and sends metadata without streaming the MP3.
- Current provider documentation says website-uploaded shows can be edited. It
  describes a five-tag limit and wholesale replacement of tags and sections when
  supplied. Verify the exact encoding for removing the last tag, removing every
  section, and clearing a description. Preserve chapter and track timestamps,
  including zero.
- Confirm what authorizes an edit for the configured account and how the
  provider responds to denied, rate-limited, or unconfirmed requests. Preserve
  retry information when available. Mock errors in tests, and use an explicitly
  designated test cloudcast for live writes.
