import * as vscode from 'vscode';
import { anchorLine, changesIn } from './changes.ts';
import { type Hunk, hunkKey } from './core/hunks.ts';
import { isInReview } from './reviewDocuments.ts';
import type { ReviewManager } from './reviewManager.ts';
import { onDidChangeShowsChangesInEditor, showsChangesInEditor } from './settings.ts';

/**
 * Shows the review actions below each pending change. They belong to the document, so every editor
 * of a file has them while its review diff is in front.
 */
export class ChangeLenses implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;
  private readonly manager: ReviewManager;
  private readonly subscription: vscode.Disposable;

  constructor(manager: ReviewManager) {
    this.manager = manager;
    const update = () => this.emitter.fire();
    this.subscription = vscode.Disposable.from(
      this.emitter,
      manager.onDidChange(update),
      vscode.window.tabGroups.onDidChangeTabs(update),
      onDidChangeShowsChangesInEditor(update),
      vscode.languages.registerCodeLensProvider({ scheme: 'file' }, this),
    );
  }

  dispose(): void {
    this.subscription.dispose();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const file = this.manager.file(document.uri);
    if (!file?.pending || !(isInReview(document.uri) || showsChangesInEditor(document.uri))) {
      return [];
    }
    if (file.reviewed.kind !== 'text') {
      return [
        lens(0, '$(discard) Reject new file', 'rejectFile', document.uri),
        lens(0, '$(check) Approve new file', 'approveFile', document.uri),
      ];
    }
    const hunks = changesIn(file, document);
    return hunks.flatMap((hunk, index) => {
      const line = lineBelow(hunk, document);
      const key = hunkKey(hunk);
      const navigation = [
        lens(line, '$(chevron-up)', 'previousChange', document.uri, key),
        lens(line, `${index + 1} of ${hunks.length}`, 'openChange', document.uri),
        lens(line, '$(chevron-down)', 'nextChange', document.uri, key),
      ];
      return [
        ...(hunks.length > 1 ? navigation : []),
        lens(line, '$(discard) Reject', 'rejectChange', document.uri, key),
        lens(line, '$(check) Approve', 'approveChange', document.uri, key),
      ];
    });
  }
}

/** Lenses are drawn above a line, so this is the one after the change, if the file has it. */
function lineBelow(hunk: Hunk, document: vscode.TextDocument): number {
  const next = hunk.newStart + hunk.newLines.length;
  return next < document.lineCount ? next : anchorLine(hunk, document);
}

function lens(line: number, title: string, command: string, ...args: unknown[]) {
  return new vscode.CodeLens(new vscode.Range(line, 0, line, 0), {
    title,
    command: `agentCodeReview.${command}`,
    arguments: args,
  });
}
