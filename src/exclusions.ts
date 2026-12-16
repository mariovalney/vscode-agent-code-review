import { relative, sep } from 'node:path';
import * as vscode from 'vscode';
import { compileExclusions, type ExcludePatterns } from './core/exclude.ts';

/**
 * Files that need no review, from `agentCodeReview.exclude`. VS Code merges the patterns of the
 * user, the workspace and the folder. As in `files.exclude`, they are relative to the folder.
 */
export class Exclusions implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private readonly subscription: vscode.Disposable;
  private readonly matchers = new Map<string, (path: string) => boolean>();

  constructor() {
    const reset = () => {
      this.matchers.clear();
      this.emitter.fire();
    };
    this.subscription = vscode.Disposable.from(
      this.emitter,
      vscode.workspace.onDidChangeWorkspaceFolders(reset),
      vscode.workspace.onDidChangeConfiguration(
        (event) => event.affectsConfiguration('agentCodeReview.exclude') && reset(),
      ),
    );
  }

  dispose(): void {
    this.subscription.dispose();
  }

  /** Files outside every workspace folder are matched by their path in the repository. */
  isExcluded(uri: vscode.Uri, repositoryRoot: string): boolean {
    const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri;
    const root = folder?.fsPath ?? repositoryRoot;
    let matches = this.matchers.get(root);
    if (!matches) {
      const patterns = vscode.workspace
        .getConfiguration('agentCodeReview', folder)
        .get<ExcludePatterns>('exclude', {});
      matches = compileExclusions(patterns);
      this.matchers.set(root, matches);
    }
    return matches(relative(root, uri.fsPath).split(sep).join('/'));
  }
}
