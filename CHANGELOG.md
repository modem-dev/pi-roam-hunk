# Changelog

## [0.3.0]

### Added

- Notes survive an update or reload of the plugin and a restart of Pi: reviews run on and the plugin finds them again, and
  it still knows which notes you sent. This update itself still ends the reviews that 0.2 started.
- A review nobody opens again ends by itself after 24 hours in which the device was awake. While Pi runs, one with notes
  you haven't sent stays.
- After an update of Hunk, reviews from before it still show with their notes, and the pane says why they can't be sent
  and how to go on.

### Changed

- **Try again** no longer ends a review that still runs. **Restart review** stands beside it for that.
- A Pi that comes back on another port, or an updated Hunk, no longer needs `hunk daemon restart` by hand.
- Two Pis on one Hunk port are told to use a port each.

### Fixed

- **Save** under a note works with the mouse. Only Cmd+Enter or Ctrl+Enter saved before.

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
