import * as vscode from 'vscode';
import { anchorLine, changesIn } from './changes.ts';
import type { Hunk } from './core/hunks.ts';
import { REVIEW_SCHEME } from './reviewDocuments.ts';
import type { ReviewManager } from './reviewManager.ts';
import { onDidChangeShowsChangesInEditor, showsChangesInEditor } from './settings.ts';

const color = (id: string) => new vscode.ThemeColor(id);

/**
 * Marks the pending changes in regular editors, if the user wants that. Extensions cannot insert the removed lines there,
 * so a note says how many there were and shows them on hover.
 */
export class EditorDecorations implements vscode.Disposable {
  private readonly added = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: color('diffEditor.insertedLineBackground'),
    overviewRulerColor: color('editorOverviewRuler.addedForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Full,
  });
  private readonly removed = vscode.window.createTextEditorDecorationType({
    overviewRulerColor: color('editorOverviewRuler.deletedForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Full,
    after: {
      color: color('gitDecoration.deletedResourceForeground'),
      backgroundColor: color('diffEditor.removedLineBackground'),
      margin: '0 0 0 2em',
    },
  });
  private readonly manager: ReviewManager;
  private readonly subscription: vscode.Disposable;

  constructor(manager: ReviewManager) {
    this.manager = manager;
    const update = () => this.update();
    this.subscription = vscode.Disposable.from(
      this.added,
      this.removed,
      manager.onDidChange(update),
      vscode.window.onDidChangeVisibleTextEditors(update),
      vscode.window.tabGroups.onDidChangeTabs(update),
      onDidChangeShowsChangesInEditor(update),
    );
    update();
  }

  dispose(): void {
    this.subscription.dispose();
  }

  private update(): void {
    const inline = !vscode.workspace.getConfiguration('diffEditor').get('renderSideBySide', true);
    for (const editor of vscode.window.visibleTextEditors) {
      const { document } = editor;
      if (document.uri.scheme === REVIEW_SCHEME) {
        // Inline, the old line numbers would be a second column beside those of the file.
        if (inline && editor.options.lineNumbers !== vscode.TextEditorLineNumbersStyle.Off) {
          editor.options = { lineNumbers: vscode.TextEditorLineNumbersStyle.Off };
        }
      } else if (document.uri.scheme === 'file') {
        this.decorate(editor);
      }
    }
  }

  private decorate(editor: vscode.TextEditor): void {
    const { document } = editor;
    const shown = showsChangesInEditor(document.uri) && !isInDiff(editor);
    const file = shown ? this.manager.file(document.uri) : undefined;
    const hunks = file ? changesIn(file, document) : [];
    editor.setDecorations(
      this.added,
      hunks
        .filter((hunk) => hunk.newLines.length > 0)
        .map((hunk) => new vscode.Range(hunk.newStart, 0, lastLine(hunk), 0)),
    );
    editor.setDecorations(
      this.removed,
      hunks.filter((hunk) => hunk.oldLines.length > 0).map((hunk) => removedNote(hunk, document)),
    );
  }
}

function lastLine(hunk: Hunk): number {
  return hunk.newStart + hunk.newLines.length - 1;
}

function removedNote(hunk: Hunk, document: vscode.TextDocument): vscode.DecorationOptions {
  const count = hunk.oldLines.length;
  const hoverMessage = new vscode.MarkdownString();
  hoverMessage.appendCodeblock(hunk.oldLines.join('\n'), document.languageId);
  return {
    range: document.lineAt(anchorLine(hunk, document)).range,
    hoverMessage,
    renderOptions: {
      after: { contentText: ` −${count} ${count === 1 ? 'line' : 'lines'} ` },
    },
  };
}

/** A diff already colours its changes, and shows the file through an editor like any other. */
function isInDiff(editor: vscode.TextEditor): boolean {
  const uri = editor.document.uri.toString();
  return vscode.window.tabGroups.all.some(
    ({ activeTab, viewColumn }) =>
      activeTab?.input instanceof vscode.TabInputTextDiff &&
      activeTab.input.modified.toString() === uri &&
      (editor.viewColumn === undefined || editor.viewColumn === viewColumn),
  );
}
