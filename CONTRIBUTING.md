# Contributing

Before a large change, open an issue to agree on the approach.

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

- `src/core` reads git, compares text, tracks approvals and matches paths. It does not depend on VS Code, so its tests run on plain Node.js.
- `src` connects it to the editor. `RepositoryReview` holds the state of one repository, and the views only read from it.

## Versions

The project follows [Semantic Versioning](https://semver.org/). Setting names, command identifiers and what an approval means count as the public interface. Describe every change that users can notice in `CHANGELOG.md`.
