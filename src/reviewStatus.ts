import * as vscode from 'vscode';
import { changesIn, indexOfChangeAt } from './changes.ts';
import { activeUri, isReviewing, realUri } from './reviewDocuments.ts';
import type { ReviewManager } from './reviewManager.ts';

/** Shows where the user is in the review, and enables the keyboard shortcuts during one. */
export class ReviewStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(
    'agentCodeReview.position',
    vscode.StatusBarAlignment.Left,
  );
  private readonly manager: ReviewManager;
  private readonly subscription: vscode.Disposable;

  constructor(manager: ReviewManager) {
    this.manager = manager;
    this.item.name = 'Agent Code Review';
    this.item.command = 'agentCodeReview.changes.focus';
    this.item.tooltip = 'Show the list of changes';
    const update = () => this.update();
    this.subscription = vscode.Disposable.from(
      this.item,
      manager.onDidChange(update),
      vscode.window.onDidChangeActiveTextEditor(update),
      vscode.window.onDidChangeTextEditorSelection(update),
      vscode.window.tabGroups.onDidChangeTabs(update),
      vscode.window.tabGroups.onDidChangeTabGroups(update),
    );
    update();
  }

  dispose(): void {
    this.subscription.dispose();
  }

  private update(): void {
    const uri = activeUri();
    const pending = this.manager.pendingFiles;
    const file = uri && this.manager.file(realUri(uri));
    const reviewing = Boolean(file?.pending && isReviewing());
    void vscode.commands.executeCommand('setContext', 'agentCodeReview.reviewing', reviewing);
    if (!file?.pending) {
      this.item.hide();
      return;
    }

    const parts = [`File ${pending.indexOf(file) + 1} of ${pending.length}`];
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.uri.toString() === file.uri.toString()) {
      const hunks = changesIn(file, editor.document);
      const index = indexOfChangeAt(hunks, editor.selection.active.line, editor.document);
      if (hunks.length > 0) {
        parts.unshift(
          index < 0 ? `${hunks.length} pending` : `Change ${index + 1} of ${hunks.length}`,
        );
      }
    }
    this.item.text = `$(checklist) ${parts.join(' · ')}`;
    this.item.show();
  }
}
