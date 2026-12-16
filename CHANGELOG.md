# Changelog

All notable changes to this extension are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-16

First public version.

### Added

- A list of every uncommitted file, staged or not, split into pending, approved and excluded. It can be shown by folder or as a flat list.
- An inline review diff over the real, editable file, with approve and reject actions below each change.
- Approve and reject for whole files, folders and everything at once. Folders ask for confirmation.
- Approvals that are separate from staging and last until the file is committed. When an approved file is edited again, only the new edits are pending.
- Highlights for pending changes in regular editors, with the removed text on hover.
- Shortcuts in the review diff to approve or reject a change and to approve the file.
- `agentCodeReview.openPendingFilesInReview`, to open files with pending changes in the review, including from links in an agent's chat.
- `agentCodeReview.goToNextChange`, to move to the next change, or the next file, after deciding on one.
- `agentCodeReview.exclude`, to leave out files that need no review.

[1.0.0]: https://github.com/mariovalney/vscode-agent-code-review/releases/tag/v1.0.0
