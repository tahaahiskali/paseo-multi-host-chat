# Multi-Host Chat

Open conversations from several connected Paseo hosts in one desktop window. Each card shows the existing agent's live chat and keeps its host and session identity when the board changes.

![Two connected Paseo hosts with separate drafts and an image attachment in Compact mode](assets/board-active-en.png)

[Watch the board demo with sample conversations](https://github.com/tahaahiskali/paseo-multi-host-chat/releases/download/v0.1.1/board-demo-en.mp4).

## Using the board

Open **Multi-Host Chat** in the sidebar and select **Add chat**. Choose a host, search its existing sessions, and select one. Add up to ten cards. Under **Edit layout**, choose one to five columns, reorder cards, change a session, or hide a card. An offline session keeps its place. **Expand** opens one chat and **Back to board** returns to the grid.

| Mode | Composer |
| --- | --- |
| Compact | A 32 px desktop text box that grows with multiline input. Paste a screenshot to preview and attach it. |
| Focus | Use **Write** on one card to open its full Paseo composer. |
| Full | Use the native Paseo composer on every card, including its model and attachment controls. |

In Compact, Enter sends, Shift+Enter adds a line, and Cmd/Ctrl+Enter queues. Antigravity compact sends use queue delivery so its current turn can finish. Other providers use steer on ordinary Enter. Paseo controls delivery for native composers.

## Data and limits

The board uses Paseo's existing authenticated connection to the host you select. Text and attached files go to that host and the session's configured provider when you send. Device settings store the selected identifiers, columns and mode. Compact drafts stay in memory while the board is mounted. If saved layout data is invalid, **Reset invalid layout** restores the empty board. Native composers and compact composers have separate drafts. Use **Discard draft** in edit mode if you want to hide or reassign a card with an unfinished compact message.

Compact supports wide desktop and web windows. Paste up to four PNG, JPEG, GIF or WebP images per chat, up to 8 MiB per file and 16 MiB across compact drafts. Previews use small thumbnails. Original image data is encoded when you send. In a browser, Compact sending requires HTTPS or localhost. If delivery is uncertain, check the conversation before retrying. Retrying the unchanged draft preserves its original queue or steer mode.

## Installation and development

Requires Paseo 0.20.3 or later on the client and host. Install the release from Git on one daemon accessible to your desktop app.

```sh
paseo plugin add git:tahaahiskali/paseo-multi-host-chat --ref v0.1.1
```

Use Node.js 22.13 or later to run the local checks.

```sh
npm ci --ignore-scripts
npm run check
npm audit
npm pack --dry-run --ignore-scripts
```

The plugin has one client entry. Paseo supplies the React UI, agent connections and settings API. The tests use synthetic sessions and controlled delivery callbacks.

### Browser checks

Set `CHROMIUM_PATH` to a local Chromium executable and run `npm run test:browser`. This test drives the real board components in Chromium with two simulated host connections. It pastes an image, holds a send while changing modes, checks the target and receipt, reloads a saved layout, and counts transcript render notifications during typing with one, six and ten cards.

### Two-host integration check

On Linux or macOS with Chromium and the Paseo 0.20.3 CLI, run `npm run test:hosts`. The check builds the distribution archive and installs its contents on a temporary daemon. A second isolated daemon hosts a session with the same ID. Chromium opens the board with sample session metadata. A test bridge forwards its compact send through the real SDK, then withholds the first receipt. The test retries in the browser and counts matching messages on both daemon timelines. Both providers are Paseo’s built-in synthetic provider. Each daemon uses a separate Unix socket, a temporary data directory and disabled relay.

The browser suite also covers disconnect and reconnect, keyboard composition, draft retention on uncertain delivery, recovery from invalid settings, and editing while a layout save is pending.

### Implementation

The sidebar entry opens `client/board.tsx`. Layout changes use the revision supplied by the device settings API. Host IDs and agent IDs form a pair throughout selection, draft storage and delivery. Each compact composer subscribes to its own draft. An in-flight send or paste retains its lock across composer remounts. Images stay as bounded blobs with small previews and are encoded only for delivery.

The development overrides pin patched dependency families used by the tooling. The running Paseo application supplies its own library versions.

[GitHub Actions](.github/workflows/check.yml) runs the checks on Ubuntu for pushes and pull requests.
