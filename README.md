<img src="assets/icon.png" alt="" width="68">

# Multi-Host Chat

[![Release](https://img.shields.io/github/v/release/tahaahiskali/paseo-multi-host-chat)](https://github.com/tahaahiskali/paseo-multi-host-chat/releases)
[![Check plugin](https://github.com/tahaahiskali/paseo-multi-host-chat/actions/workflows/check.yml/badge.svg)](https://github.com/tahaahiskali/paseo-multi-host-chat/actions/workflows/check.yml)
[Browse on Paseo](https://paseo.sh/plugins/tahaahiskali/multi-host-chat)

**One Paseo window for chats across machines.** Keep up to ten existing conversations in view. Each chat stays on its original host.

Ask two agents to review a change independently. Compare their replies side by side. Or build a pipeline where one agent writes the code, another reviews it and a third uses the review to plan tests. You choose which replies move between chats.

[English guide](OVERVIEW.md) · [Türkçe](OVERVIEW.tr.md) · [简体中文](OVERVIEW.zh-CN.md)

```sh
paseo plugin add tahaahiskali/multi-host-chat
```

This installs the reviewed catalog revision. [Pin a version](#installation-and-development) or check the [latest release](https://github.com/tahaahiskali/paseo-multi-host-chat/releases/latest).

![A six-chat board, Spotlight, reply comparison and a visual pipeline](assets/preview.gif)

32-second walkthroughs · [English](assets/board-demo-en.mp4) · [Türkçe](assets/board-demo-tr.mp4) · [Full board screenshot](assets/board-active-en.png)

The preview uses simulated conversations and sample provider data. To explore the layout without sending a message, open **Try demo** on an empty board. For an offline walkthrough, open [tour.html](tour.html) in a browser from the repository folder.

## Language

In **Board settings → Language**, follow Paseo or choose English, Türkçe or 简体中文 on this device. New review prompts and initial pipeline instructions follow the board language. Switching languages preserves existing drafts, instructions, provider replies and selections. See the [Turkish](OVERVIEW.tr.md) and [Simplified Chinese](OVERVIEW.zh-CN.md) guides.

## Start in a minute

Open **Multi-Host Chat** in the sidebar. Paseo may ask for permission the first time you open the plugin. Review the source before choosing **Allow**. If you see **Blocked on this device**, revisit **Settings → Plugins → Multi-Host Chat**. This permission belongs to the viewing device.

Select **Try demo** on an empty board to explore six fictional conversations. Switch layouts, expand a sample or compare two replies. The demo never sends messages or writes to the board.

For your own board, choose **Add chat**. Pick three chats on each of two connected hosts, turn on **By host** and add all six at once. Search and host switches keep the selection. Remove an entry with × or cancel to leave the board unchanged.

### Your first review

1. Open **Tasks** and select two chats. Check both host names, especially when chat titles match.
2. Choose **Send to selected**. Try “Review the search change for keyboard accessibility. List one risk and one test.” Confirm only after checking the destinations. Each agent needs access to the change on its own host.
3. Choose **Compare** to read the replies together. Use **Request review** to quote a reply in a new draft. You still choose the recipient and confirm the send.

After switching to a chat or opening a file, select **Multi-Host Chat** in the sidebar, **Back to board** in the chat header or **Ctrl/Cmd+Shift+H** to return to the last board installation. Install the same version on both hosts. Manually switching the board host opens its own drafts.

### More ways to start

1. Open the board and choose **Development** for two full composers, **Review** for a lead with two reviewers or **Research** for six chats grouped by host. Pick existing sessions. Profiles reset pane sizes and keep any existing cards.
2. Open **Activity center** to see running, idle and flagged sessions across online hosts. The latency label measures a provider availability API call, including server time. **Open here** expands the chat and adds it to this board if needed.
3. Use **Ctrl/Cmd + Shift + K** for the command palette. Search, use the arrow keys, then press Enter. Escape closes the dialog. **Board settings → Auto-hide toolbar** collapses the bar when idle. **Show toolbar** brings it back.

## Commands and layout shortcuts

Open the command palette with **Ctrl/Cmd + Shift + K**. Choose **Global search** to find text in user and assistant messages across non-background top-level sessions known to the client on connected hosts. Search starts only on request. It checks the last 150 or 1,200 entries per session, shows up to three excerpts per chat and reports inaccessible chats. Hidden tool data is excluded. Selecting a result opens the chat and adds it to the board if there is room.

**Performance** shows API response time, remaining quota and the time to the first assistant message from recent conversations on the active board. These are observed message timestamps, including any wait for a turn. **Board settings** can display an in-app notice for errors and approval requests. Personal layouts retain mode, grouping, column count and proportions without changing chat identities.

## Using the board

Open **Multi-Host Chat** in the sidebar. **Add chat** lists existing conversations, including visible child chats. Background helpers stay hidden. Choose a connected host, then search by name, model, provider, working directory or session ID. Matching chat titles on one host show their short identifiers. The left stripe identifies the host. The dot beside the provider icon shows chat status. Hover over a card header to see the distinction. Card headers show elapsed run time or last activity and relay Paseo’s unread and approval flags. **+** creates or copies a board.

- **Edit layout** lets you rename a board, swap cards by drag or by two clicks, and select Auto or fixed columns. Tall left and Tall right give one card the full height. While editing on desktop or web, drag a divider or focus it and use the arrow keys. **Done** locks the sizes. The host stripe stays visible when a card is selected. **Equal sizes** resets the saved proportions.
- **By host** puts each machine in a separate column. For a six-chat setup, add three conversations from each of two connected hosts, then choose **Edit layout → By host**. Column dividers and row heights are adjustable. Switch back to Grid to arrange cards freely.
- **Spotlight** makes a chat the main pane and keeps its neighbors in a scrollable stack. **Expand** uses the whole board. Narrow windows show one chat with Previous and Next controls.
- **Attention** filters by Paseo’s attention and error flags. Board counts include sessions requiring attention. The running timer uses the host’s reported start time when available. Offline cards show the last observed connection time during this visit.
- **Settings** contains templates for 2, 3, 4, 6 and 8 conversations, minimal view, auto-hide and layout transfer. Templates keep existing chats and prompt for remaining slots. Export saves board names, session and host identifiers, sizes and preferences to JSON. Preview the import before replacing this device’s layouts. Only the same host and session identifiers can reconnect.
- In desktop browsers, **Alt+1…9** and **Alt+0** select chats, and **Alt+Shift+1…8** switches boards.
- Opening a file from a card, or closing another plugin’s screen, can leave you in a single chat. **Back to board** in the chat’s header, or **Ctrl/Cmd+Shift+H** anywhere, returns to the last board with unsent drafts in place. The button appears once a board has been opened, on every connected host with this plugin installed. Change the shortcut in Paseo’s **Settings → Shortcuts**.

## Open a terminal

Select a chat and choose **Terminal** in the toolbar or command palette. Check the host, conversation and folder. Choose **New terminal** for a shell in that folder or pick an existing terminal in the workspace. An existing terminal keeps its own working directory. A pinned Files panel does not change the terminal destination.

Paseo opens its native terminal tab. The plugin sends no commands and does not close shells. Use **Multi-Host Chat** in the sidebar to return. If the host takes too long, check the terminal list before creating another shell.

## Browse project files

![Two example chats alongside the read-only Files pane](assets/files-en.png)

Select a chat and choose **Files**. On a wide board, two chats can stay visible alongside a resizable file pane. Drag the divider or focus it and press the left or right arrow. In a narrow window, Files opens as a sheet. A file pane takes no chat slot.

- **Pin project** keeps the current folder and preview while you talk to another agent. **Follow chat** returns to the active conversation. Switching boards closes Files.
- Filter the current folder by name, refresh it, or opt in to showing hidden entries. Source files (C/C++, INI/TOML, YAML, JSON, Python, JS/TS, Go, Rust, shell, CMake, Makefile, HTML/XML, Markdown, diff) render with theme-aware syntax highlighting, line numbers and a **Copy** button. Large files and diffs fall back to a single plain-text view to stay responsive. HTML and Markdown are always displayed safely as highlighted source without loading external images or running scripts. Supported images open inline. PDF viewing depends on browser support. Opening a preview never runs HTML or sends a chat message.
- Switch to the **Changes** tab inside Files for a lazy-loaded, read-only Git view of the selected chat’s working directory: current branch, modified/added/deleted/renamed/untracked entries with line counts, filter box, colored unified diffs and an **Open file** jump. Git commands never run until you open **Changes** and never stage, commit or alter the repository.
- Install and allow the Files-capable version on **each host whose files you want to view**. A chat can still work without the file service. An unavailable service never falls back to another machine.
- Files and Changes use read-only plugin RPCs (`files.inspect` and `files.changes`). The daemon verifies the selected agent’s working directory. Paths outside it, symbolic links inside it and files with multiple hard links are blocked. Common credential files and private key blocks are filtered. Git inspection executes `git` directly (no shell) with `--no-optional-locks`, `--literal-pathspecs`, `diff.autoRefreshIndex=false`, `core.hooksPath=/dev/null` (`NUL` on Windows), `--no-ext-diff`, `--no-textconv`, `diff.external=`, `diff.relative=false`, `diff.noprefix=false` and `GIT_TERMINAL_PROMPT=0` so Git hooks, index writes and external diff drivers do not run. Repository-configured `clean` filters (such as Git LFS) may still be invoked by Git, and ordinary files can still contain secrets, so only open Files and Changes in trusted repositories.
- Up to 1,000 entries are shown per directory and 500 changed files in **Changes**. Text and diff previews are limited to 512 KiB, images to 8 MiB and PDFs to 10 MiB. File contents travel over the existing Paseo connection for preview and are not stored in board settings.

### On a phone

Use **Previous** and **Next** to switch between conversations. Each card uses Paseo’s native composer. Expand a bottom sheet by dragging its handle up to see more recipients or settings. Compact input and its draft manager are available on desktop and web.

<img src="assets/mobile-en.png" width="285" alt="Paseo native composer on an Android emulator with sample conversations">

## Working with several agents

In **Tasks**, select the recipient chats and choose **Send to selected**. Write a message and optionally choose a UTF-8 file or an image on desktop or web. Review the full message and named destinations before confirming. A text file becomes part of the prompt. Images use queue delivery. Each destination has a distinct request ID. Only unresolved recipients are eligible for explicit retry. Check those conversations first. Closing Tasks keeps unfinished work on that board. See local recovery below for what survives a restart. **Resume task** restores the message, attachment, recipients and unresolved request identifiers. Discard asks for confirmation.

- **Task history** lists the last 50 group sends across the installation, filtered by board. **Reopen replies** fetches answers from the original hosts using the original message IDs. A history record contains a 96-character prompt excerpt, named destinations, timestamp and last observed delivery status. It does not copy full replies or files. Removing a record leaves the conversations intact.
- **Compare** and **Replies** refresh automatically while visible. Pause when reading an older answer. Request-specific views search up to eight pages initially. **Load earlier** extends the search in 150-entry pages up to 9,600 entries. Missing history never falls back to a different request. If the host has trimmed the request, open the original chat.
- **Request review** quotes an answer and creates a review prompt. **Forward** uses the answer as written. Both deselect the original chat. Check recipients and content before confirming. **Prompt templates** saves up to 20 named text prompts without attachments or destination presets.
- An unanswered group send times out per recipient after 15 seconds. A timeout cannot cancel a message already received by the host. Inspect that conversation before retrying. There is no automatic resend.

![Comparing two sample conversations](assets/compare-en.png)

## Coordinate agents

Select conversations in **Tasks** in the order they should work. For example, choose an implementation chat, an independent reviewer and a test chat. **Pipeline** lets you reorder them, write separate instructions and select which earlier reply to pass to each later chat. Choose **Context only** to omit earlier replies. The shared context can also be included explicitly in a normal group message.

Switch between **List** and **Visual** without losing instructions. The numbers indicate execution order. Each arrow shows which earlier reply is quoted. Edit a card to select a different reply or use context only. When reordering puts a source after its recipient, correct the marked step before review. Editing a reviewed plan requires reviewing it again.

![Reviewing a three-chat pipeline using sample sessions](assets/pipeline-en.png)

**Review pipeline** previews all steps. **Start pipeline** authorizes sending the listed instructions, context and selected replies to those chats and their providers. A reply can contain sensitive or untrusted text. Use manual forwarding for material that needs individual review. The plugin runs one step at a time, waits for a matching reply and an idle host session, and stops on an unavailable target, ambiguous delivery or timeout. Each stage has a 30-minute reply window. A late receipt or an expired reply after sleep stops the chain. Keep Tasks open. Stopping prevents later sends and leaves existing work alone. If a pipeline stops, reopen **Tasks** to see the last recorded step, destination and delivery status. Check the chat before starting again. A reload never resumes the chain. Stage instructions are temporary. The last shared context stays in the open board and may also be included in a saved task.

- **Group controls** previews the selected running turns or first queued messages. Confirm to request a stop, promote the next message or restore it to an empty Compact draft. The plugin checks each target again just before the command. The actions are independent, with no rollback. Promotion can interrupt a running turn.
- **Compare → Consensus** groups identical sentences and lines, ignoring case and spacing. This local comparison cannot infer meaning. For analysis of contradictions and evidence use **Draft synthesis request**, then choose a recipient and review the draft. No answer leaves the comparison automatically.
- With an answer visible in each selected chat, **Export Markdown** downloads a plain-text comparison. **Print / PDF** opens the browser print dialog where supported. Choose Save as PDF. Exports contain the displayed messages and conversation labels.

## Composer modes

| Mode | Composer |
| --- | --- |
| Compact | A 32 px desktop text box that grows with multiline input. Paste, drag-and-drop, or pick screenshots and UTF-8 text files (such as `.md`, `.txt`, JSON, YAML, or source files) to preview as chips and send them inline. |
| Focus | Use **Write** on one card to open its full Paseo composer. |
| Full | Use the native Paseo composer on every card, including its model and attachment controls. |

In Compact, Enter sends with steer, Shift+Enter adds a line, and Cmd/Ctrl+Enter (or the **Q** button) queues uniformly across every provider; Paseo handles active-turn steering or interruption per provider. Press **ArrowUp** / **ArrowDown** on the first or last line to cycle through previous prompts (combining messages sent from the board with recent conversation history) while preserving any unsent draft. While an agent is running, press **Esc** inside its card (or click **■**) to stop the active turn without affecting peer cards; on Paseo 0.20.3 this uses the public session reload API to interrupt the turn while preserving the transcript and holding queued messages. Image-bearing compact sends use queue delivery so Paseo persists uploaded image attachments into chat timeline bubbles (dispatching immediately when idle). When messages are waiting in Paseo's daemon queue, a live **Queued** tray appears above the compact input with **Now** (steer) and **×** (restore to an empty draft) actions. Restored files retain their host attachment references. Finish or discard the current draft before withdrawing another message. Use **A−** and **A+** in the toolbar to scale board and chat text between 80% and 150%. Paseo controls delivery for native composers.

### Multi-host provider usage and themes

- **Usage across hosts:** The board queries each online host's `providers.listUsage()` and `providers.listAvailable()` APIs through Paseo's existing connection. By default, the toolbar strip collapses each enabled provider into one compact summary chip across connected hosts (preferring active non-expired windows and the lowest remaining quota so cache drift on shared accounts never adds duplicate host tags). Card headers show a compact remaining-quota badge for the active provider when available. Select the usage strip (or any card badge) to inspect every host, provider, quota window, reset countdown, and balance, switch between **Enabled** and **Board only** toolbar scope, or toggle individual providers in the bar with persistent per-device overrides. Account email addresses are stripped from provider labels before rendering.
- **Themes:** Every surface, card header, status indicator, and quota bar uses Paseo's semantic `PluginTheme` tokens so installed Paseo themes (dark or light) apply seamlessly. The plugin also registers four high-contrast multi-pane themes (**Cockpit Slate**, **Midnight Pine**, **Warm Graphite**, and **Nordic Paper**) in Paseo's native theme picker via `client.addTheme`.

## Data and limits

The board uses Paseo's existing authenticated connection to the host you select. Text and attached files go to that host and the session's configured provider when you send. Device settings (v2, migrated losslessly from v1 single-board layouts) store named boards, selected identifiers, columns, mode, and badge preference. Use **Drafts** to inspect, reopen or individually discard a Compact draft. By default, Compact drafts, task history and templates stay in memory for the current plugin installation. You can leave the board to inspect a file and return in the same app session. Reloading the app or stopping the plugin can clear that memory.

**Board settings → Enable local recovery** opts into passphrase-protected IndexedDB storage scoped to the current plugin host and browser profile on desktop and web. Only use this on a trusted device. The backup contains Compact and unfinished task drafts including attachments, delivery IDs, history summaries and templates. It is separate from layout exports. **Erase local recovery** removes that saved copy and keeps the current session in memory. Writes are batched and an abrupt exit can lose the latest edit. Storage failures and stale-window conflicts show a warning. Restoring never resends a message. A restored interrupted send must be checked manually. Disjoint changes from different windows merge on disk. Conflicting edits to the same draft keep the existing copy and show a warning. Preserve the unsaved edit before closing. Older unencrypted copies can be opened and protected or erased in settings. A forgotten passphrase cannot be recovered.

If saved layout data is invalid, **Reset invalid layout** restores the empty board. Native composers and compact composers have separate drafts. Hiding a card retains its draft. Re-add the same chat to recover it. Finish or discard an exclusive draft before changing the chat or deleting its board.

Compact is available on the web and desktop. Native clients use the Paseo composer. Attach up to four files per chat: PNG, JPEG, GIF or WebP images (up to 8 MiB per file and 16 MiB across compact drafts) and non-empty UTF-8 text files (up to 128 KiB each, within the combined 128 Ki-character message limit, sent inline as text while keeping plain Enter on steer). Image previews use small thumbnails and original image data is encoded when you send. In a browser, Compact sending requires HTTPS or localhost. If delivery is uncertain, check the conversation before retrying. Retrying the unchanged draft preserves its original queue or steer mode.

## Installation and development

Requires Paseo 0.20.3 or later on the client and host. Install the [stable release](https://github.com/tahaahiskali/paseo-multi-host-chat/releases/tag/v1.3.5) from Git on one daemon accessible to your desktop app.

```sh
paseo plugin add git:tahaahiskali/paseo-multi-host-chat --ref v1.3.5
```

A send is marked **Accepted** when the host accepts it, **Queued** for deferred delivery and **Delivered** after a matching message ID is observed in the timeline. A lost receipt keeps the original draft for manual review. A delivery indicator does not imply a model has finished the task.

Use Node.js 22.13 or later to run the local checks.

```sh
npm ci --ignore-scripts
npm run check
npm audit
npm pack --dry-run --ignore-scripts
```

The plugin has a client entry and a server entry for read-only file browsing. Paseo supplies the React UI, agent connections, usage API, theme registration, and settings API.

### Browser checks

Set `CHROMIUM_PATH` to a local Chromium executable and run `npm run test:browser`. This suite drives the real board components in Chromium with two simulated host connections. It covers image paste, mode switches during an in-flight send, target/receipt verification, saved layout reload, named board creation/switching/renaming/deletion, v1-to-v2 settings migration, multi-host usage modal/badge updates with email scrubbing, light/dark themes, disconnect/reconnect, keyboard composition, draft retention, invalid settings recovery, and zero extra transcript renders during typing or usage refreshes.

### Bundled Paseo web app

With the Paseo CLI on your path and a compatible Chromium installed, run `npm run test:app` from this checkout on Linux or macOS. It starts two isolated daemons on loopback and opens the bundled web app in a fresh browser. It accepts the prompt for this plugin only in that temporary profile.

The test adds six sample conversations with matching IDs across hosts, runs a three-step handoff, checks the print document and image delivery, restarts one test host, and switches languages inside a narrow settings sheet. It uses the real Paseo chat component and scripted replies. Browser lifecycle emulation does not exercise physical sleep or a native phone keyboard.

Run `MHC_FILES_PAIR=1 npm run test:app` to test two installations. The check opens identically named files on different hosts, then returns through the sidebar to check Compact drafts, auto-hide, Focus and expanded chats. Set `MHC_TERMINAL=1` as well to check terminal creation and reuse in the isolated workspaces.

### Two-host integration and six-stream benchmark

On Linux or macOS with Chromium and the Paseo CLI, run the host checks locally. The GitHub Actions host matrix covers 0.20.3, 0.21.1 and 0.22.3. To exercise all three versions locally use `npm run test:hosts -- --matrix`.

- `npm run test:hosts` builds the distribution archive, installs it on a temporary daemon, runs a second isolated daemon with a matching session ID, and verifies that a lost-receipt retry delivers one message to the chosen host and zero to its peer.
- `npm run bench:streams` starts two isolated Paseo daemons with six concurrent `mock/five-minute-stream` sessions (three per host) feeding scrollable panes in headless Chromium while measuring Compact typing input-to-next-frame latency, scroll frame times, JS heap, DOM node count, daemon RSS, and parent-driven transcript re-renders. Because it uses Paseo's synthetic stream provider and a stand-in scrollable pane rather than six live remote LLM responses inside native markdown transcripts, real-world desktop app load remains a separate observation.

- **Live check (optional)**. Set `MHC_LIVE_MODELS` to three comma-separated `provider/model` IDs supporting low thinking effort, then run `npm run bench:streams -- --live`. This uses configured accounts and may consume quota. It sends six synthetic color prompts, checks response markers and uses the same stand-in browser transcript. CI does not call live models.
- **Soak check**. Run `npm run bench:soak` for eight hours or pass a duration in seconds with `npm run bench:soak -- 120`. It cycles six simulated chats through reconnects, browser freeze/resume and activity navigation. It checks draft retention, unexpected sends, JS heap after collection, DOM nodes and listeners. A browser freeze does not test a laptop sleep cycle.

### Implementation

The sidebar opens `client/board.tsx`. The entry point in `index.client.tsx` registers the screen, sidebar row, return action, keyboard shortcut, workspace buttons and themes. Layout changes use the revision supplied by the v2 device settings API (`client/layout.ts` with `migrateWorkspace`). Host IDs and agent IDs form a pair throughout selection, draft storage, and delivery. Each compact composer subscribes only to its own draft (`DraftStore`), each usage badge subscribes only to its own host (`UsageStore`), and `LiveChat` is memoized so modal, edit-bar, and usage updates never re-render `<AgentChat>`. Images stay as bounded blobs with small previews and are encoded only for delivery.

The development overrides pin patched dependency families used by the tooling. The running Paseo application supplies its own library versions.

[GitHub Actions](.github/workflows/check.yml) runs the checks on Ubuntu for pushes and pull requests.

### Upgrade rehearsal

From a candidate checkout, run `node tests/browser/upgrade.mjs <trusted-older-source>` with development dependencies installed in both directories. The test loads the old and new browser bundles on one isolated origin and checks six sample sessions, encrypted draft recovery and reconnection without sending a message.

Earlier upgrade rehearsals included a Linux ARM64 Electron test build and Android 14 and 15 emulators with the Paseo 0.21.1 APK. Physical phone behavior and Mac sleep and wake remain unverified.
