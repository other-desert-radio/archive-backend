## Update 1 - Show split

shows.json is 255KB, adding tracklists will bring that to 600KB

so now, we're introducing a new independently versioned show_details.json for
asynchronously loaded descriptions and tracklists:

```json
{
  "version": 1,
  "updatedAt": "2026-11-16T00:00:00.000Z",
  "data": [
    {
      "id": 1,
      "description": "...",
      "tracklist": [
        {
          "artist": "Artist",
          "song": "Song",
          "start_time": 0
        }
      ]
    }
  ]
}
```

`id` is the show ID. `start_time` is seconds; omit it when unknown, preserve
zero. Chapters use `{ "chapter": "Intro", "start_time": 0 }`. Omit absent
descriptions and empty tracklists. Add `show_details` to `data_versions.json`.

## Update 2 - Specials

```json
{
  "version": 1,
  "updatedAt": "2026-11-16T00:00:00.000Z",
  "data": [
    {
      "id": 1,
      "title": "string",
      "createdAt": "date",
      "showIds": []
    }
  ]
}
```

# Database Notes

Historical product/design input. Examples and proposed behavior may be obsolete.
Use the [documentation index](../docs/README.md) for current contracts and
standards; consult this file only for original intent.

The archive front end that plugs into this is a GitHub static site.

It will source data from static JSON files included in the GitHub repo.

This backend will convert PostgreSQL data into static assets for the frontend.
The exporter writes JSON and images to separate absolute directories configured
in the backend code:

```text
archive-site/
├── src/res/
│   ├── djs_brief.json
│   ├── djs/
│   │   └── 1.json
│   ├── shows.json
│   └── tags.json
└── public/assets/
    └── djs/
        ├── 1_small.webp
        └── 1_large.webp
```

Astro imports JSON from `src/res/` during its site build. It copies
`public/assets/` into the built site unchanged, so the frontend must construct
image URLs with Astro's `import.meta.env.BASE_URL`, which supports GitHub Pages
project sites whose site URL includes the repository name.

## `djs_brief.json`

The scrolling DJ list loads this compact index.

```json
[
  {
    "id": 1,
    "title": "DJ Example",
    "image": "assets/djs/1_small.webp",
    "tagIds": [2, 4]
  }
]
```

## `djs/{id}.json`

Selecting a DJ loads this detail document. Each embedded show includes enough
metadata for the DJ page; `tagIds` are resolved through the shared `tags.json`
dictionary.

```json
{
  "id": 1,
  "title": "DJ Example",
  "bio": "<p>Safe HTML</p>",
  "image": "assets/djs/1_large.webp",
  "shows": [
    {
      "id": 10,
      "title": "Example Show",
      "date": "2026-01-01T00:00:00.000Z",
      "duration": 1234,
      "image": "https://example.com/show-image.jpg",
      "tagIds": [2, 4],
      "url": "https://example.com/audio"
    }
  ],
  "tagIds": [2, 4]
}
```

## `shows.json`

This document powers the scrolling show list and embeds the small DJ card data
needed for display; its `tagIds` are resolved through `tags.json`. Shows are
ordered by descending date, then ID; related DJ and tag IDs are ascending.

```json
[
  {
    "id": 10,
    "title": "Example Show",
    "date": "2026-01-01T00:00:00.000Z",
    "duration": 1234,
    "djs": [
      {
        "id": 1,
        "title": "DJ Example",
        "image": "assets/djs/1_small.webp"
      }
    ],
    "image": "https://example.com/show-image.jpg",
    "tagIds": [2, 4],
    "url": "https://example.com/audio"
  }
]
```

## `tags.json`

This is the canonical, shared tag dictionary. The frontend downloads it once,
indexes it by `id`, and resolves every `tagIds` array against it.

```json
[
  {
    "id": 2,
    "title": "House",
    "color": "#ff1100"
  }
]
```

## DJ images

The database stores only two derived WebP image columns for each DJ:

- `image_small`: an exact 400 by 400 WebP, used in the DJ index and show cards.
- `image_large`: an exact 1024 by 1024 WebP, used on the DJ detail page.

The two values are stored as a pair; a DJ either has both variants or neither.
The source upload and its filename are not retained. Admins can select JPEG,
PNG, or WebP source files. The browser lets them crop, zoom, and rotate the
image, then submits a square WebP. The backend produces and stores the two final
WebPs. There is no image-byte upload limit in this workflow.

## Database tables

```text
DJs: ID | Title | Bio | image_small | image_large | Socials | Show Title |
     Show Description
Shows: ID | Title | Date | Duration | Image | URL
Tags: ID | Title | Color | Reviewed | mixcloud_key (unique, nullable) | mixcloud_url
```

Show_DJs: ID | show_id | dj_id show_id FOREIGN KEY -> Shows.ID dj_id FOREIGN KEY
-> DJs.ID UNIQUE(show_id, dj_id)

> this maps a show to a DJ id, a show can have multiple DJs: ID | show_id |
> dj_id 1 | 5 | 2 2 | 5 | 3

Show_Tags: ID | show_id | tag_id show_id FOREIGN KEY -> Shows.ID tag_id FOREIGN
KEY -> Tags.ID UNIQUE(show_id, tag_id)

DJ_Tags: ID | dj_id | tag_id dj_id FOREIGN KEY -> DJs.ID tag_id FOREIGN KEY ->
Tags.ID UNIQUE (dj_id, tag_id)

these are the manual tags added to a dj. When generating JSON, combine a DJ’s
manual tags with the distinct tags assigned to any show associated with that DJ
through Show_DJs.

For example, the Show_DJs table can be created with foreign keys like this:

```sql
CREATE TABLE show_djs (
    id SERIAL PRIMARY KEY,
    show_id INTEGER NOT NULL REFERENCES shows(id),
    dj_id INTEGER NOT NULL REFERENCES djs(id),
    UNIQUE (show_id, dj_id)
);
```

The foreign keys ensure that every show_id and dj_id in Show_DJs refers to an
existing show or DJ, preventing orphaned relationships.

## Archive publication state

```text
archive_publication_state: id (always 1) | revision (bigint) | published_revision (bigint)
```

This single row tracks whether archive changes are waiting to be published. It
starts at revision 1 and published_revision 0, so the archive starts pending.
Pending means revision > published_revision.

Write statements on DJs, Shows, Tags, Show_DJs, Show_Tags, and DJ_Tags advance
the revision, including statements affecting no rows. Cascading relationship
deletes can advance it further. Changes roll back with the writing transaction;
`archive_publication_changed` notifications arrive only after commit. The
publisher will record the captured revision after successful publication.

## Mixcloud uploads

```text
mixcloud_uploads: ID | createdAt | created_by | mixcloud_key (unique) |
title | description | date | djs | mixcloud_title | tags |
mixcloud_data | show_id (null until saved)
```

Uploaded to Mixcloud; reviewed here before saving as a Show.

## Mixcloud import

The planned `./scripts/import-mixcloud` imports data from Mixcloud and may be
run multiple times. This branch includes the WIP parser and launcher, which
currently print diagnostics without writing to the database.

every mixcloud show has a `key`. we use that to create this table:

```text
id |
key (from mixcloud) |
url | name | created_time | duration | image_small | image_large |
mixcloud_tags (JSON array of key/name/url objects) |
show_id (null unless imported into an actual show) |
imported_at (null unless imported into an actual show)
```

additional columns from the parser:

```text
derrived_title |
derrived_djs |
derrived_date |
date_source |  <-- title | created_time (if it was pulled from the shows title or uses the fallback)
parser_version |
parser_key |  <--- which parser key matched on this
```

- key is UNIQUE
- `mixcloud_tags` stores Mixcloud genre keys, names, and URLs as nullable JSON,
  for example `["/genres/house/", "/genres/ambient/"]`. Null means unknown; an
  empty array means no source tags. It contains source keys, not archive tag
  IDs.
- `tags.mixcloud_key` is unique for non-null values; multiple tags may have no
  Mixcloud key. Matching uses exact text. Migration `0020_add_mixcloud_tag_keys`
  adds the array and uniqueness constraint. Existing duplicate tag keys must be
  resolved before it can be applied; it does not merge or delete tags.
- `url` and `name` store the original Mixcloud cloudcast URL and name.
- `created_time` stores Mixcloud's creation timestamp, separately from the
  tracking row's `createdAt` and the successful import's `imported_at`.
- `duration` stores the cloudcast's `audio_length` in seconds.
- `image_small` and `image_large` store source image URLs, not image bytes.

deletion stratergy: Action Effect Delete an import row -> Show stays untouched
Soft-delete a show -> Import row stays unchanged Hard-delete a show -> Import
row remains; show_id and imported_at become null

Migration `0026_drop_mixcloud_tag_keys` removes the legacy source key array
after preserving missing keys in JSON. Missing names and URLs require refresh;
rollback reconstructs distinct keys from JSON.

## Export revisions

now each export leads to a revision number. these are stored in a database table
called archive_dataset_versions

`dataset``: Primary key: shows, djs, or tags  `version`: Increasing version number `updated_at`: When that dataset’s exported content changed  `content_hash`:
Detects changes without storing the full export

this impacts output:

```
{
    version: number,
    data :{ ...}
}
```

## Tags -- Color generation

the tags follow a generation formula. we save that in a single row databse table

Column                 PostgreSQL type                       Purpose
  ━━━━━━━━━━━━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   id                     integer PRIMARY KEY CHECK (id = 1)    Enforces a single settings row
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   hue_ranges             jsonb NOT NULL                        Allowed intervals, initially [[0,52],[100,359]]
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   saturation_min         double precision NOT NULL             Initially 90
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   saturation_max         double precision NOT NULL             Initially 100
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   lightness_min          double precision NOT NULL             Initially 50
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   lightness_max          double precision NOT NULL             Initially 68
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   preferred_lightness    double precision NOT NULL             Initially 67
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   brightness_min         double precision NOT NULL             HSV brightness, initially 95
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   brightness_max         double precision NOT NULL             HSV brightness, initially 100
  ─────────────────────  ────────────────────────────────────  ─────────────────────────────────────────────────
   updated_at             timestamptz NOT NULL                  Last saved time
