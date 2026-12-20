# Mixcloud outbound edits

Status: planning. Review each PR's plan before implementation.

Archive show edits can send title, tags, description, and tracklist to Mixcloud.
Tag renames and deletions update affected shows. DJ profile edits and tag color
changes stay local.

## PR sequence

1. [Share the encoder and decoder](mixcloud-01-encoder-decoder.md)
2. [Add single-show reads and metadata uploads](mixcloud-02-edit-client.md)
3. [Preview and sync show edits](mixcloud-03-show-edits.md)
4. [Sync tag deletions](mixcloud-04-tag-deletion.md)
5. [Sync tag renames](../archive/mixcloud-05-tag-rename.md) (implemented and
   verified)
6. [Persist pending show updates](../future/mixcloud-pending-updates.md)

## Decisions that apply across PRs

- Show saves are best effort. Keep the archive save if Mixcloud fails and report
  each outcome. Tag deletion tries Mixcloud first and offers **Delete anyway**
  on failure. Tag rename can offer **Rename anyway**.
- The failure dialog lists failed Mixcloud URLs with external-link arrows and
  offers **Retry** while open.
- Refresh compares remote snapshots and flags changes for review. After an
  outbound write, update only fields confirmed by readback in the linked
  `mixcloud_import` row. Preserve existing review flags and let refresh surface
  unrelated changes.
- The Mixcloud title is an alias. The value confirmed in the Mixcloud preview
  wins for the remote title and has no effect on the archive title.
- Keep bulk refresh paginated. Fetch extra metadata on demand for individual
  shows.

## Handoff order

PRs 1 and 2 can be built independently. Keep the refactor in PR 1 and the
provider request contracts in PR 2. PR 3 needs both. PR 4 can start once PR 2
lands, with the shared failure dialog coordinated with PR 3. PR 5 builds on
PR 4.

Each agent owns one linked plan. Review the diff and its focused checks before
moving to the next dependent PR. Bring provider behavior that differs from the
plan back to the planning conversation before building around it.

## Final PR

Build persistent pending show updates after PRs 1–5. Reuse the show preview,
conflict checks, and retry flow from the earlier PRs.

## Product decisions to carry into implementation

| User action           | Archive behavior                                                                                              | Mixcloud behavior                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Save a linked show    | Save the archive draft on final confirmation, even if the outbound attempt fails.                             | Preview and send changed title, tags, description, or tracklist. The title entered in the preview is the remote alias. |
| Save an unlinked show | Keep the normal archive edit flow.                                                                            | Skip the preview and request.                                                                                          |
| Edit a DJ record      | Keep the existing DJ edit flow.                                                                               | Skip outbound writes. A lineup change made in Edit Show can affect the suggested alias.                                |
| Change a tag color    | Keep the existing tag edit flow.                                                                              | Skip outbound writes.                                                                                                  |
| Rename a tag          | Validate the new name, attempt remote updates, then save locally after success or explicit **Rename anyway**. | Replace the tag on linked shows using their current remote tag lists.                                                  |
| Delete a tag          | Show affected shows and DJs, then delete after success or explicit **Delete anyway**.                         | Remove the matching tag from each linked show.                                                                         |

The first sketch shows Edit Show → encoder → review of the outbound edit →
Mixcloud. The second shows a failed-edit dialog with one URL per failed show, an
external-link arrow at the trailing edge of each row, and Retry. Use existing
archive modal components and navigation. A show-save failure needs to say the
archive save succeeded. A tag failure needs to identify the remaining failed
shows and the local action available to the editor. Suggested copy is “Couldn't
save changes to Mixcloud. Retry or edit the show on Mixcloud.”

For PRs 1–5, keep retry available in the active dialog. Persistent recovery and
its Shows page entry point arrive in PR 6. Preserve the draft when navigating
back from the preview or visiting Data Changed. A show or tag change made after
a preview opens must be considered before sending a stale replacement payload.

## Review boundaries

Each PR should demonstrate the behavior its plan owns using the repository's
focused checks. For admin changes, follow the
[Admin UI guide](../../ADMIN_UI_DESIGN.md) for visual verification. Follow the
[API conventions](../../api-routes.md) for authenticated writes and lifecycle
logs. PR 2's provider findings are required input to PRs 3–5. Record gaps in
observed behavior before choosing how to handle them in the UI.
