# Agent Code Review

Approve or reject what your AI agent changed, one change at a time, separately from what is staged in git.

The Agent Code Review view lists every uncommitted file. Open one to see its changes inline and decide on each of them. The diff is over the file itself, so you can also edit it there. It works with any agent, because it compares your files with the last commit. If you want something done differently, ask in the agent's own chat.

![The list of changed files next to a review diff, with approve and reject actions below each change](docs/images/review.png)

You need VS Code 1.100 or later, or a fork such as Cursor, with git installed and the workspace trusted.

## Reviewing changes

The actions are below each change. Approving takes the change out of the diff and leaves the file alone. Rejecting puts the old text back in the file, and Undo reverses it.

| Action             | Shortcut                         |
| ------------------ | -------------------------------- |
| Approve the change | <kbd>Ctrl</kbd>+<kbd>Y</kbd>     |
| Reject the change  | <kbd>Ctrl</kbd>+<kbd>N</kbd>     |
| Approve the file   | <kbd>Ctrl</kbd>+<kbd>Enter</kbd> |

On macOS, use <kbd>Cmd</kbd>. These shortcuts replace the editor's own only while a review diff is focused.

You can also approve or reject whole files from the list and the editor title, folders from the list, and everything at once from the view title. Approving a folder asks for confirmation, and so does rejecting anything larger than a single change. To take back the approvals of a file, use **Mark File as Pending** in the list.

Files are grouped by folder, and the **…** menu of the view switches to a flat list.

### Working while you review

By default, changes are only marked in the review diff. While the list is visible, files with pending changes open in it. When you want to write code, hide the list: files open in the regular editor, and nothing is marked as you type. What you typed is in the list too, for when you go back to reviewing.

If you prefer to see the changes in the file itself and never be taken to the diff, use these settings:

```json
"agentCodeReview.showChangesInEditor": true,
"agentCodeReview.openPendingFilesInReview": "no"
```

The list still opens the review diff when you select a file in it.

### Showing the list somewhere else

Turn on `agentCodeReview.showInExplorer` to also have the list in the Explorer. It is a second copy, so the Agent Code Review view stays where it is.

VS Code can also move either list into the side bar of another extension. To put one with Claude Code, run **View: Move View** from the command palette, choose the list, and then **Claude Code**. That name appears twice when Claude Code has two places: its list of sessions, in the primary side bar, and its chat, in the secondary one. When the chat is open as an editor tab, choose the list of sessions.

The editor remembers the place. To undo it, run **View: Reset View Locations**, which resets every view you have moved.

## Approvals

- Staging a file does not approve it. Approving a file does not stage it either, unless you turn on `agentCodeReview.stageOnApprove`.
- If the agent edits a file you already approved, only the new edits become pending.
- An approval lasts until the file is committed. Files left out of the commit keep theirs. If you commit only part of a file, the rest of it becomes pending again.
- Approvals are saved in the editor's workspace storage, outside your project.

## Settings

### `agentCodeReview.openPendingFilesInReview`

Opens files with pending changes in the review diff, including those you open from links in the agent's chat.

- `no`: files open in the regular editor.
- `always`: files with pending changes open in the review diff.
- `on-reviewing` (default): the same as `always`, but only while the list of changes is visible.

To open the regular editor anyway, use **Open File** in the list or in the command palette.

### `agentCodeReview.goToNextChange`

Goes to the next pending change after you approve or reject one. After the last change of a file, the next pending file opens. The values are `off`, `always` and `on-reviewing` (default).

### `agentCodeReview.showChangesInEditor`

Marks pending changes in regular editors too. It is off by default. New lines are highlighted, a note tells how many lines were removed, and the approve and reject actions are below each change. Hover over the note's line to read what was removed. The marks include what you type yourself, because the extension does not know who made a change.

### `agentCodeReview.showInExplorer`

Also shows the list of changes in the Explorer. It is off by default. While that list is visible, the settings above that use `on-reviewing` apply.

### `agentCodeReview.stageOnApprove`

Stages a file in git once all its changes are approved. It is off by default. Files with unsaved edits are not staged, and marking a file as pending does not unstage it.

### `agentCodeReview.exclude`

Glob patterns of files that need no review, in the same format as `files.exclude`:

```json
"agentCodeReview.exclude": {
  "test": true,
  "**/openapi.yaml": true
}
```

- Patterns are relative to the workspace folder. `test` is the folder at its top, with everything in it, and `**/test` is any folder with that name.
- Patterns from user and workspace settings add up. A workspace can turn off a user pattern by setting it to `false`.
- Excluded files are listed in a collapsed group and are never pending.

### Colors

The diff uses the colors of your theme. Many themes mark the exact words that changed with a second color over the line. To remove it and get the colors of the picture above, add this to your settings:

```json
"workbench.colorCustomizations": {
  "diffEditor.insertedLineBackground": "#9bb95533",
  "diffEditor.removedLineBackground": "#ff000033",
  "diffEditor.insertedTextBackground": "#00000000",
  "diffEditor.removedTextBackground": "#00000000",
  "diffEditorOverview.insertedForeground": "#9bb95599",
  "diffEditorOverview.removedForeground": "#ff000066"
}
```

The last two digits of each color are its opacity. These settings affect every diff in the editor. To limit them to one theme, put them inside a block with its name, such as `"[Monokai]": { }`.

## Limitations

- VS Code does not let extensions draw removed lines inside a regular editor. To see them in place, open the review diff.
- If a file is open in the review diff and in a regular editor side by side, the actions below each change appear in both.
- The extension turns on `diffEditor.codeLens` by default, because the actions below each change depend on it. Other diffs then show code lenses too.
- Binary files, files that are not UTF-8 and files over 5 MB can only be approved or rejected as a whole.
- Changes that affect only line endings or file permissions are not listed.
- A renamed file is listed as one deleted file and one added file.

## Privacy

The extension collects no data and makes no network requests. It runs git on your machine to read your changes.

## Contributing

The code is under the [MIT license](LICENSE). To work on it, read [CONTRIBUTING.md](CONTRIBUTING.md). To report a problem, read [SUPPORT.md](SUPPORT.md).
