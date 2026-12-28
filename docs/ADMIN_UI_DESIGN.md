# Admin UI design and reuse guide

For admin UI work, read the shared guidance and affected resource sections. This
guide records the reviewed modal design and the reusable components behind it.
Follow explicit user instructions when they differ from these defaults, and
update this guide when reviewed decisions change.

## Aesthetic and readability

Keep the archive's restrained, utilitarian aesthetic: Space Mono, white panels,
black text and square borders, gray hover backgrounds, and colored tag chips.
Use the locally bundled font from `src/admin-ui/assets/fonts/`; inherit its
family in inputs and buttons. Avoid introducing a second font, rounded modal
controls, decorative shadows, gradients, or new accent colors without review.
Existing resource controls outside modals may have their own established styles.

Form and message modal text is at least 14px, with 12px helper text and a 1.5
line height. Use whitespace and bold text for hierarchy. Labels are lowercase
except resource names such as DJs; action labels use plain, concise language.
Keep related instructions next to their control, rather than in a separate form
grid row.

### Sizing and spacing

The shared tokens live in `src/admin-ui/styles.css`. Reuse them instead of
inventing slightly different dimensions for each resource.

- **Panel padding:** 32px desktop; 20px at widths of 450px or less
- **Field spacing:** 20px
- **Desktop label/control gap:** 16px
- **Phone label/control gap:** 8px
- **Title-to-form gap:** 28px
- **Control padding:** 10px vertical, 12px horizontal
- **Control minimum height:** 42px; content can increase it
- **Textarea minimum height:** 96px; vertically resizable
- **Tag box/helper gap:** Explicit 8px vertical flex gap
- **Submit-to-Cancel gap:** 10px
- **Form panel width:** Up to 864px, constrained by viewport; full width on
  phones
- **Message panel width:** Up to 480px, with 16px viewport margins
- **Close target:** 40px square, containing a 24px cross

Desktop forms use label/control columns. Top-align textarea, tag, and DJ
selector labels; retain centered labels for ordinary single-line inputs. At
450px or less, stack each label above its control and allow the panel to scroll
vertically. Empty date inputs use gray hint text; filled dates use ordinary text
color, and validation errors retain red styling. Keep helpers and inherited tags
in the same responsive layout. Check narrow screens for horizontal overflow and
make sure the actions remain reachable.

### Button states

- Close is a minimal two-stroke cross without a resting border. Hover gives it a
  gray background and thicker strokes.
- Cancel is borderless and becomes bold on hover.
- Submit/Save is bordered text with no resting shadow. Hover moves it 4px up and
  left and adds a 4px black shadow. Use a transform so surrounding layout stays
  fixed; disable its transition for reduced-motion preferences.
- Disabled controls do not apply hover effects. Mouse clicks do not introduce
  extra button focus outlines; keyboard focus remains visible with
  `:focus-visible`.
- Create/edit form submit buttons are disabled with gray text and border,
  retaining their white background, with no pointer events when values match
  their opening values. Editing enables submission; reverting all changes
  disables it again. Other submission locks still apply.
- Message actions currently use square bordered buttons and gray hover
  backgrounds, with the same font and control sizing. Their semantic primary and
  secondary roles do not currently imply different visual styles.

## Reusable components and ownership

### Floating navigation

On desktop, the black sidebar rests at `left: 2rem`, a top offset of the shared
header height plus `2rem`, with content-fitted width and `1.25rem` padding on
every side. A max-content grid column reserves its width and a 40px gap before
the main content; sticky positioning keeps navigation visible while scrolling.
Its height follows the navigation content, keeping top and bottom padding equal.
Shell variables share the sidebar gap and top offset between resting and
expanded styles; the top offset derives from `--management-header-height`. Hover
or keyboard focus expands its background to the left edge and full viewport
height behind the header over 250ms. Navigation text stays fixed throughout
expansion and collapse. Mouse exit collapses the pane even after clicking a
link. Reduced-motion preferences disable the transition. At widths of 42rem or
less, navigation remains a compact full-width block above the resource content.
Links use `⤷` markers, `1.0625rem` text with a 1.5 line height, `0.25rem`
vertical padding, `0.5rem` gaps, and a `0.5rem` left indent. The DATABASE label
has a 2px solid white bottom border, `0.5rem` padding below its text, and a
`1rem` gap below it. Active, hovered, and keyboard-focused links are bold
without moving surrounding items.

The Mixcloud import navigation link uses a horizontal flex row with a
single-line “import” label and a vertically centered small red number badge for
the needs-review count. Hide it when zero or unavailable; share status with the
import view so successful imports update it.

Mixcloud connection controls live in a compact row at the top of the upload
modal. There is no separate upload navigation item.

### Reusable banner

`Banner` in `shared/resource-views` accepts caller-owned `leading` and
`trailing` React content. Leading content grows beside wrapping trailing
actions; the layout stacks at 42rem. Its background is 80% white, becoming solid
white on hover. The upload modal uses it for Mixcloud sign-in guidance. Its
square bordered sign-in button starts OAuth when configured. The modal loads
connection status and shows “Signed into Mixcloud as X” with a trailing sign-out
button without a border. Both use the 12px helper font size; the row uses the
optional `FormModal` subheading slot, 8px below the modal header and has no
heading or dotted border. Loading or pending requests disable actions;
unavailable configuration explains why sign-in is disabled. Failures offer
reload/retry without hiding an existing connection. Callback outcome messages
are informational; server status determines the connected identity. OAuth
returns reopen the upload modal, which removes the outcome parameter after
reading it. Switching accounts may also require signing out on Mixcloud itself.
Archive logout preserves the connection; Mixcloud sign-out removes it. Browser
coverage lives in `integration-tests/mixcloud-connection-ui.spec.ts` at desktop,
390px, and 320px.

Keep resource orchestration separate from shared presentation and lifecycle
logic. Extract repeated responsibilities into focused components or hooks; avoid
a generic form framework or components with many unrelated mode flags.

- **`FormModal`:** Shared create/edit form shell, submit lifecycle, errors,
  dismissal, and discard confirmation
- **`MessageModal`:** Caller-supplied title/message and primary, optional
  secondary, and additional actions
- **`LabeledFormControl`:** Label, input/textarea, required and numeric
  constraints, helper/error text
- **`TagsInput`:** Tag chips, draft text, autocomplete, matching options,
  unknown-tag feedback
- **`useTagOptions`:** Existing-tag loading, retry, and ignoring obsolete
  responses after closure
- **`SearchableMultiSelect`:** Searchable existing-resource selection,
  loading/error states, and removable selections
- **`useDialogFocus`:** Internal shared initial focus, Tab containment, Escape
  handling, and optional focus restoration
- **`hasFormChanges`:** Current/opening-value comparison, treating relationship
  arrays as sets
- **`DJMetadataFields`:** Common DJ fields in a consistent order around
  resource-specific controls
- **`EditDJImageField`:** Existing DJ image, replacement, removal/undo, and
  image feedback
- **`useImageSelection`:** Decoding, crop candidates, accepted files, removal
  state, and obsolete-work cleanup

DJ, Special, and tag pickers close suggestions after selection by mouse, Enter,
or Tab, retaining input focus. Programmatic refocus does not reopen suggestions;
a fresh click, typing, or arrow-key navigation does. Selecting a DJ mutes an
empty Special label and input; selecting a Special mutes an empty DJ label and
input. When both have selections, both use ordinary black styling. Both remain
editable. Empty tag searches can show remaining options after an explicit click.
Suggestion rows stay outside the sequential Tab order; arrow keys navigate
options, and Tab without a completion advances to the next form control.

Keep shared tables, grids, toolbars, and formatters in `resource-views/`, and
modal/form primitives in `modal/`. Both DJ and Shows use `card/`, `table/`,
`toolbar/`, and `onboarding-modal/` responsibility groups. Shared image code is
split into `crop-modal/`, `dropzone/`, `image-selection/`, and `utils/` under
`shared/modal/image/`; `shared/modal/image/index.ts` re-exports those children.
Public imports use `shared/modal`, `shared/resource-views`, `dj`, or `shows`
group barrels.

Shared primitives live under `components/shared/modal/` or
`components/shared/resource-views/`. Resource components belong under their
responsibility groups, including `dj/onboarding-modal/`,
`shows/onboarding-modal/`, and `shared/modal/image/`. Use one component per
subdirectory; co-locate CSS and private utilities. Every component directory
exposes an `index.ts` barrel. Public consumers import from the highest relevant
group barrel; internal private imports may use a nearer barrel to avoid cycles.

Resource wrappers own field values, opening-value baselines, validation, and
typed request construction. Shared shells should not know resource payloads.
Keep request builders in private resource utilities and leave wire contracts in
the existing loaders/shared API types. The shared `FormModal` shell supports
create, edit, import, and account forms.

### Show create/edit reuse

The Show editor includes an optional description textarea (up to 1000 input
characters). It loads stored HTML as plain text and tracks unsaved edits.
Descriptions render as sanitized HTML in both Shows table and grid views,
preserving paragraphs and line breaks; search and sorting use readable text.

Resource grids use `GridSort` from `shared/resource-views` immediately before
Grid/table controls. Shows and DJs offer added-time and alphabetical sorting;
Shows also offers show-date sorting. Tags and Specials use ID order for added
sorting. The compact dropdown uses the triangle asset and appears only in grid
view; table headers retain their sorting controls.

Resource grid/table controls use `SegmentedPicker` from `shared/resource-views`.
Callers own selection and persistence. The picker provides labeled grouped
buttons with pressed states, optional disabled state, and native browser
tooltips through button title attributes. Grid/table keeps the default styling.
Upload Show has no mode picker or manual existing-show onboarding flow. While
Mixcloud is disconnected or its status is being checked, the upload button stays
disabled and gray. Only the connection row appears until connected; upload
fields are hidden. Existing Mixcloud shows enter the archive through the
Mixcloud import flow.

Grouped DJs/Special controls align with the other form fields; their gray
outline sits 8px outside the group without adding inset padding.

Upload Show omits the grouped DJs/Special instruction. It displays title,
optional description (up to 1000 characters), date, grouped DJs and Special,
required square image selection, MP3 selection, tags, and tracklist, in that
order. Description is sent to Mixcloud, preserves paragraph breaks and counts as
an unsaved change. The image picker reuses the shared artist crop flow,
including rotation, zoom, 1200 × 1200 WebP output, replacement, removal, and
discard protection. Below the connection row, the editable Mixcloud title
appears when title source fields contain content, a file is selected, or a
manual title override exists. Description edits and file selections do not
reveal it. The input fills the available width, has an accessible label without
a visible label, and uses only a bottom border. Gray helper text underneath
reads “This title will appear on mixcloud. click to edit”. Generated titles have
a gray underline; manual edits use the standard black underline and persist
until reset. Titles update as source fields are typed, using whichever fields
are available and omitting missing parts. A selected Special appears first,
followed by DJ names joined with `+`, show title, and date; heading parts use
`-`. Submission requires a connected Mixcloud account, nonblank show and
Mixcloud titles, at least one DJ or a Special, a show date, an image, and
selected audio. Description and tags are optional. Submission uploads publicly
to Mixcloud; confirmed success closes the modal, while errors retain the draft.
The upload date represents the show date, not a scheduled Mixcloud publication
time. Editing has no mode picker. Header content may be static or a renderer
receiving isSubmitting.

Show onboarding and editing share `ShowFormModal`, including fields, opening
values, validation, tag loading, DJ selection, and unsaved-change comparison.
Small resource wrappers supply empty upload values or existing edit values and
their upload or mutation callback. Edit controls in both table and grid open the
same form. Show cards require an edit callback so their Edit action cannot
silently do nothing. Dates prefill from the UTC calendar portion of the stored
timestamp; duration is entered as m:ss or h:mm:ss and saved as integer seconds.
All creation fields are editable; both image URLs remain required. Edit Show
places small image URL and large image URL below show URL at the bottom of the
form and omits the grouped DJs/Special instruction.

Assigned tag titles come from the loaded resource data. If an assigned tag is
unresolved, saving stays disabled until tag loading or Retry resolves it. Late
resolution appends only those opening tags to the selection and baseline without
resetting metadata edits or drafts. Failed saves retain values; successful saves
close directly and refresh Shows, DJs, and tags. Show upload control IDs remain
stable, while edit controls use the `edit-show` prefix.

Preview Mixcloud changes renders proposed tags as wrapping chips using archive
tag colors when available. Title comparisons ignore first-letter case because
Mixcloud can capitalize that letter; displayed and submitted titles retain their
original case.

### Tracklist editing

Show upload, edit, and uploaded-show review display the `tracklist` label beside
one button: `Add tracklist` for an empty list, or `edit` when entries exist.
`Add tracklist` uses a standard bordered button; `edit` uses regular, borderless
text and becomes bold on hover. Nonempty lists show a read-only preview above
the button, scrolling after five lines. The preview uses a table with gray row
numbers and a gray vertical divider before the entry text. Empty lists show no
preview or None placeholder. Both actions open the reusable
`TracklistEditorModal` exported from `shows`. Its caller supplies entries,
`onSave`, and `onClose`; it performs no API request. The editor title is
`Add tracklist` when opened with zero entries and `Edit Tracklist` when opened
with existing entries.

The editor is up to 1080px wide, constrained by the viewport. Its track rows
scroll inside a container without a border or padding, keeping Add, Save, and
Cancel outside the scrolling list. It uses numbered song/chapter rows, removal,
and left-aligned, borderless + Add track (appending a song), centered when the
list is empty. The header contains an Automatic/Manual segmented picker. Empty
tracklists open in Automatic; existing tracklists open in Manual. Save and
Cancel remain outside both panes. Automatic shows a gray “Paste tracklist below”
label vertically centered with trailing Divider and Format controls. Each
control has its label beside it; Divider comes before Format. The divider is
arbitrary literal text, defaulting to `-` without surrounding spaces. Regex
characters are escaped before insertion into the parser; empty dividers prevent
parsing. Format defaults to `##. Song - Artist`, stripping an optional leading
number and optional period followed by whitespace, then trimming fields. Plain
`Song - Artist` and `Artist - Song` preserve names beginning with numbers. All
formats display the selected divider in each title. Source text, divider, and format are retained
across mode switches. Source or divider edits count as unsaved changes. Each
nonblank line is parsed immediately when text, divider, or format changes,
splitting at the first exact occurrence of the divider. Unicode and other
punctuation in names are preserved. Changes replace all rows, including row
edits. The textarea has a line-number gutter that includes blank lines, scrolls
with the text, and is excluded from copying and assistive technology. Lines
scroll horizontally rather than wrapping. Focusing the textarea thickens the
border around the whole box, including its gutter. Valid lines render editable
artist/song/type rows underneath the paste box; blank source has no rows. Type
defaults to song and retains the existing chapter behavior. Automatic omits
Remove and Add track; timestamp visibility follows the parser capability, and
all current formats hide timestamps and produce unknown offsets. Invalid lines
show errors with their original line numbers in a keyboard-scrollable list.
Automatic Save is disabled while errors exist or no tracks have parsed.

Manual retains one blank song row for new lists. The untouched row is not an
unsaved change; actions remain available if all rows are removed. Switching to
Manual preserves generated rows. Returning to Automatic compares the rows with
the parsed source result and warns only when changes would be lost, using Keep
editing and Discard changes. Discard regenerates from the retained source text,
divider, and format; Keep editing preserves the Manual draft. Existing
tracklists open without pasted source, so switching to Automatic requires
confirmation before clearing them. Source is local to this modal opening and is
not persisted. Row removal uses the shared Close visual treatment: a square gray
hover background and a thicker cross. Type changes clear text while preserving
time. Column labels appear on the first row and whenever the entry type changes;
consecutive rows of the same type keep accessible labels without repeating them
visually. Matching rows have a 4px vertical gap; type changes retain a 20px gap.
Row numbers align vertically with the first input, and the remove column sits
near the container’s right edge. Song artist/title and chapter title must be
nonblank. Timestamps accept m:ss or h:mm:ss, with an “optional” placeholder in
empty fields and `m:ss or h:mm:ss` guidance above the rows. Blank means unknown;
0:00 is the start. Known times need not increase or fit within Show duration.
Rows retain their order; no reordering controls are provided. All rows may be
removed. Save trims text and returns the draft to Edit Show; only the parent
Save persists it. Both dialogs use the existing dirty-discard behavior, with the
parent inert while covered and focus restored to the tracklist action on return.
Rows stack on phones, and the modal remains scrollable by keyboard.

### Optional form navigation and helpers

`FormModal` accepts optional `headerContent`, `secondaryAction`,
`navigationAction`, `previousNavigationAction`, and `onSubmitted`. Header
content sits beside Close and wraps on narrow screens. A secondary action
replaces Cancel using its borderless style and a 42px minimum target. Navigation
renders an accessible arrow beside the panel on wide desktops and below the
scrolling panel on smaller viewports; it remains inside the dialog focus
boundary.

Both optional actions use the same dirty-change confirmation as dismissal. Keep
editing restores focus to the initiating action; Discard runs that action.
Submission disables navigation, secondary actions, and dismissal. `onSubmitted`
replaces automatic closure after a successful mutation so a caller can advance;
the caller owns follow-up reload errors after the committed save. Existing
callers still close automatically.

`SearchableMultiSelect` and `TagsInput` accept optional `helper` content below
the control, with 12px text, wrapping, and accessible descriptions. Additional
tag guidance preserves loading and unknown-tag feedback. Search/Tab instructions
are omitted from all modal pickers. DJ search spacing stays unchanged when no
optional helper is supplied.

The test-only shared-modal fixture exercises these extensions before the import
form is wired. It bundles the real components and is intercepted by Playwright;
no fixture route is registered in the application.

### Changed Mixcloud data review

The Mixcloud toolbar places `data changed` before `ready for import` and
`needs review`, with a yellow count badge and black text. Its queue contains
only Show-linked source rows with `data_changed = true`, in ID order and
independent of table search. It shares queue position persistence,
previous/next, back-to-start, dirty-discard protection, and launcher focus
restoration.

`Review changed data` reuses the import form with latest source suggestions and
the linked Show’s current Special. It omits the import-exclusion checkbox.
`Save changes` updates the existing Show, clears the flag, and advances the
queue after success. Cancel/Next leave the flag pending. Pending mutations
disable actions and dismissal. There is no action to clear the flag without
saving.

The modal reads “This show has been updated on mixcloud. Clicking save updates
the show in ODR's archive”. Description and tracklist are preserved. Errors
retain the draft; stale source conflicts require reloading the page. Review
performs no provider writes and offers no historical or field-level diff.

Opening Edit Show checks for pending changes on its linked Mixcloud record. When
changes are pending, `Review Mixcloud changes` opens the review over the editor.
Saving the review updates untouched fields in the underlying draft and preserves
the editor's unsaved field changes. The reviewed Show becomes the baseline for
the next save.

### Single-show Mixcloud import form

`ImportShowModal` reuses shared Show title/date, relationship, and duration
controls and `useShowFormState`/`buildShowFormRequest`. Editable order is title,
date, DJs, tags, duration. Source URL and image variants enter the complete
create-show payload without extra editable controls. Missing required images
produce the existing validation feedback.

When the source date was not parsed from the title (including an upload-date
fallback), show the red helper “Unable to parse date automatically” beneath the
date input, with the input border and its text in the same red as the DJ
warning. A valid manual date entry clears this warning and red styling; clearing
the field restores it. An upload-date fallback still warns before manual
correction. This source warning does not block import.

The dashed MIXCLOUD DATA section starts collapsed with labeled name and created
rows. Created uses UTC formatted like “May 5, 2023 6:20 pm”. A right-side
keyboard-accessible 24px triangle SVG reveals url, duration, and
mixcloud_tag_json. Each source starts collapsed. Hover or keyboard focus expands
its control leftward to show “More” or “Less” beside the triangle. Missing/empty
values show muted `-`. All desktop source rows share the same label-column
width; phone labels stack and long values wrap.

Initial resolution selects unique exact DJ names ignoring case and surrounding
whitespace, and canonical tag titles from source keys. Unmatched DJ names appear
in red in the selector helper, turning gray when a Special is selected. The
import modal omits the grouped DJs/Special guidance and search/Tab instructions
for DJs, Special, and tags, while retaining warnings, loading feedback, and
unknown-tag creation guidance. Matched Mixcloud keys use the database tag title
exactly and its colored chip. Unresolved keys use their original `mixcloud_tags`
source names lowercased without slug conversion. Existing title matches reuse
the canonical name and color. Uploaded Mixcloud shows also start with lowercase
source tag names. Manually entered titles retain their casing. Remaining new
names use the existing red unknown-tag chips and creation caption, and Save
creates them through ordinary Show creation. Missing source names block Save
with refresh guidance rather than creating tags from keys. Opening selections
update the baseline without resetting typed metadata or tag drafts. Save waits
for both resolution and tag options; Retry preserves edits. Source changes
remount the keyed form, resetting selectors, errors, helpers, and baseline while
ignoring stale requests.

The submit button reads “Import”, changing to “Importing…” while submitting. A
ready source can be imported without editing its opening values. Import opts
into `allowUnchangedSubmit`; opening values still count as clean for dismissal.
The form calls the ordinary creation loader with `mixcloud_import_id` and
reports successful 201 or already-imported 200 results to its caller. Category
launchers open the corresponding pending queue. Pending Mixcloud table rows also
expose an Import action, opening the same import modal with only that row in the
session. Imported rows have no Import button. Row actions are disabled during
source refresh; successful imports use the same feedback and table/count reload.

### Message modal contract

Supply `title`, `message`, and `onDismiss`. Each action supplies `label`,
`onClick`, and an optional `disabled` state. `primaryAction`, `secondaryAction`,
and `additionalActions` are optional. Omit actions for a message dismissed only
through its top-right X, backdrop, or Escape. Choose `initialFocus` as `primary`
or `secondary`; the default is primary, with fallback to an enabled action or
the panel. Choose `role="alertdialog"` for a discard warning; ordinary messages
default to `dialog`.

The caller owns whether the message is mounted, the effect of each action, and
restoring focus after dismissal. It must make the underlying form inert when
layering a message above it. `FormModal` already does this for discard
confirmation. Do not add static-container click handlers with accessibility lint
suppressions: the current backdrops use native buttons outside the panels,
excluded from Tab order, alongside Escape handling.

## Interaction decisions to preserve

The shared resource toolbar stays sticky below the fixed management header while
DJ and Show tables/grids and Tags tables/grids scroll underneath. Its gray
background and solid bottom border appear only when it sticks. The header height
and sticky offset share a whole-pixel CSS variable to avoid a gap. Its stacking
order keeps controls above scrolling content. Search can shrink to fit narrow
screens. All resource table headers stay below the toolbar during page
scrolling, remain aligned during horizontal scrolling, and stop at the table
bottom. The Actions column stays pinned above the other columns at the header
intersection.

Form dialogs sit above the management header and toolbar. Discard confirmations
and image crop dialogs sit above the form so toolbar controls cannot intercept
dialog actions.

Cancel, Close, Escape, and the form backdrop share one dismissal path. Escape
also follows this path when a tag or DJ search dropdown is open. Clean forms
close immediately. Dirty forms show “Discard unsaved changes?” with “Keep
editing” initially focused and “Discard changes” as the primary action. Escape
and the confirmation backdrop keep editing. Preserve values and restore focus to
the initiating control, or the form panel if necessary.

Dirty state means current values differ from opening values; reverting values
clears it. Count tag drafts, tag/relationship membership, accepted image
changes, and image removal. Exclude loading, errors, and selector search text.
Successful submission closes directly, while failed submission retains values.
Block dismissal during submission and while the separate DJ crop dialog covers
the parent. Preserve the crop dialog's own interaction behavior.

DJ create/edit and Show create use the same `TagsInput` and loading hook. Keep
the box and helper together in a vertical flex stack with an explicit gap. Typed
text and gray completion flow together on one baseline, synchronized with input
scrolling. Do not position completion with character-count offsets or different
text metrics. Preserve keyboard acceptance and chip removal behavior. Commit
drafts before chip-removal clicks so stale blur callbacks cannot restore removed
tags. When focus moves to Submit/Save or a modal dismissal action, leave the
draft in place; request builders and dirty-state checks include it, and
converting it into chips could move the button during the click.

Show duration uses the same text input and clock syntax as tracklist timestamps:
m:ss or h:mm:ss. Edit Show and Mixcloud import prefill clock values and convert
them to positive integer seconds for the existing API (maximum 2,147,483,647).
The placeholder shows “m:ss or h:mm:ss”; empty values have no helper text. Valid
values show a live hours, minutes, and seconds breakdown, omitting zero-valued
units and using singular labels for 1. Invalid values show validation feedback.
Read-only duration displays retain their clock format.

## Design ideas and review boundaries

The reviewed work implemented common typography, spacing and controls; compact
tag helper spacing; desktop top alignment; phone stacking; and clock-format Show
duration. These are defaults for future resource modals.

One suggested refinement remains unimplemented: clearer visual emphasis for a
message modal's primary action. Propose the concrete styling before implementing
it; keep it consistent with the bordered form actions and choose initial focus
according to the safest action for that message.

Tag editing opens from the Tags table in a prefilled `EditTagModal`. Title,
required hex color, Mixcloud key, and optional HTTP(S) URL are editable. The
shared `LabeledFormControl` supports trailing content for the live Tag chip
beside the color input; no visible preview label is shown. Invalid colors
replace the chip with guidance. Helper text and the review note have no trailing
periods. The shared shell's optional action helper explains that saving marks
the tag reviewed. There is no reviewed checkbox. Dirty comparison uses opening
values; failed saves retain edits, successful local saves close and reload Tags.
Partial Mixcloud rename failures cover the form with a recovery message dialog,
keeping the submitted metadata fixed. It initially focuses Cancel and offers
Retry, Rename anyway, and failed Show URLs. Retry uses the latest signed token;
Rename anyway submits the original edit without another provider request.
Rate-limit countdowns disable Retry while keeping Rename anyway available.
Pending recovery requests disable actions and dismissal. Errors retain the
recovery state; cancelling closes the edit without a local save and does not
undo successful remote changes. `TagSyncFailures` shares the failure copy, URL
list, and countdown presentation with tag deletion. The loader validates both
saved and partial responses; Tags refreshes only after a saved result. Returning
to DJs or Shows reloads their tag dictionary through their normal loaders. The
Tags toolbar’s “+ tag” action opens onboarding with the same metadata fields,
native color picker, and live chip. Title and color are required; color starts
at `#cccccc`. Optional blank metadata is omitted from creation requests. New
tags are reviewed; existing titles reuse their current tag without changing its
metadata. Success closes and refreshes Tags, clearing the search so the tag can
be found. Failed submissions retain values; dirty dismissal requires
confirmation. Merging remains outside this workflow; the grid behavior is
described below.

### Inline Tag review

The Tags table reviewed cell shows its saved boolean and a “Review” button.
Reviewed tags use a dashed border and transparent background, including on
hover; unreviewed tags keep the solid border and white background. Review
replaces the cell contents with “reviewed?” and matching square check and cross
buttons, both 28px high. The cell reserves the full prompt width in its resting
state so opening Review does not resize the column. The check immediately saves
`true`; the cross immediately saves `false`. Both use the keyed
`edit_type: "review"` request and preserve metadata. Escape from either action
dismisses the prompt without saving. Opening focuses the check; completion or
dismissal returns focus to Review. Saving disables both answers and prevents
duplicate requests. Failures retain the prompt with an actionable inline error;
either answer can be retried. Successful responses update only the row's
reviewed state, retaining search and sort. The existing full editor continues to
mark metadata saves reviewed.

Shows tables include a sortable, searchable description column after title;
missing descriptions display `-`. Show cards display nonempty descriptions as
plain text with preserved line breaks and omit missing descriptions.

Blocking form, message, and image crop dialogs lock document scrolling until the
last open dialog closes. Modal content remains scrollable; nested dialogs retain
the lock. Success toasts remain non-blocking.

## Verification and delivery

Use the selected [development mode](DEVELOPMENT.md#development-modes) for review
gates. Apply [TypeScript conventions](TYPESCRIPT.md) to UI code and
[API conventions](api-routes.md) when changing API behavior.

For layout, styling, or interaction changes, use `agent-browser` against the
authenticated local stack before handoff. This is a required acceptance check.
Inspect affected create/edit views at desktop and phone widths; 390px and 320px
have been used for phone checks. Wait for rendering and fonts to settle.
Exercise changed controls, keyboard focus, scrolling, and layered dialogs where
relevant. Capture and inspect screenshots; report any runtime blocker
explicitly.

Start the [local stack](DEVELOPMENT.md#local-environment-and-startup), then:

```sh
agent-browser --session admin-ui-verify open http://localhost:43827/#djs
agent-browser --session admin-ui-verify wait 500
agent-browser --session admin-ui-verify snapshot -i
agent-browser --session admin-ui-verify screenshot /tmp/admin-djs.png
```

Use `#shows`, `#tags`, or `#mixcloud` as applicable. Sign in using the centered
email/password form first. Provision the initial admin using the development
runbook; never store credentials in a URL. The session socket is outside the
workspace sandbox; request elevated permission when necessary.

Run formatting, lint, TypeScript checks, and the smallest relevant tests. The
modal interaction suite is `integration-tests/modal-cancellation.spec.ts`; it
covers dismissal, crop layering, tag loading and alignment, and seconds input
validation. Use mocked mutations or the
[`isolated database runbook`](DATABASE_E2E_TESTING.md) to avoid writing test
records to the normal archive dataset.

### Resource view width and alignment

Resource titles, toolbars, tables, and grids share the same horizontal bounds.
Search starts at the title and data's left edge; the action group ends at their
right edge. Desktop views start 40px beyond the floating sidebar's right edge
and end 40px from the viewport's right edge. Below the existing sidebar
breakpoint, all resource content uses 20px viewport gutters. Tables scroll
horizontally within these bounds, keeping Edit sticky; grids retain 16rem
preferred columns that can shrink on narrow screens. At 450px and below, search
fills its own row and actions align right below it. Sticky toolbar backgrounds
cover the resource body width. When stuck, the toolbar adds 16px internal
horizontal padding, reduced to 12px at 450px and below, around search and
actions.

Verify alignment, horizontal scrolling, grid columns, and sticky controls with
`integration-tests/resource-layout.spec.ts` and agent-browser at desktop,
tablet, and phone widths. The layout suite mocks resource reads and writes no
archive records.

### Tag deletion confirmation

Tags offer a square Delete button with red text and border beside Edit in the
sticky Actions column. Shows and DJs retain their existing actions. Deleting
opens a message dialog with the tag title, permanent-deletion explanation, and
separate affected Shows/DJs lists with counts, titles, and IDs. DJs identify
direct, inherited, or combined assignments. Long lists scroll independently;
empty lists are explicit. Loading impact disables Delete; failures offer Retry.

Cancel receives initial focus. Escape, Cancel, and backdrop dismissal restore
focus to the opener while idle. Pending deletion disables both actions and
blocks dismissal and duplicate submission. Failures retain the dialog with
server/HTTP detail. Success removes the row without resetting search or sort and
focuses search. The underlying resource view is inert while the dialog is open.
The message shell supports optional content, destructive action styling, and
opt-in opener focus restoration; existing callers retain their defaults.

### Browser titles and resource subtitles

Browser titles use `<Page> | ODR Admin`, including Sign in and Change password.
`ResourceView` accepts an optional subtitle rendered by shared
`ResourceSubtitle`. Mixcloud Import shows the last successful refresh in the
browser's local time, with loading, unavailable, and not-yet-recorded states.

### Mixcloud table

The sidebar entry follows Tags and opens `#mixcloud`, with lowercase “mixcloud”
and “import” on two lines. The page heading is “Mixcloud Import.” This read-only
view uses the shared resource layout, sticky search toolbar, sortable table,
loading/retry, empty, and no-results states. Its twenty-two columns are ID, Key,
url, name, created_time, derived_title, derived_date, decoded_djs,
parser_version, parser_key, date_source, image_small, image_large,
mixcloud_tag_json, duration, show_id, imported_at, data_changed, show name, djs,
dj names, and tags. URL and image URL fields display source text; image URLs are
clickable and open their image in a new tab. Duration is the stored Mixcloud
duration, including for pending rows. `mixcloud_tag_json` displays source
key/name/URL objects and supports search and sorting. Source keys are separate
from the archive tag IDs in `tags`. The read-only `data_changed` column displays
`true` or `false`, participates in search, and sorts false before true in
ascending order. Readiness controls open pending import queues for ready and
review categories. Search covers all displayed parser fields, including raw ISO
and formatted UTC derived dates. Parser dates sort chronologically and versions
sort numerically; missing values sort first ascending. Extracted DJ names
display comma-separated, with muted `-` for missing or empty arrays; version
zero displays as `0`. These suggestions are read-only and separate from linked
archive Show/DJ values. Refresh populates parser suggestions and clears stale
results on parse failure. Search covers all displayed fields; sorting defaults
to ID ascending. Timestamps use UTC, durations use HH:MM:SS, arrays display
comma-separated values, and missing values show muted “None.” Unimported records
remain visible. There are no Edit import actions or view toggles. Readiness
buttons open the pending import queue. An enabled “Refresh Mixcloud” button uses
the shared toolbar action position and styling beside search. It calls the
refresh route, disables itself with “Refreshing Mixcloud…” while refreshing and
reloading the table, and preserves search and sort. Inline status/error messages
appear below the toolbar. Refresh failures retain existing rows and allow
another button click to retry; errors include human-readable server feedback
rather than raw internal errors. A reload failure after a successful refresh is
identified separately. Shared toolbar creation controls and table Edit controls
are optional; existing resources continue supplying them.

`ResourceView` accepts an optional `banner` React node below its toolbar and
above its results or empty state. The shared wrapper spans the resource width,
uses a square black border and white background, and wraps long content.

### Mixcloud readiness controls

The full-width banner below search lists “Missing DJs: Name, Name” from the
status endpoint across all pending imports, independent of table search. Hide it
when no names are missing or status is unavailable; the existing status retry
and refresh actions reload it.

The Mixcloud toolbar places “ready for import” and “needs review” immediately
before “Refresh Mixcloud”. Nonzero counts appear in square badges: green for
“ready for import” and red for “needs review”, with a 1px black outline and
white text, aligned to the right. Zero counts show no badge and disable the
corresponding button with gray text, border, and background. Hovering “needs
review” shows a native tooltip explaining that these shows could not be
automatically parsed or their DJs have not been onboarded yet. “ready for
import” has a native tooltip explaining that parsing and DJ onboarding are
complete and the shows are ready to review and import. “Refresh Mixcloud” has a
native tooltip explaining that it fetches the latest shows and updates their
import status. The shared toolbar accepts an optional `createTitle` for this
action tooltip. Counts load from `/api/admin/mixcloud-import/status` on page
load and after refresh or import. Loading hides badges and disables the
controls; status failures show retry feedback. Each category button opens Import
Show with all pending category rows in ascending ID order, independent of table
search and sort. Imported rows are excluded. A category with no pending rows
shows a brief message dialog. The buttons use dialog-launch semantics rather
than toggles.

Remaining count includes current and skipped pending rows. Save decreases it;
Next Show advances without writes or count changes. The title displays the
current position/total in regular weight beside “Import Show”. A “Back to start”
header button rests as a borderless 24px restart SVG, with the same 1.5px stroke
as the close icon, increasing to 2.5px on hover. Hover or keyboard focus expands
it left with a square outline and “Back to start” followed by the restart icon;
its full area is clickable. It returns to the first pending show, using the same
dirty-edit confirmation as other navigation. Each category independently
remembers the current source ID in browser preferences, including after
dismissal, navigation away, and page reload. Reopening resumes that pending
source; if it is gone, use the next higher pending ID or the first pending row.
Previous can revisit skipped rows. Reaching the end resets that category to the
beginning for its next opening. Single-row imports do not change category
progress. Cancel closes the import session without importing or advancing.
Cancel and navigation guard dirty edits using the shared confirmation.
Successful 201 and already-imported 200 responses advance, and the last session
item closes automatically. Closing restores focus to the launching category
button after the background becomes interactive. The resource view is inert
while a dialog is open, and Refresh Mixcloud is disabled.

After Save, local tracking and counts update before list/status reloads. Reload
failures appear separately with Reload import list, preserving the committed
import and advancing the queue. Obsolete overlapping reload responses are
ignored. Table search and sort are retained throughout.

`integration-tests/mixcloud-import-queue.spec.ts` mocks API reads and mutations
and covers both categories, order, exclusions, count semantics, skipped-row
reopening, empty/final closure, dirty dismissal/navigation, focus,
pending/failure and retry behavior, post-commit reload failure, overlapping
reloads, and phone action reachability. Visual acceptance follows the checks
above.

### Show tracklist count

The Shows table includes a sortable tracklist column showing the number of track
entries, excluding chapters. An empty list displays `—`; a list containing only
chapters displays `0`. Tracklists can be edited through Edit Show as described
in [Tracklist editing](#tracklist-editing). Mixcloud synchronization remains
deferred.

### Show Specials

The Shows table displays a sortable Special column beside DJs, using the Special
title or the shared missing-value treatment. Search includes both Special title
and ID. A Show can have DJs, a Special, or both; multiple DJs remain supported.
Special-only table rows display an empty DJ relationship. Grid cards show
`Special: {name}` instead of `No DJs` when assigned to a Special. The shared
show forms allow selecting one Special or clearing the assignment. Edits that
omit `special_id` preserve stored assignments.

### Show image URL variants

Show create/edit modals require separate “small image URL” and “large image URL”
HTTP(S) fields, using the shared labeled controls and responsive form layout.
Editing prefills both stored URLs; each participates in draft comparison and
failed-save retention. Empty or invalid image URLs prevent submission. The Shows
table exposes Mixcloud image URLs with clickable `mixcloud_image_small` and
`mixcloud_image_large` columns, each searchable and independently sortable. Grid
cards use the API’s `image` value, derived from `mixcloud_image_large`. The
Mixcloud image columns sit immediately before URL. Shows have no local binary
image columns or stored-image links; DJs retain their stored image variants.

### Import success toast

Mixcloud imports display a reusable `ToastModal` after a successful save. It
shows “Successfully added show.”, the saved show title and comma-separated DJ
names, and saved colored tag chips at the top left. A vertical flex column uses
an 8px gap between the heading, show details, and tags. The toast sits outside
the queue so it survives the final item closing. Each success resets its timer.
The white box uses black text and a 1px black border, with message and right
close button in a flex row. It begins fading after four seconds and dismisses
250ms later. Hovering pauses the timer and keeps the toast visible; leaving
resumes the remaining time. Reduced motion removes the transition. It announces
status without moving focus, and its close button dismisses immediately. Failed
saves show no success toast.

The source section omits id, key, and show_id. HTTP(S) source URLs are clickable
and open in a new tab; missing URLs keep the existing `-` feedback.

The Mixcloud database table uses one `mixcloud_tag_json` column, displaying the
original key/name/URL JSON from the `mixcloud_tags` API field. Names preserve
source case. The column participates in shared search and sorting; absent source
tag data displays `-`, and an empty array displays `[]`.

Mixcloud import navigation includes a mirrored Previous Show arrow to the left
of the panel, matching Next Show. On smaller screens the arrows sit together
below the scrolling panel. Previous is disabled when no earlier pending session
item exists and uses a gray arrow, border, and background while disabled;
imported items are excluded in both directions. Back navigation uses the same
dirty-change confirmation and submission lock as Next.

The import source panel also shows `mixcloud_tag_json`; the duplicate keys
column is removed from the database table. Selected tags in the shared input
carry `title` and optional `mixcloud_key` / `mixcloud_url`. Chip removal removes
the full object, while draft commits create title-only objects and preserve
metadata on existing selections. DJ and Show requests convert selections to
titles; import Save passes selected new source objects to create-tag.

### DJ relationship picker

Only the Mixcloud import form opts into empty DJ feedback. An empty DJ selection
makes the DJ label, search text, and selector border red, with `aria-invalid` on
the search input. Selecting a DJ restores normal styling; loading does not show
the empty-selection warning.

The shared DJ picker places selected names in square chips inside the search
field, with a separate right-hand x button for each removal. Display names omit
record IDs. Focusing or typing in the field opens a scrolling dropdown of DJ
options. There is no dropdown arrow. The search has a 12px gap from the chips,
gray inline completion, and the same Tab-completion helper as tags. Clicking
anywhere on an option row selects it while keeping search focused; selected DJs
are excluded from suggestions. Arrow keys navigate, Enter selects, and Tab
accepts a prefix completion. Tags and DJs share matching, completion, and option
pointer handling through `shared/modal/autocomplete`. Leaving the control closes
it, and Escape from search triggers the modal’s Close action. The Mixcloud
source name value is bold for easier comparison with the editable title.

DJ chips preserve selection order, including after options reload or a DJ is
removed and selected again. Tags and DJs share `useChipBackspace`: with an empty
search, the first Backspace outlines the last selected chip; the second removes
it. Typing, choosing an option, or removing a chip clears the armed state.

The import form uses the shared content-sized modal panel, matching other forms.
Its height follows content up to the viewport limit, with longer forms scrolling
inside the panel. Ordinary Show create/edit forms keep empty DJ fields neutral.

### Tags grid and inline color editing

Edit Tag shows the gray subtitle “Renaming here will attempt to rename on
mixcloud as well.” beneath its heading, followed inline by “X shows will be
impacted.” The count loads from the tag impact endpoint when opened and includes
all assigned archive Shows. Loading and unavailable feedback replace the count
until it is known; reopening retries failed reads. This advisory count does not
block editing or saving and wraps on phones. Nonempty impact previews also list
Show titles below the subtitle in a keyboard-scrollable view showing at most
five rows. Titles are indented and light gray; linked Shows open their Mixcloud
page in a new tab through a title link with a ↗ arrow. Shows without a Mixcloud
key remain plain text. Long titles truncate visually, with the full title
available on hover and to assistive technology.

Tags uses the same ResourceGrid/card renderer and saved table/grid preference as
Shows and DJs, defaulting to grid. Grid columns have a 32rem minimum,
constrained to the available width; existing resource grid defaults remain
16rem. ResourceGrid accepts an optional numeric minimumColumnWidthRem
(default 16) and builds its responsive column expression internally. Callers
pass widths in rem without constructing CSS strings. Tags and Specials share
ResourceCard, which provides 20px padding, bold titles, and a trailing slot for
horizontal controls. The tag color fills the card. Long names wrap, and the
controls sit below the name on phones.

Each tile contains the tag name and a trailing group with the color picker
followed by the Edit and Delete buttons. Edit opens the metadata modal. Delete
appears next to Edit, uses the table's red text and border, and opens the same
confirmation. The picker previews the color locally and replaces Edit and Delete
with cancel/save icons only when the color differs from the saved value ignoring
hex case. Cancel restores the saved color without a request. Save sends only ID
and color using modify-tag partial_edit, marks reviewed, and updates the
returned tag in place. Controls are disabled during save; failures retain the
preview and show an inline error for retry. Drafts are discarded when switching
views or filtering the card out. The review action is available through the
table view.

### Tags show associations

The Tags table includes a sortable shows column listing every directly
associated Show title alphabetically, separated by commas. Tags without Shows
display `-`. The page loads existing Tags and Shows endpoints together; either
read failing uses the page error/retry state rather than displaying missing
associations.

## Authentication and account management

The unauthenticated shell displays a centered panel using existing modal tokens,
email/password labels, autocomplete, pending controls, and inline errors. The
final visual reference is pending user input. Forced password replacement blocks
the archive shell until the account owner supplies their current and new
password. Everyone can change their own password and sign out.

Only admins see the Users sidebar page. Its account list supports creation, role
changes, administrator password resets, and confirmed deletion. Sortable columns
show password-change requirements, banned status, ban reason, ban expiry in UTC,
and linked Mixcloud name and key. Missing details display `-`; search includes
these account details. Editors retain every archive action. Account forms use
shared modal/focus/dismissal behavior and never redisplay saved passwords.
Failed requests preserve drafts; self-deletion and self-demotion are
unavailable. Verify login, forced change, account management, sign-out, keyboard
focus, and 390px/320px layouts against a disposable database.
`integration-tests/authentication.spec.ts` covers the real cookie/role
lifecycle; existing suites share `auth-fixtures.ts`.

## Original design references

Use these to recover original visual intent when needed; current reviewed
behavior in this guide takes precedence over old screenshot measurements. Figma
access is not required to use the established local components.

- [DJ table, node 174:762](https://www.figma.com/design/BzM2IkYW1taFeepxrz8ue0/Other-Desert-Radio?node-id=174-762)
- [DJ onboarding, node 207:1052](https://www.figma.com/design/BzM2IkYW1taFeepxrz8ue0/Other-Desert-Radio?node-id=207-1052)
- [Tags, node 205:890](https://www.figma.com/design/BzM2IkYW1taFeepxrz8ue0/Other-Desert-Radio?node-id=205-890)

### Archive publication

Only admins request publication state or see its control at the right of the
management header. The header is 66px tall, leaving 12px above and below its
42px publication control. Reload status uses square corners. Pending changes
show publish changes; a running job shows Publishing… and failed, interrupted,
or unavailable status keeps the publish changes label. Clean state keeps the
control visible with “all changes saved” in local mode or “all changes pushed”
in remote mode, italic gray text, and no border. Local pending status reflects
actual generated-content differences, so branch switches with identical files
and reverted edits keep this clean state. The title and control fit 390px and
320px headers.

The shared message modal confirms pending changes with “Publish latest changes
to github.” in remote mode and names the target branch. Local mode shows the
checkout path and actual branch, with no instruction sentence or origin line.
Publication uses a centered Publish action, a borderless Close action with 2px
vertical padding and a 4px gap underneath, and a top-right X. A previous
successful result is hidden when new changes are pending. Close receives initial
focus; Escape, backdrop, and Close restore focus to the opener. The underlying
shell is inert. Closing never cancels a server job. The publication panel is up
to 864px wide with 16px viewport margins. Progress shows the current stage;
Publication log uses regular font weight and is collapsed by default and expands
through a keyboard-accessible disclosure. Expanded logs scroll independently and
update live; truncated history is explicit. Retained retry attempts appear
oldest first with a blank line between attempts, including after reopening or
refreshing. Failures preserve feedback and require an explicit retry action. In
both modes, opening the confirmation prepares a simple Pending changes summary
before enabling Publish. Match the Mixcloud data box: a dashed border with a
centered, regular-weight uppercase helper-size label set into its top edge. Use
a two-column grid with Tags, Shows, DJs, and Specials in the leading column. The
second column lists nonempty added, changed, and removed name lists, one per
line. The action word is bold, followed by comma-separated names, for example
“changed ambient, jazz”. Omit counts, plus signs, parentheses, and unchanged
resource groups. Keep the two columns at phone widths and wrap long names within
the second column. Show “No changes to publish.” when empty. Show loading while
the summary request runs and a Refresh preview action on failure or stale
confirmation. Local mode compares current generated checkout files and writes
the reviewed snapshot after confirmation.

The authenticated fetch stream refreshes durable status and logs on reconnect;
page refresh and reopening observe the existing job without starting another.
Completion leaves an open modal visible. Its message reads “Last published” with
the successful job’s completion month, day, and time in the browser’s local time
zone. Local success means files were written to the checkout. Remote success
means the archive reached GitHub; deployment can still be running.
`integration-tests/publication-ui.spec.ts` mocks mutations and covers
confirmation, progress, closure/reopening, refresh, retry, editor isolation, and
phone widths.

### Shared file selection

DJ images and new-show MP3 selection use `FileDropzone` from `shared/modal`. Its
optional `style` prop accepts `square` or `horizontal`; omitting it preserves
the DJ layout. Image validation, selection, and square cropping live in shared
`ImageDropzone`, `useImageSelection`, and `ImageCropModal`. Callers supply field
IDs and names; the crop modal uses unique accessible IDs. Image previews have a
small inset from the drop-target border. Crops produce 1200 × 1200 WebP. New
shows use the default left-aligned MP3 dropzone after the image, with the same
minimum control height, filename, byte size, replacement through the picker/drop
area, and removal. Image and MP3 removal controls align with the left edge of
their drop targets, in the desktop control column and the stacked mobile column.
Selected audio counts as an unsaved change. Selection requires one nonempty
`.mp3` file, up to 4 billion bytes; the server uses `music-metadata` to check
for MPEG Layer III audio. Audio has no image preview or cropping. Submission
uses Upload to Mixcloud / Uploading… and locks the form while pending. Upload
failures retain the draft; uncertain outcomes ask the user to check Mixcloud
before retrying.

Confirmed upload transitions to Show Uploaded to Mixcloud while preparing
metadata. Its message is black; failures show one light gray message with HTTP
status. A top-right X and centered text-only Close dismiss it. Closing before
metadata returns prevents the automatic archive save.

Successful preparation automatically calls the existing idempotent save endpoint
using the recorded archive title, description, show date, DJ/Special
assignments, and tracklist. Provider duration, URLs, images, and tags come from
the validated snapshot. The read-only Show Imported confirmation remains open
after saving, with only Close and the top-right X. It displays the saved archive
title and show date, fetched description, tags, and provider tracklist as
label/value rows, plus archive DJ/Special assignments as blocks. The main rows
omit the provider publication timestamp; source creation time remains in
MIXCLOUD DATA. Tags resolve from archive IDs to canonical names and colored
chips. Empty descriptions and unassigned Specials are omitted; missing names
fall back to IDs. MIXCLOUD DATA appears first and reuses the import modal's
source component, including More/Less expansion and consistent desktop label
columns. Its collapsed view shows name and created; expanded rows show URL,
duration, and raw tags. Duration and cover remain in the main rows below it. The
subtitle reads “Successfully fetched from Mixcloud. Any edits that need to occur
should be done the normal way (through edit on the show page)”. There are no
editable controls or unsaved-edit confirmation. A pending automatic save blocks
dismissal; failures keep the fetched data and error visible with guidance to
resume from Unprocessed Shows. A successful save refreshes Shows and removes the
pending upload without replacing the confirmation. Resource reload errors remain
separate from saved success and offer Reload lists after dismissal. Normal Show
editing keeps its existing endpoint and sync behavior.

Shows exposes an unprocessed shows button only when its count is positive, to
the left of grid/table, using the shared red-count button. Its list shows each
title, date, and provider key link in a 960px-wide modal, constrained by the
viewport. Details sit on the left with Refetch and Remove actions on the right,
wrapping on phones. There is no Refresh action; a top-right X receives initial
focus. Opening the modal and reloading the page reload the list, and local
imports and removals update it immediately. Other sessions do not push live
updates. Remove requires confirmation, with Cancel focused initially and
dismissal disabled during removal. Failures remain in that confirmation for
retry. Removal deletes only the pending database record and leaves Mixcloud
unchanged. Refetch resumes preparation and automatic save without uploading
again. Closing or reloading preserves failed or unfinished uploads. The Shows
sidebar link displays the pending count using the Import badge style, hidden
when zero or unavailable. Queue loading errors use the ResourceView banner with
one retry action and do not block the Shows list.

Keep the underlying Shows view inert throughout upload, preparation, and
confirmation. Close restores focus to the original control, falling back to
Search Shows when the unprocessed button disappears after saving.

`integration-tests/uploaded-show.spec.ts` mocks every API/provider interaction
and covers desktop, 390px, and 320px layouts; automatic saves, read-only
provider data, assignment labels, save locks, recoverable failures, obsolete
preparation, removal confirmation, resource reload failures, focus restoration,
and edit regression. Visual acceptance uses browser screenshots and
agent-browser; no live upload is needed.

### Show deletion

Shows table and grid expose Delete beside Edit. The shared alert dialog names
the Show. A separate gray note explains permanent loss of archive edits and
DJ/tag links, unchanged Mixcloud content, and return to the usual import review.
Retained sources return to ready for import or needs review under the existing
classifier. Cancel receives initial focus; Cancel, Escape, and backdrop restore
focus to the opener. While deleting, actions and dismissal are locked. Errors
retain the dialog for retry. Success removes the Show locally and refreshes
lists; reload failures remain separate from committed deletion. Completed upload
tracking is removed to avoid reopening Pending uploads. Shows without retained
sources require a Mixcloud refresh to appear in the import table. Publication
continues through the ordinary explicit publish flow.

### DJ deletion

DJs table and grid expose Delete beside Edit, using the shared confirmation and
success toast. Each opening fetches linked Show titles as a scrolling, read-only
list. Delete has gray text and border and is disabled while loading, after
preview failure, or while any Shows remain linked. Users edit or delete Shows
separately, then close and reopen the confirmation. A concurrent link conflict
refreshes the blocking list. Cancel receives focus, pending deletion locks
dismissal, and errors allow retry. Success removes the DJ locally and announces
their name; list refresh failures remain separate from deletion.

### Specials management

Specials appears after Tags in navigation for admins and editors. The table
shows ID, name, and all associated Show titles alphabetically, or `-`. Search
matches Special names and Show titles. Table/grid selection persists
independently; the default is grid. Grid cards show only the name and actions,
without tag colors or Show metadata. Both views expose Edit and Delete controls.
Edit opens the shared form shell with the current name; blank names are
rejected, failed saves retain the draft, and successful saves preserve search
and sort. Membership is edited through Shows.

Show create/edit, upload, uploaded-show review, and Mixcloud import offer a
single searchable Special selection with chip removal. Shows require at least
one DJ or a Special; both are allowed. Edit Show, upload, uploaded-show review,
and import group DJs and Special inside a gray border, without a divider; Tags
stays outside. Guidance appears at the top of the group. Unmatched DJ names turn
gray when a Special is selected. Unmatched source DJ names do not prevent saving
with a Special. Clearing an assignment sends an explicit null. Selected
relationships must exist; failed Special loads offer Retry.

Import Show offers compact, content-width + Add buttons to the right of the DJ
and Special selectors in flex rows, with accessible resource-specific labels.
They open the existing onboarding dialogs over an inert import form, preserving
its draft. Successful creation selects the new resource; DJs retain existing
selections and Special replaces the current selection. Created resources persist
even if the import is canceled. Users table actions (Reset password, Edit,
Delete) stack vertically.

Create special uses the shared form shell with one required name field.
Whitespace-only names cannot be submitted. Creation assigns no Shows. Delete
follows the DJ confirmation pattern: load current associated Shows, disable
deletion until none remain, retain retryable errors, and reload the blocking
list after an association conflict. Shows must be unlinked separately; the modal
never changes associations. Successful deletion removes the row and announces
the name. Browser coverage lives in `integration-tests/specials.spec.ts` at
desktop, 390px, and 320px.

DJ create/edit forms include an optional alternate title immediately after the
main title. It is search-only metadata: DJ resource search and Show DJ pickers
match it, while cards, table cells and picker labels display the main title.

### Mixcloud import exclusion

The Mixcloud table includes sortable “Excluded from import”. Its Import action
remains available on excluded pending rows. The import modal places a full-width
“Don't import” checkbox at the bottom of the form, with shared gray subtext:
“Mark this show as one that won't be imported into the archive (this can be
changed later)”. Checking hides the archive fields and changes Import to Save.
Saving excludes and advances without creating a Show. Reopening retains the
checked state; unchecking restores the archive fields and Import action.
Excluded rows leave both queues, counts, and missing-DJ warnings.

### Generated DJ images

DJ onboarding and editing place a square-cornered, single-line **generate
image** button after the image dropzone. It opens **Generate DJ image**, a
client-side p5 preview with Save and Cancel. Regenerate sits below the preview
on the left, uses square corners, and starts a fresh sketch. Generator errors
span the form width. Manual Save attaches a generated image to the draft.
Submitting a valid DJ form without a selected or retained image opens the
generator; its Save then completes the DJ save. Removing an existing image
follows the same rule. Cancel preserves the draft and previous image selection.
Failed saves retain the generator for retry. The underlying form stays inert
while the generator is open.

The sketch lives in its own module and supports setup-only artwork. It produces
400 × 400 images; the preview shrinks to fit the modal. WebP exports use the
ordinary DJ upload flow without cropping. The build splits p5 into lazily loaded
chunks; they load only when the generator opens. Closing or regenerating
disposes the previous sketch. Existing image-less records are unchanged until
saved through the admin forms.
