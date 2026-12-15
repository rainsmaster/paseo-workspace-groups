# Simple Groupy for Paseo

[한국어](README.ko.md)

A [Paseo](https://paseo.sh) sidebar view that sorts workspaces into groups you make.

![Workspaces sorted into groups](assets/screenshot-en.png)

## Features

- Groups with a name and a color. Drag workspaces between groups and into manual order, or pick a group from the row menu. ⌘-click selects several.
- A Group field on the New workspace screen, and an option that puts workspaces made by agents into their parent's group.
- Status counts (Needs input, Failed, Review, Running, Waiting) that filter the list, name search, collapsible groups, and folding of workspaces finished long ago.
- ⌘J opens the next workspace to check. Back and forward through opened workspaces, with optional ⌘1 to ⌘9 and ⌘[ ⌘] shortcuts.
- A hover card with the model, context size, folder, and the last prompt and reply.
- A one-line prompt from the row menu, sent without opening the workspace.
- Status, previews and prompts also for Claude Code started in a Paseo terminal.
- English and Korean, following Paseo's language setting.

## Install

Plugins must be enabled on the daemon (Settings → Plugins). Then run:

```sh
paseo plugin add git:rainsmaster/paseo-workspace-groups
```

If prompted, allow the plugin on this device. Choose **Workspaces by group** in Settings → Sidebar, then select **Manage** at the top of the sidebar to create your first group. Requires Paseo 0.18.2 or later on a macOS host.

## What it reads and runs

| What | Why |
| --- | --- |
| `~/.claude/sessions/*.json`, every 5 seconds | State of `claude` running in Paseo terminals |
| `ps -Eww -o command= -p <pid>`, once per `claude` process | Its `PASEO_WORKSPACE_ID` and `PASEO_TERMINAL_ID`, and whether it runs inside tmux, screen or Zellij (then it is left out). Nothing else from the environment is kept |
| `ps -o stat= -p <pid>` | Types a prompt only while `claude` is in the foreground |
| `~/.claude/projects/*/*.jsonl`, read from the end | Last prompt and reply for the hover card |
| `open -a Finder <folder>` | Open in Finder |

Simple Groupy only reads Claude Code files. It makes no direct network requests. Paseo delivers previews to the requesting device, including over the relay when enabled. When you send a one-line prompt, the agent or terminal Claude Code session can forward it to its configured model provider.

Groups and options are plugin settings on the host. Collapsed groups and the last chosen group are kept per device. Each workspace's group and manual position are in its workspace metadata under `workspace-groups.group` and `workspace-groups.rank`.

Checked against Claude Code 2.1.337.

## Development

```sh
git clone https://github.com/rainsmaster/paseo-workspace-groups.git
cd paseo-workspace-groups
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"
paseo plugin reload workspace-groups   # after each change
```

| Path | Contents |
| --- | --- |
| `client/sidebar.tsx` | The sidebar view |
| `client/model.ts` | Sections, sorting, drag ranks, status, history |
| `client/task-row.tsx`, `client/workspace-menu.tsx` | Rows, the row menu and the one-line prompt |
| `client/groups-screen.tsx`, `client/options.tsx` | Manage groups and options |
| `client/web.ts` | Drag, hover, animation and shortcuts in the desktop app and browsers |
| `client/text.ts` | Translations |
| `server/conversations.ts`, `server/transcript.ts` | Terminal `claude` sessions and transcript reading |
| `shared/settings.ts`, `shared/rpc.ts` | Settings and RPC contracts |

## License

MIT
