import * as vscode from 'vscode';
import { computeHunks, type Hunk } from './core/hunks.ts';
import type { ReviewFile } from './repositoryReview.ts';

/**
 * The pending changes as they are on screen. They come from the document and not from the last
 * refresh, so the positions are right even while the user is typing.
 */
export function changesIn(file: ReviewFile, document: vscode.TextDocument): Hunk[] {
  return file.pending && file.reviewed.kind === 'text'
    ? computeHunks(file.reviewed.text, document.getText())
    : [];
}

/** The line that stands for a change. A pure deletion has none, so it uses the one after it. */
export function anchorLine(hunk: Hunk, document: vscode.TextDocument): number {
  return Math.min(hunk.newStart, document.lineCount - 1);
}

export function indexOfChangeAt(
  hunks: readonly Hunk[],
  line: number,
  document: vscode.TextDocument,
): number {
  return hunks.findIndex((hunk) => {
    const start = anchorLine(hunk, document);
    return line >= start && line < start + Math.max(hunk.newLines.length, 1);
  });
}

export function goToChange(editor: vscode.TextEditor, hunk: Hunk): void {
  const start = anchorLine(hunk, editor.document);
  const end = Math.max(start, start + hunk.newLines.length - 1);
  editor.selection = new vscode.Selection(start, 0, start, 0);
  editor.revealRange(
    new vscode.Range(start, 0, end, 0),
    vscode.TextEditorRevealType.InCenterIfOutsideViewport,
  );
}

/** Addition and removal counts of what is pending, as shown next to each file. */
export function pendingCounts(file: ReviewFile): string {
  let added = 0;
  let removed = 0;
  if (file.reviewed.kind === 'absent' && file.working.kind === 'text') {
    added = countLines(file.working.text);
  } else if (file.working.kind === 'absent' && file.reviewed.kind === 'text') {
    removed = countLines(file.reviewed.text);
  }
  for (const hunk of file.hunks) {
    added += hunk.newLines.length;
    removed += hunk.oldLines.length;
  }
  return [added && `+${added}`, removed && `−${removed}`].filter(Boolean).join(' ');
}

function countLines(text: string): number {
  return text.replace(/\r?\n$/, '').split('\n').length;
}
