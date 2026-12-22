# Hunk

Shows [Hunk](https://hunk.dev)'s diff review of a session's working tree in a pane beside the conversation, in Pi Roam.

It is Hunk's own review page, live: the diff follows file changes, you write notes on lines, and agents add theirs.

## Install

You need Pi Roam 1.10 or newer and a Hunk that can be embedded (`HUNK_REVIEW_FRAME_ORIGINS`, not in Hunk 0.26.0 or
older).

```sh
curl -fsSL https://hunk.dev/install.sh | sh       # or: hunk update
pi-roam plugin install npm:pi-roam-hunk
```

Or in Pi Roam: **Plugins → Add plugin**, then `npm:pi-roam-hunk`. Reload the page once after installing.

## Use

Open a session that works in a Git repository, press **+** in its side area and pick **Hunk**. The button above the
review restarts it.

Agents reach the same review with Hunk's own commands, on the plugin's port:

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
- It shows uncommitted changes (`hunk diff`), not a commit or a branch.
- A review runs until you restart it, apply plugins that changed this one, or stop Pi. Its notes end with it.
- macOS and Linux. Windows is not supported yet.

## How it works

The pane asks the plugin's server for a review of the conversation's folder. The server checks that you may use this
device, runs `hunk diff --web --no-open` there (one process per folder) and answers the address Hunk prints. The pane
shows that page in a sandboxed frame. It is on Hunk's origin, so it can't reach Pi's page, sign-in or data.

Two pages must agree to that: the plugin lets Pi's page frame Hunk's origin, and starts Hunk with
`HUNK_REVIEW_FRAME_ORIGINS` naming Pi's. Hunk's daemon reads that at its start, which is why the plugin uses a port of
its own instead of the one your terminal reviews share.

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
