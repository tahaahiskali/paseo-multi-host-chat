# Multi-Host Chat

Bring existing chats from different machines into one Paseo window. Each session stays on its original host.

**Try a code review.** Ask two agents to review the same change, compare their replies side by side, then draft a follow-up for the agent writing tests. For a sequential review, use **Pipeline** to choose which earlier reply each agent receives.

**Files** follows the selected chat with syntax-highlighted source previews, line numbers and a read-only **Changes** tab showing the current Git branch, changed files and unified diffs. Pin a project to keep reading while you switch chats. Install and allow this version on each host you browse. The read-only server component lists folders, previews files and runs fixed-argument read-only Git status/diff commands inside the chat’s working directory (hooks, index writes and external diff drivers are disabled; Git may still invoke repo-configured `clean` filters such as Git LFS). Only browse trusted repositories, as files or diffs may contain secrets.

**Terminal** shows the selected chat’s host and folder. Reopen a workspace terminal or choose **New terminal** to start a shell in that folder. Paseo opens its own tab. The plugin sends no commands. Use the sidebar to return to your board.

## Start

Install the plugin on one host your app connects to. Hosts and conversations must already be available in Paseo.

```sh
paseo plugin add tahaahiskali/multi-host-chat
```

Open **Multi-Host Chat** in the sidebar. Paseo may ask you to allow the plugin on this device first.

- **Look around.** On an empty board, choose **Try demo** to explore six fictional chats. Nothing is saved or sent.
- **Add your chats.** Choose **Add chat**, select conversations across hosts and confirm once. Turn on **By host** for a column per machine.
- **Arrange them.** Keep up to eight boards with ten chats each. In **Edit layout** on desktop or web, drag the dividers to resize, then choose **Done** to lock the sizes. The colored stripe identifies the host.

Follow Paseo's language or choose English, Türkçe or 简体中文 in **Board settings**.

## Work across chats

- **Send to a group.** In **Tasks**, select the chats, write one message, then review the content and recipients before confirming. Queue is the default. Steer can interrupt a running command on some providers.
- **Compare replies.** Read answers side by side, group shared wording and export to Markdown, or to PDF through the print dialog. The comparison groups phrases with matching words. Check the meaning yourself.
- **Run a pipeline.** Order the chats, write instructions and choose which earlier reply each one receives. In **Visual**, numbers show the order and arrows show the shared replies. Correct any invalid link before review.
- **Find things.** The command palette searches connected conversations. Activity center shows running, idle and flagged sessions with host response times.
- **Come back.** Opening a file can leave you in a single chat. **Back to board** in its header, or Ctrl/Cmd+Shift+H, returns you with unsent drafts in place.

Starting a reviewed pipeline authorizes forwarding the chosen replies automatically to the named chats and their providers. Keep the window open. Stopping prevents later steps, but messages already sent stay in their chats. Forward replies manually if each one needs your approval.

## Requirements

Paseo 0.20.3 or later on the app and hosts. Compact mode works on desktop and web. Sending from a browser needs HTTPS or localhost. Phones show one chat at a time with Paseo's own composer. Use Previous and Next to switch, and pull a sheet's handle up for more controls.

The plugin also adds four themes to Paseo's theme picker.

## Data and limits

The board reads session status, conversations, message queues and provider usage through your existing Paseo connections. Each selected host receives its own copy of a confirmed message and its attachment for the configured provider. On desktop and web, a group message can include one UTF-8 text file or one image.

Layouts are stored on the viewing device. An exported layout contains board names, host and session identifiers and display settings.

Compact drafts, unfinished tasks, prompt templates and task history stay in memory by default. They survive leaving the board, but not reloading or closing Paseo. On a trusted desktop or browser, **Enable local recovery** in Board settings keeps a passphrase-protected copy, including attachments. A forgotten passphrase cannot be recovered. **Erase local recovery** removes the copy. Restoring never sends a message.
