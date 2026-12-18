# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [1.1.0] - 2026-12-18

### Added

- `agentCodeReview.showChangesInEditor`, to show pending changes, and the actions on them, in regular editors.

### Changed

- Regular editors no longer show pending changes by default. Turn on `agentCodeReview.showChangesInEditor` to get them back.

## [1.0.0] - 2026-12-16

### Added

- A list of every uncommitted file, staged or not, split into pending, approved and excluded. It can be shown by folder or as a flat list.
- An inline review diff over the file itself, with approve and reject actions below each change.
- Actions to approve or reject whole files, folders and everything at once.
- Approvals that are separate from staging and last until the file is committed. When an approved file is edited again, only the new edits are pending.
- Pending changes marked in regular editors, with the removed text on hover.
- Shortcuts in the review diff to approve or reject a change and to approve the file.
- `agentCodeReview.openPendingFilesInReview`, to open files with pending changes in the review, including from links in an agent's chat.
- `agentCodeReview.goToNextChange`, to go to the next change, or the next file, after approving or rejecting one.
- `agentCodeReview.showInExplorer`, off by default, to also show the list in the Explorer.
- `agentCodeReview.stageOnApprove`, off by default, to stage files once they are approved.
- `agentCodeReview.exclude`, to leave out files that need no review.

[1.1.0]: https://github.com/mariovalney/vscode-agent-code-review/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/mariovalney/vscode-agent-code-review/releases/tag/v1.0.0
