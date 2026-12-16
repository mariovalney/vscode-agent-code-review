import * as vscode from 'vscode';
import type { ChangesView } from './changesView.ts';
import { openChanges } from './reviewDocuments.ts';
import type { ReviewManager } from './reviewManager.ts';
import { isEnabled } from './settings.ts';

/**
 * Whoever opens a file, such as an agent through a link in its chat, usually goes on to select a
 * line in it. The review has to wait for that to open in the same place.
 */
const SELECTION_DELAY = 100;

/** Shows the review instead of the regular editor when a file with pending changes is opened. */
export class ReviewOpener implements vscode.Disposable {
  private readonly manager: ReviewManager;
  private readonly view: ChangesView;
  private readonly subscription: vscode.Disposable;
  /** What each editor group was showing, to tell opening a file from other changes to its tab. */
  private shown = activeFiles();
  /** Files the user asked to see in the regular editor, for as long as they are open. */
  private readonly regular = new Set<string>();

  constructor(manager: ReviewManager, view: ChangesView) {
    this.manager = manager;
    this.view = view;
    this.subscription = vscode.window.tabGroups.onDidChangeTabs(({ closed }) =>
      this.onTabs(closed),
    );
  }

  dispose(): void {
    this.subscription.dispose();
  }

  async openRegular(uri: vscode.Uri): Promise<void> {
    this.regular.add(uri.toString());
    await vscode.commands.executeCommand('vscode.open', uri);
  }

  private onTabs(closed: readonly vscode.Tab[]): void {
    const before = this.shown;
    this.shown = activeFiles();
    for (const key of this.regular) {
      if (closed.some((tab) => isTabOf(tab, key)) && !isOpen(key)) {
        this.regular.delete(key);
      }
    }
    for (const [column, uri] of this.shown) {
      if (before.get(column)?.toString() !== uri.toString() && this.shouldReview(uri)) {
        setTimeout(() => void this.review(uri, column), SELECTION_DELAY);
      }
    }
  }

  private shouldReview(uri: vscode.Uri): boolean {
    const wanted =
      isEnabled('openPendingFilesInReview', this.view) && !this.regular.has(uri.toString());
    const file = wanted ? this.manager.file(uri) : undefined;
    return Boolean(
      file?.pending && file.reviewed.kind !== 'opaque' && file.working.kind === 'text',
    );
  }

  private async review(uri: vscode.Uri, column: vscode.ViewColumn): Promise<void> {
    const tab = vscode.window.tabGroups.all.find((group) => group.viewColumn === column)?.activeTab;
    const file = this.manager.file(uri);
    // The user may have moved on during the delay.
    if (!tab || !isTabOf(tab, uri.toString()) || !file?.pending) {
      return;
    }
    const editor = vscode.window.visibleTextEditors.find(
      (candidate) =>
        candidate.viewColumn === column && candidate.document.uri.toString() === uri.toString(),
    );
    const position = editor?.selection;
    const chosen = position && !(position.isEmpty && position.active.isEqual(ORIGIN));
    await openChanges(file, { viewColumn: column, ...(chosen && { selection: position }) });

    // A preview tab is replaced by the diff. Others would stay behind it.
    const left = vscode.window.tabGroups.all
      .find((group) => group.viewColumn === column)
      ?.tabs.find((candidate) => isTabOf(candidate, uri.toString()));
    if (left && !left.isPinned && !left.isDirty && !left.isActive) {
      await vscode.window.tabGroups.close(left, true);
    }
  }
}

const ORIGIN = new vscode.Position(0, 0);

function isTabOf(tab: vscode.Tab, uri: string): boolean {
  return tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri;
}

function isOpen(uri: string): boolean {
  return vscode.window.tabGroups.all.some(({ tabs }) => tabs.some((tab) => isTabOf(tab, uri)));
}

/** The file in front in each editor group, leaving out diffs and anything else. */
function activeFiles(): Map<vscode.ViewColumn, vscode.Uri> {
  const files = new Map<vscode.ViewColumn, vscode.Uri>();
  for (const { activeTab, viewColumn } of vscode.window.tabGroups.all) {
    if (activeTab?.input instanceof vscode.TabInputText && activeTab.input.uri.scheme === 'file') {
      files.set(viewColumn, activeTab.input.uri);
    }
  }
  return files;
}
