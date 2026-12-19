# Multi-Host Chat

Follow six existing chats on two machines in one window. Keep implementation on one side, reviews on the other, and compare answers without moving a session.

On an empty board, choose **Try demo** to explore six fictional chats without saving or sending anything. For your own conversations, choose **Add chat → Select multiple**. Select chats across machines and confirm once. Choose **Edit layout → By host** for a column per machine. Save up to eight boards with ten chats each. Resize cards in **Edit layout** on desktop or web. Choose **Done** to lock their sizes. The colored stripe identifies the host even when a card is selected. On narrow screens, move between chats one at a time.

Open Activity center to check last activity and host response times. Use Tasks to compare live replies, reopen previous requests or draft a review for other chats. You choose which conversations receive a message, review the content and confirm the destinations. The default for group sends is Queue. Steer can interrupt a running command on some providers.

## Work across chats

Search connected conversations from the command palette. Save personal layouts and inspect recent performance. Compare replies, group shared wording and export a comparison. Group controls let you review selected turns and pending queue entries before acting.

Use **Tasks → Pipeline** for an ordered handoff. Select the chats, shared context, instructions and earlier replies to include. Starting the reviewed plan authorizes forwarding those replies automatically across the named chats and providers. Keep the window open. Use manual forwarding if each message requires individual approval.

In Visual mode, numbers show the execution order and arrows show which replies will be shared. Moving a step keeps its source chat. Correct any invalid link before review.

## Setup

Requires Paseo 0.20.3 or later and hosts already connected in Paseo. Open Multi-Host Chat in the sidebar, choose Add chat and select a host and conversation. Compact mode supports desktop and web, with HTTPS or localhost required for browser sending. Native clients use Paseo’s composer. On a phone, use Previous and Next to move between chats and pull the sheet handle up to see more controls. The plugin adds four themes to the theme picker.

## Data and limits

The board reads session status, conversations, message queues and provider usage through existing Paseo connections. Each selected host receives its own copy of the confirmed message and any attached content for its configured provider. Web and desktop users can include a UTF-8 text file or an image with a group message. Comparing replies reads recent assistant messages on the viewing device.

Layout preferences are stored on the viewing device. Exported JSON includes board names, host and session identifiers and layout settings. Compact drafts, unfinished tasks, prompt templates and task history stay in memory by default. On trusted desktop and web devices, enable local recovery in Board settings to keep a passphrase-protected copy in this browser profile, including draft attachments and task summaries. Erase local recovery removes the saved copy. Restored messages are never sent automatically.
