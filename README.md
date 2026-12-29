# Hunk

Shows diffs and files in [Hunk](https://hunk.dev), beside the conversation, in Pi Roam.

It is Hunk's own review page, live: the diff follows file changes, you write notes on lines, and agents add theirs.

![A Pi Roam session: the chat, and beside it Hunk with the diff the agent opened and its note on one line](https://raw.githubusercontent.com/modem-dev/pi-roam-hunk/main/docs/diff.png)

## Install

You need Hunk 0.27.0 or newer:

```sh
npm install -g hunkdiff     # or, if you have Hunk already: hunk update
```

You also need Pi Roam 1.10 or newer. Then:

```sh
pi-roam plugin install git:github.com/modem-dev/pi-roam-hunk
```

Or in Pi Roam: **Plugins → Add plugin**, then `git:github.com/modem-dev/pi-roam-hunk`. Reload the page once after
installing or updating.

It is on npm too, as `npm:pi-roam-hunk`, but Pi Roam needs an npm of its own for that, and its Mac app comes without one: it
says "npm isn't available to this Pi". The GitHub address needs none.

## Use

- **Ask the agent**: "show me the diff", "show me the last commit", "open src/app.ts at line 40". It opens Hunk beside
  the chat with its `hunk__show` tool, and the chat keeps a card that opens it again.
- **By hand**: press **+** in the session's side area and pick **Hunk** for the uncommitted changes. The button above the
  review restarts it.
- **Send notes**: write notes on lines in Hunk, and a button above the review offers to send them to the session's agent.
  They arrive as your message, each with its file and lines, and the agent can answer in the note's thread. Each note
  goes once; one you change goes again. Notes stay when you update the plugin or restart Pi.
- **Files**: a source file opened from the Files pane or a file link shows in Hunk. Press **Hunk** below the file to pick
  the built-in viewer instead. Markdown, HTML, SVG and CSV files keep the viewers that draw them.

![Hunk beside the chat with one whole file, opened by the agent](https://raw.githubusercontent.com/modem-dev/pi-roam-hunk/main/docs/file.png)

Agents also reach the same review with Hunk's own commands, on the plugin's port:

```sh
HUNK_MCP_PORT=47658 hunk session comment list --repo .
HUNK_MCP_PORT=47658 hunk session comment add --repo . --file src/app.ts --new-line 12 --summary "Can this be null?"
```

## Settings

None are needed. The plugin looks for `hunk` in the PATH and then where Hunk's installers put it. To name another one or
another port, write `modem.hunk.json` in your Pi's config folder (`~/.config/pi/server/default/` for the default Pi on
macOS and Linux):

```jsonc
{
	"command": "~/bin/hunk", // a path, or a name to look up
	"port": 47658 // the loopback port of this Hunk's daemon; reload the page after a change
}
```

## Limits

- The session must work on the device Pi runs on, and you must look at it on that device: the review loads from
  `127.0.0.1`.
- Notes live in the running review and end with it. A review runs on when the plugin is updated or Pi restarts. It ends
  when you restart it, change the settings below, or restart the device.
- A review nobody opens again after Pi restarted or stopped, or after you turned the plugin off or uninstalled it, ends by
  itself after 24 hours in which the device was awake. While Pi runs, one with notes you haven't sent stays. Until a
  review ends it takes memory, and keeps its port.
- After `hunk update`, a new version may not work with the reviews that already run. Those still show, with their notes,
  but can't send them: press **Copy notes** in the review and paste them in the chat. Opening anything else says so, and
  **Restart review** there ends the old ones.
- Two Pis on one device each need a `port` of their own: Hunk lets one Pi at a time show the reviews on a port.
- Each commit, range or file is a Hunk process of its own. At most eight run at once: one more ends the one opened
  longest ago, with its notes. Uncommitted changes don't count.
- **Send notes** is in the Hunk pane, for notes written there. A file opened in the Files pane has no such button.
- `hunk__show` can't tell the agent that a revision doesn't exist: the pane says so.
- A file on another machine shows as plain text. So does any file for people who may not use this device at Global.
- macOS and Linux. Windows is not supported yet.

## How it works

The pane asks the plugin's server for a review of the conversation's folder. The server checks that you may use this
device, runs `hunk diff`, `hunk show` or `hunk open` with `--web --no-open` there and answers the address Hunk prints. The pane
shows that page in a sandboxed frame. It is on Hunk's origin, so it can't reach Pi's page, sign-in or data.

Two pages must agree to that: the plugin lets Pi's page frame Hunk's origin, and starts Hunk with
`HUNK_REVIEW_FRAME_ORIGINS` naming Pi's. Hunk's daemon reads that at its start, which is why the plugin uses a port of
its own instead of the one your terminal reviews share.

A review outlives the plugin and Pi because a person's note can't be put back into another one. Each runs under a small
shell, with a folder of its own in Pi's data folder that only you can read: its address, the notes already sent, and a
pipe that ends it. The plugin finds its reviews there at its next start and asks Hunk's daemon whether each is still
served. It signals no process by number, so it can't hit another program. When Pi comes back on another port, the plugin
restarts the daemon for that port, and the reviews reconnect with their notes. It leaves a daemon alone that serves
reviews it didn't start.

Pi Roam tells a file viewer a file's path but not its machine. The viewer therefore sends the digest of the text it was
given, and the server opens this device's file only when it holds the same text.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

The browser test packs the plugin, installs it in a test Pi and drives a real Hunk. It is skipped without these:

```sh
HUNK_BIN=/path/to/hunk PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium npm test
```
