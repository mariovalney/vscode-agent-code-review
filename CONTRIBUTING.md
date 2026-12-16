# Contributing

Issues and pull requests are welcome. For anything large, open an issue first so we can agree on the approach.

## Setup

You need Node.js 22.18 or later, and git.

```sh
npm install
npm run check              # types, lint and unit tests
npm run test:integration   # runs inside a downloaded VS Code
npm run package            # builds the .vsix
```

Press <kbd>F5</kbd> in VS Code to try the extension in a new window.

The integration tests accept these environment variables:

| Variable         | Use                                                                             |
| ---------------- | ------------------------------------------------------------------------------- |
| `VSCODE_VERSION` | Version of VS Code to download, such as `1.100.0`.                              |
| `VSCODE_PATH`    | Executable of an installed editor or fork, to use instead of a download.        |
| `VSCODE_ARGS`    | Extra arguments. On Linux, `--ozone-platform=headless` avoids opening a window. |

## How the code is organized

- `src/core` has the logic that does not depend on VS Code: reading git, comparing text, tracking approvals and matching paths. Its tests run on plain Node.js.
- `src` connects that logic to the editor. `RepositoryReview` holds the state of one repository, and the views only read from it.

## Versions

The project follows [Semantic Versioning](https://semver.org/). Setting names, command identifiers and what an approval means count as the public interface. Describe every change that users can notice in `CHANGELOG.md`.
