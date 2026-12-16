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

## Implementation and provider verification

- Single-show validation and the metadata edit client are implemented with
  mocked coverage. Individual reads expose validated optional description and
  sections. An absent or unrecognized section list stays unavailable, while an
  explicit empty list stays empty. This preserves existing upload preparation
  when Mixcloud returns unfamiliar optional metadata.
- The [historical individual-read example][read-example] shows a description and
  track sections with nested track and artist names. A sanitized fragment below
  illustrates that shape. Current website and API uploads still need
  verification, including the chapter shape.

  ```json
  {
    "description": "Example description",
    "sections": [
      {
        "section_type": "track",
        "start_time": 0,
        "track": {
          "artist": { "name": "Example artist" },
          "name": "Example track"
        }
      }
    ]
  }
  ```

- Wait for a designated website-uploaded cloudcast editable by the configured
  account and an API-uploaded comparison show. Save the starting metadata,
  verify the accepted response and readback, probe each clear separately, then
  restore the starting metadata. Record the readback delay and `updated_time`
  behavior. The client rejects explicit clears until this verifies their
  encoding. The accepted response currently uses the existing upload response
  shape with the edited key and requires live confirmation.

[read-example]:
  https://stackoverflow.com/questions/23506921/detect-track-playing-or-current-time-of-mixcloud-embed
