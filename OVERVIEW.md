# Multi-Host Chat

Keep up to ten existing conversations across connected Paseo hosts on one board. Save up to eight named boards. Group chats into one column per host, drag dividers, swap cards, spotlight one chat or filter by sessions requiring attention. Narrow screens let you move between chats one at a time.

Use Tasks to review activity, compare recent replies and forward an answer. You choose which conversations receive a message, review the content and confirm the destinations. The default for group sends is Queue. Steer can interrupt a running command on some providers.

## Setup

Requires Paseo 0.20.3 or later and hosts already connected in Paseo. Open Multi-Host Chat in the sidebar, choose Add chat and select a host and conversation. Compact mode supports desktop and web, with HTTPS or localhost required for browser sending. Native clients use Paseo’s composer. The plugin adds four themes to the theme picker.

## Data and limits

The board reads session status, conversations, message queues and provider usage through existing Paseo connections. Each selected host receives its own copy of the confirmed message and any attached content for its configured provider. Web and desktop users can include a UTF-8 text file or an image with a group message. Comparing replies reads recent assistant messages on the viewing device.

Layout preferences are stored on the viewing device. Exported JSON includes board names, host and session identifiers and layout settings. Compact drafts and unfinished group messages stay in memory while the board is open. They can be reopened in Drafts. Reloading the screen can discard them.
