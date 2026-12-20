# Paste tracklist plan

## Decisions

- Every TracklistEditorModal has Automatic/Manual segments trailing in its
  header.
- Empty tracklists default to Automatic; existing tracklists default to Manual.
- Shared Save/Cancel actions live outside the panes; Manual retains the current
  editor.
- Automatic shows gray “Paste tracklist below” vertically centered with trailing
  Divider/text field and Format/dropdown pairs. Labels sit beside their
  controls.
- The textarea has synchronized line numbers, including blank lines. Numbers are
  excluded from copying and assistive technology; long lines scroll
  horizontally. Focus thickens the border around the entire editor, including
  the gutter.
- Formats: Song - Artist (default) and Artist - Song. Display parser titles.
- Frontend-only parser helper beside the modal; no backend or database changes.
- One track per line; trim fields, ignore blank lines, and split at the first
  exact divider. Divider defaults to `—` including surrounding spaces and
  accepts arbitrary literal text. Escape regex characters before insertion;
  reject empty dividers. Format titles reflect the chosen divider.
- Regex presets take the escaped divider and use named artist/song captures.
- Regenerate on source, divider, or format changes, replacing the rows; source
  is authoritative.
- Show valid rows and original-line errors; block Automatic Save on errors or no
  entries.
- Automatic starts without rows. Generated rows show artist/song/type (song by
  default).
- Preserve chapter type behavior; hide remove, timestamp, and Add track in
  Automatic.
- Timestamp visibility follows parser capability; both initial presets hide it.
- Missing timestamps are null; no timestamp parsing in this version.
- Preserve rows on Automatic → Manual; retain source text, divider, and format
  across modes.
- Manual → Automatic warns only if rows differ from the parsed source result.
- Confirmation: “Changes made in Manual won’t persist if you return to
  Automatic. In Automatic mode, the pasted tracklist is the source of truth.”
- Keep editing stays in Manual; Discard changes switches and regenerates from
  source.
- Empty source regenerates an empty list. Track source edits in dirty-discard
  behavior.
- Preserve modal props and parent persistence. No custom regex input.

## Implementation chunks

1. Mode control and shared actions: complete; user reviewed and approved.
   Verified with 60 browser tests plus desktop/390px/320px visual inspection.
2. Paste controls and regex helper: complete; user reviewed and approved. Added
   retained source/format controls and a unit-tested pure helper. Verified: 8
   unit tests, 9 browser tests, typecheck, admin build, lint,
   desktop/390px/320px screenshots and agent-browser inspection. Docs check
   still reports four pre-existing links in mixcloud-outbound-edits.md.
   Rendering parsed rows and enabling Automatic Save belong to chunk 3.
3. Generated row variants and integrated parsing: complete; user review pending.
   Live regeneration, partial errors, parser-dependent timestamp visibility,
   source-based discard comparison, and ts-pattern blank-row normalization are
   implemented. Verified: 8 unit tests, 12 tracklist browser tests, 54
   edit/upload browser regressions, typecheck, admin build, lint, and
   agent-browser/screenshots at desktop/390px/320px. Fixed action overflow when
   many parse errors appear. Docs check retains the four unrelated broken links
   noted above.

4. Configurable literal divider, inline control labels, gray vertically centered
   paste label, synchronized line numbers, and whole-editor focus border:
   complete; user review pending. Verified: 12 unit tests, 13 tracklist browser
   tests, typecheck, admin build, lint, and desktop/390px/320px visual checks.
   Divider changes regenerate rows and retain literal regex characters; line
   numbers follow scrolling in both directions. Docs check retains the four
   unrelated broken links noted above.

Follow the repository's chunked workflow; review each unit before advancing.
User review is complete for chunks 1 and 2. Stop after each chunk for review.

## Files

- Modal TSX/CSS for pane state, shared components, controls, and row variants.
- New sibling tracklist-parser.ts and tests/admin-ui/tracklist-parser.test.ts.
- integration-tests/tracklist-editor.spec.ts and affected empty-editor callers.
- docs/ADMIN_UI_DESIGN.md for authoritative behavior.
- This plan moved from docs/plans/active/paste-tracklist.md at user request.

## Verification

- Parser: both formats, Unicode, hyphenated names, first separator, blank lines,
  whitespace, CRLF, required fields, original error line numbers.
- Browser: defaults, live replacement, format changes, partial errors, shared
  rows, conditional confirmation, cancellation, parent persistence, Manual
  regressions.
- Inspect desktop, 390px, and 320px layouts, keyboard/focus, scroll and actions.
- Focused tests, typecheck, admin build, lint, docs checks.

## Known limit

Names containing the selected divider are ambiguous; choose another divider or
correct them in Manual.
