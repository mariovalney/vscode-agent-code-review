# Agent Code Review

Review what your AI agent changed, one change at a time, without touching what is staged.

When the agent finishes, the **Agent Code Review** view lists every uncommitted file. Open one to see its changes inline, in the real and editable file, and approve or reject each of them. To ask for something different, talk to your agent as usual: the extension works with any agent, because it only looks at your files.

![The list of changed files next to a review diff, with approve and reject actions below each change](docs/images/review.png)

It runs in VS Code 1.100 or later and in forks such as Cursor. It needs git and a trusted workspace.

## Reviewing

| Action                   | Where                   | Shortcut in the review diff      | Effect                                                   |
| ------------------------ | ----------------------- | -------------------------------- | -------------------------------------------------------- |
| Approve a change         | Below the change        | <kbd>Ctrl</kbd>+<kbd>Y</kbd>     | The change leaves the diff. The file is not touched.     |
| Reject a change          | Below the change        | <kbd>Ctrl</kbd>+<kbd>N</kbd>     | The change is reverted in the file. Undo brings it back. |
| Approve a file           | List and editor title   | <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | Approves everything pending in the file.                 |
| Reject a file            | List and editor title   |                                  | Reverts everything pending in the file, after asking.    |
| Approve or reject all    | View title              |                                  | The same for every pending file. Rejecting asks first.   |
| Previous and next change | Below the change        |                                  | Goes around at the ends.                                 |
| Previous and next file   | Editor title            |                                  | Opens the closest file with something pending.           |
| Mark file as pending     | List, on approved files |                                  | Forgets the approvals of that file.                      |

On macOS the shortcuts use <kbd>Cmd</kbd>. They only replace the editor's own while a review diff is focused.
Files opened outside the review also show what is pending: new lines are highlighted, and a note tells how many lines were removed, with their text on hover.

The list groups files by folder. The view's **…** menu switches to a flat list. In the folder layout, whole folders can be approved or rejected, always after a confirmation.

You can drag the view anywhere VS Code allows, including the secondary side bar, next to your agent's chat.

## Settings

| Setting                                    | Values                                    | Effect                                                                                                                                                                                                            |
| ------------------------------------------ | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agentCodeReview.openPendingFilesInReview` | `no`, `always`, `on-reviewing` (default)  | Opens files that have pending changes in the review, however they are opened. This includes links in your agent's chat. To get the regular editor anyway, use **Open File** from the list or the command palette. |
| `agentCodeReview.goToNextChange`           | `off`, `always`, `on-reviewing` (default) | Goes to the next change after you approve or reject one. After the last change of a file, the next pending file opens.                                                                                            |
| `agentCodeReview.exclude`                  | Glob patterns                             | Files that need no review. See below.                                                                                                                                                                             |

`on-reviewing` applies while the Agent Code Review view is visible.

### Excluding files

`agentCodeReview.exclude` works like the editor's own `files.exclude`:

```json
"agentCodeReview.exclude": {
  "test": true,
  "**/openapi.yaml": true
}
```

- Patterns are relative to the workspace folder. `test` is the folder at its top, with everything in it, and `**/test` is any folder with that name.
- Put patterns in your user settings to apply them everywhere, or in the workspace settings for one project. Both add up, and a workspace can turn off a user pattern by setting it to `false`.
- Excluded files stay visible in a collapsed **Excluded** group, but they are never pending. Removing the pattern brings them back to review.

### Colors

The colors come from your theme, as in any other diff. Many themes also mark the exact words that changed, with a second color over the line. For the quieter look of the picture above, add this to your settings:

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

The last two digits of each color are its opacity. VS Code applies these colors to every diff. To limit them to one theme, put them inside a block with its name, such as `"[Monokai]": { }`.

## How approvals work

- Approving is separate from staging. Staging a file does not approve it, and approving does not stage it.
- If the agent edits a file you already approved, only the new edits become pending.
- An approval lasts until the file is committed. Files left out of a commit keep theirs. If only part of a file is committed, the rest of that file becomes pending again.
- Approvals are kept in VS Code's workspace storage, not in your project.

## Known limits

- The extension turns on `diffEditor.codeLens` by default, because the actions below each change depend on it. Other diffs then show code lenses too.
- VS Code does not let extensions draw removed lines inside a regular editor, so they only show in full in the review diff. The approve and reject actions appear in both.
- Binary files, files that are not UTF-8 and files over 5 MB can only be reviewed as a whole.
- Changes that affect only line endings or file permissions are not listed.
- A renamed file is listed as one deleted and one added file.

## Ideas for later

- A setting to stage files when they are approved.
- Showing the list inside the agent's own panel.

## Privacy

The extension collects nothing and makes no network requests. It runs git on your machine to read your changes.

## Contributing

The code is open source under the [MIT license](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) to work on it, [SUPPORT.md](SUPPORT.md) to report a problem, and [CHANGELOG.md](CHANGELOG.md) for what is new.
