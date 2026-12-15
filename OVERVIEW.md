Simple Groupy is a sidebar view that sorts Paseo workspaces into groups you make. Choose **Workspaces by group** in Settings > Sidebar to use it in place of the default list.

## Groups

- Add, rename, recolor, reorder and delete groups in **Manage groups**, opened from **Manage** at the top of the sidebar or from the Command Center (⌘K). Deleting a group moves its workspaces to **Ungrouped**. No workspace is deleted.
- Drag a workspace to another group or to another spot, or choose its group from the row menu (···, or right-click). ⌘-click selects several workspaces to move or archive together.
- The New workspace screen gets a **Group** field. **+** next to a group opens it with that group chosen.
- An option puts workspaces that agents create into the group of the workspace whose agent created them.

## The list

- Select a count at the top to filter by status (Needs input, Failed, Review, Running or Waiting).
- On Paseo 0.21.0 and later, **Waiting** means the agent is waiting for background work or another agent to finish.
- The search field keeps workspaces whose name contains every word, including those in collapsed groups.
- Groups collapse. Workspaces that finished more than 3, 7 or 14 days ago can be folded under **N more**.
- Sort by manual order (drag), newest first, recently used, or name.
- ⌘J opens the next workspace to check: needs input first, then failed, then review.
- Back and forward buttons, and the mouse side buttons, move through the workspaces you opened, like browser history. Optional shortcuts: ⌘1 to ⌘9 open workspaces in list order, and ⌘[ and ⌘] go back and forward (⌥ in a browser).

## Hover card and one-line prompts

Hovering over a workspace shows when it started, how many agents and terminal `claude` sessions it has, the model, the context size, the folder, and the last prompt and reply.

The row menu has a **Prompt** field that sends one line to the conversation used last, without opening the workspace. A running agent runs it when its current work finishes.

## Claude Code in a Paseo terminal

Paseo sets a terminal's status from its output, so a `claude` showing a question looks like it is running. For `claude` started in a Paseo terminal, Simple Groupy also shows its state (needs input, running, idle) and its last prompt and reply, and the **Prompt** field types the line into that terminal and presses Enter. To do this the daemon:

- reads `~/.claude/sessions/*.json` every 5 seconds to find running `claude` processes and their state,
- runs `ps -Eww -o command= -p <pid>` once per process and keeps only `PASEO_WORKSPACE_ID` and `PASEO_TERMINAL_ID` from its environment, to match it to a workspace and terminal,
- runs `ps -o stat= -p <pid>` before typing, and types only while `claude` runs in the foreground and is not showing a question.

## Setup

The plugin needs Paseo 0.18.2 or later, on a macOS host. It was checked against the session and transcript files of Claude Code 2.1.337. A Claude Code release that changes those files can stop the terminal status and previews until the plugin is updated. Settings are under Settings > Plugins > Simple Groupy, and in the **Options** tab of Manage groups.

## Data access

- Groups and options are saved as plugin settings on the host. Collapsed groups and the last chosen group are saved per device. The group and manual position of each workspace are saved in its Paseo workspace metadata (`workspace-groups.group`, `workspace-groups.rank`).
- Hover cards read the end of Claude Code transcripts in `~/.claude/projects` for the last prompt and reply. Files are only read.
- **Open in Finder** runs `open -a Finder <folder>` on the host.
- The plugin makes no direct network requests. Paseo handles archiving and renaming and delivers previews to the requesting device, including over the relay when enabled.
- When you send a one-line prompt, Paseo passes it to the agent or types it into the Claude Code terminal. Either can forward the prompt to its configured model provider.

## Limits

- Dragging, hover cards and shortcuts need a mouse and keyboard. On phones and narrow windows, use the row menu to change a group.
- Worktree workspaces are not archived from the list, because uncommitted changes could be lost. Open the workspace and press ⌘⇧⌫.
- Before turning on the navigation shortcuts, remove Jump to workspace, Previous workspace and Next workspace in Settings > Shortcuts.
- Previews of prompts and replies cover Claude Code only. For other providers the card shows the model. `CLAUDE_CONFIG_DIR` is not followed.
- `claude` running inside tmux, screen or Zellij is left out, because the terminal may be showing a shell where a typed prompt would run as a command.
- Tested with one connected host. With several hosts, hover previews, one-line prompts and Open in Finder reach only the host the plugin runs on.
