# Changelog

## [0.2.1]

### Fixed

- The agent's answers to your notes show in their threads. Hunk hides agents' notes unless told, and the plugin didn't.

### Changed

- The README installs from GitHub, which works in the Mac app too.

## [0.2.0]

### Added

- The Hunk pane offers to send the notes you wrote there to the session's agent, which can answer in their threads.

### Changed

- Hunk 0.27.0, the stable release, is enough: the beta is no longer needed.
- The README has screenshots and says how to install from npm.

## [0.1.0]

### Added

- A **Hunk** pane in every session: Hunk's live browser review of the working tree the conversation works in.
- The Hunk pane shows a commit, a range or one file, not only uncommitted changes.
- Agents open it with `hunk__show`, and are told to use it when you ask to see a diff or a file. The chat keeps a card
  that opens it again.
- Whole commit hashes show short, in the pane and on the card.
- An old Hunk's message names the version to update to.
- Source files opened from the Files pane or a file link show in Hunk. The built-in viewer stays a choice.
