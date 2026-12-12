# Multi-Host Chat

Open conversations from several connected Paseo hosts in one desktop window. Organize up to eight named boards, monitor remaining provider usage across hosts, and keep each card bound to its host and session identity when layouts change.

![Two connected Paseo hosts with separate drafts and an image attachment in Compact mode](assets/board-active-en.png)

[Watch the board demo with sample conversations](https://github.com/tahaahiskali/paseo-multi-host-chat/releases/download/v0.1.1/board-demo-en.mp4).

## Using the board

Open **Multi-Host Chat** in the sidebar and select **Add chat**. Choose a host, search its existing sessions, and select one. Add up to ten cards per board. Select **+** in the top bar to create or duplicate up to eight named boards and switch between them in one click. Under **Edit layout**, rename or delete the active board, pick **Grid**, **Tall left**, or **Tall right** (pinning one full-height primary chat alongside stacked peers), keep **Auto** dynamic columns (or lock one to five columns), drag a card header onto another card (or click two cards / **Place here**) to swap positions directly, change a session, or hide a card. Every row fills the full width with no empty grid holes (for example, 3 cards arrange as 2 on top and 1 full-width card below in Grid, or 2 stacked vertically beside 1 full-height card in Tall left / Tall right). An offline session keeps its place. **Expand** opens one chat and **Back to board** returns to the grid.

| Mode | Composer |
| --- | --- |
| Compact | A 32 px desktop text box that grows with multiline input. Paste, drag-and-drop, or pick screenshots to preview and attach them. |
| Focus | Use **Write** on one card to open its full Paseo composer. |
| Full | Use the native Paseo composer on every card, including its model and attachment controls. |

In Compact, Enter sends with steer, Shift+Enter adds a line, and Cmd/Ctrl+Enter (or the **Q** button) queues uniformly across every provider; Paseo handles active-turn steering or interruption per provider. Press **ArrowUp** / **ArrowDown** on the first or last line to cycle through previous prompts (combining messages sent from the board with recent conversation history) while preserving any unsent draft. While an agent is running, press **Esc** inside its card (or click **■**) to stop the active turn without affecting peer cards; on Paseo 0.20.3 this uses the public session reload API to interrupt the turn while preserving the transcript and holding queued messages. Image-bearing compact sends use queue delivery so Paseo persists uploaded image attachments into chat timeline bubbles (dispatching immediately when idle). When messages are waiting in Paseo's daemon queue, a live **Queued** tray appears above the compact input with **Now** (steer) and **×** (restore to an empty draft) actions. Restored files retain their host attachment references. Finish or discard the current draft before withdrawing another message. Use **A−** and **A+** in the toolbar to scale board and chat text between 80% and 150%. Paseo controls delivery for native composers.

### Multi-host provider usage and themes

- **Usage across hosts:** The board queries each online host's `providers.listUsage()` and `providers.listAvailable()` APIs through Paseo's existing connection. By default, the toolbar strip collapses each enabled provider into one compact summary chip across connected hosts (preferring active non-expired windows and the lowest remaining quota so cache drift on shared accounts never adds duplicate host tags). Card headers show a compact remaining-quota badge for the active provider when available. Select the usage strip (or any card badge) to inspect every host, provider, quota window, reset countdown, and balance, switch between **Enabled** and **Board only** toolbar scope, or toggle individual providers in the bar with persistent per-device overrides. Account email addresses are stripped from provider labels before rendering.
- **Themes:** Every surface, card header, status indicator, and quota bar uses Paseo's semantic `PluginTheme` tokens so installed Paseo themes (dark or light) apply seamlessly. The plugin also registers four high-contrast multi-pane themes (**Cockpit Slate**, **Midnight Pine**, **Warm Graphite**, and **Nordic Paper**) in Paseo's native theme picker via `client.addTheme`.

## Data and limits

The board uses Paseo's existing authenticated connection to the host you select. Text and attached files go to that host and the session's configured provider when you send. Device settings (v2, migrated losslessly from v1 single-board layouts) store named boards, selected identifiers, columns, mode, and badge preference. Compact drafts stay in memory while the board is mounted and survive switching between boards. If saved layout data is invalid, **Reset invalid layout** restores the empty board. Native composers and compact composers have separate drafts. Hiding a card retains its draft. Re-add the same chat to recover it. Finish or discard an exclusive draft before changing the chat or deleting its board.

Compact supports wide desktop and web windows. Paste up to four PNG, JPEG, GIF or WebP images per chat, up to 8 MiB per file and 16 MiB across compact drafts. Previews use small thumbnails. Original image data is encoded when you send. In a browser, Compact sending requires HTTPS or localhost. If delivery is uncertain, check the conversation before retrying. Retrying the unchanged draft preserves its original queue or steer mode.

## Installation and development

Requires Paseo 0.20.3 or later on the client and host. Install the release from Git on one daemon accessible to your desktop app.

```sh
paseo plugin add git:tahaahiskali/paseo-multi-host-chat --ref v0.3.1
```

Use Node.js 22.13 or later to run the local checks.

```sh
npm ci --ignore-scripts
npm run check
npm audit
npm pack --dry-run --ignore-scripts
```

The plugin has one client entry. Paseo supplies the React UI, agent connections, usage API, theme registration, and settings API.

### Browser checks

Set `CHROMIUM_PATH` to a local Chromium executable and run `npm run test:browser`. This suite drives the real board components in Chromium with two simulated host connections. It covers image paste, mode switches during an in-flight send, target/receipt verification, saved layout reload, named board creation/switching/renaming/deletion, v1-to-v2 settings migration, multi-host usage modal/badge updates with email scrubbing, light/dark themes, disconnect/reconnect, keyboard composition, draft retention, invalid settings recovery, and zero extra transcript renders during typing or usage refreshes.

### Two-host integration and six-stream benchmark

On Linux or macOS with Chromium and the Paseo CLI, run the host checks locally. GitHub Actions runs them separately with 0.20.3 and 0.21.1. To exercise both versions locally use `npm run test:hosts -- --matrix`.

- `npm run test:hosts` builds the distribution archive, installs it on a temporary daemon, runs a second isolated daemon with a matching session ID, and verifies that a lost-receipt retry delivers one message to the chosen host and zero to its peer.
- `npm run bench:streams` starts two isolated Paseo daemons with six concurrent `mock/five-minute-stream` sessions (three per host) feeding scrollable panes in headless Chromium while measuring Compact typing input-to-next-frame latency, scroll frame times, JS heap, DOM node count, daemon RSS, and parent-driven transcript re-renders. Because it uses Paseo's synthetic stream provider and a stand-in scrollable pane rather than six live remote LLM responses inside native markdown transcripts, real-world desktop app load remains a separate observation.

### Implementation

The sidebar entry opens `client/board.tsx`, and `index.client.tsx` registers the screen, sidebar row, and curated themes. Layout changes use the revision supplied by the v2 device settings API (`client/layout.ts` with `migrateWorkspace`). Host IDs and agent IDs form a pair throughout selection, draft storage, and delivery. Each compact composer subscribes only to its own draft (`DraftStore`), each usage badge subscribes only to its own host (`UsageStore`), and `LiveChat` is memoized so modal, edit-bar, and usage updates never re-render `<AgentChat>`. Images stay as bounded blobs with small previews and are encoded only for delivery.

The development overrides pin patched dependency families used by the tooling. The running Paseo application supplies its own library versions.

[GitHub Actions](.github/workflows/check.yml) runs the checks on Ubuntu for pushes and pull requests.
