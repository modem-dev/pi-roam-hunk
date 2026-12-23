# Changelog

## [Unreleased]

### Added

- The Hunk pane shows a commit, a range or one file, not only uncommitted changes.
- Agents open it with `hunk__show`, and are told to use it when you ask to see a diff or a file. The chat keeps a card
  that opens it again.
- Whole commit hashes show short, in the pane and on the card.
- An old Hunk's message names the version to update to.
- Source files opened from the Files pane or a file link show in Hunk. The built-in viewer stays a choice.

## [0.1.0]

### Added

- A **Hunk** pane in every session: Hunk's live browser review of the working tree the conversation works in.
