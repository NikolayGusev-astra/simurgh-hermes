# Simurgh for Hermes

[English](README.md) · [Русский](README.ru.md) · [العربية](README.ar.md) · [فارسی](README.fa.md)

A local profile explorer for Hermes Desktop. One tree for profiles, projects and sessions; one feathered map for the team. No other profile names or chats are built into the plugin.

## Install

Use a local Hermes Desktop with the profile-aware Plugin SDK. Install the repository, enable Simurgh in Plugins and open the Simurgh tab in the left dock. If Desktop was already running, use **Reload desktop plugins** from the command palette. Do not mix the repository install with a manual copy.

```sh
hermes plugins install NikolayGusev-astra/simurgh-hermes --enable
```

The settings pane shows the installed version. Catalog installs stay pinned: use the Hermes plugin manager for updates. Only separately managed standalone installations with a local update helper show a two-hour auto-update switch and the last check. That optional helper contacts GitHub and verifies signed builds; it is not installed by the catalog or this package.

## Using the panel

- Click a profile to return to the last known chat, or use the arrow to inspect its projects. Use **+** for a project or **New session** to choose one. Hermes owns the chat and its draft.
- Search titles or project names. Stars are personal Simurgh shortcuts. Open Overview to explore the thirty feathers; hover or focus one to check the destination. Use Enter to open. Large teams are paginated.
- Use the toolbar above search for Inbox, Artifacts, Cron or a new chat. Filter by profile; for new chats pick the profile and project. Check the owner and job before confirming any schedule change.
- Needs me includes recent agent replies for 48 hours after sending, even if opened. Sending a reply moves the chat to Running. Explicit input requests remain until resolved. To distinguish turns, the plugin requests the latest four rows of changed, recent local chats via the local SDK. Only the role and time are cached in memory for this check, not the text. Automated runs are excluded from this reminder.
- Settings → Theme and Hermes Appearance use one theme selector for the panel and chats. Simurgh and Simurgh // SIGNAL support light and dark. Installation does not change the current theme. Switch to a built-in theme before uninstalling. Language follows Hermes, then the OS, then English. Arabic and Persian use RTL.

## Privacy and removal

For trusted local profiles on the same machine only. Opening this panel requests metadata across profiles; session titles and job names may be sensitive. No analytics, cloud service, external fonts or model calls. Preferences and IDs are kept in plugin storage. Disable Simurgh in Plugins to return to the native list. No core patch. Future SDK changes can require a new version.

## Development

Node 22+, `npm ci`, `npm test`, `npm run build`. Only development uses npm. The shipped entry point uses React and the SDK supplied by Desktop. MIT; independent community project.

## Scope of the first release

Tested with the local Desktop SDK shipped with Hermes Agent 1.0.8 on macOS. This is a dockable tab, not a patch to the native sidebar. Compact mode changes the contents, not the dock width. The plugin does not change the app's global direction. Only routes reported as local are eligible.

While mounted, the roster refreshes every 20 seconds via the host query client. This may wake local profile workers. Up to 500 stored sessions per profile; activity is matched to stored session IDs, not inferred from messages. Projects need a resolvable workspace to start a project chat. The inbox lists up to 200 runs. On demand only, Artifacts inspects the last 80 transcript rows of each of up to 20 recent stored chats for explicit media deliveries. Use the source chat for previews. This is not a full file index. No automatic job changes: Cron pause/resume requires confirmation and checks the result. No shell, external services, credentials or background daemon. The plugin uses Desktop SDK panes, routes, navigation, profile RPC, session APIs, locale and plugin storage.

Screenshots below use the shipped UI with **example data**, not a user's history.

![Profile tree and overview](docs/overview.png)
![Arabic and SIGNAL](docs/rtl.png)

In Needs me, click ✓ to mark only that reply as read in Simurgh. Undo immediately or use ↶ in the session tree. A new reply returns to the list. The local marker contains profile, session, reply ID when available and timestamp; it does not change Hermes read receipts or approve requests. A sent message counts as running for up to one minute pending a live worker signal. Live work has no such limit.

Click the copy icon next to a chat to copy its stored ID. Shift-click copies `@session:profile/id` for another chat. Paste either into search. This only writes to the clipboard on click; no chat is opened or sent.

A pulsing red crown indicates live requests for input, including clarify and approval prompts. Click the small bird or the crown in Overview to jump to a waiting chat. No reply is sent. With the panel or overview mounted, gateway events trigger refreshes; a three-second status check covers profiles already known to be working or waiting. Discovery of new work without an event uses the usual 20-second refresh. Reduced motion keeps the crown solid. Ordinary 48-hour reminders do not trigger this alert.
