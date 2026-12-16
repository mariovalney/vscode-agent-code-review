import * as vscode from 'vscode';
import { changesIn, goToChange, indexOfChangeAt } from './changes.ts';
import { type ChangesNode, type ChangesView, filesOf } from './changesView.ts';
import { sameContent, splitLines } from './core/content.ts';
import { applyHunk, computeHunks, type Hunk, hunkKey, revertEdit } from './core/hunks.ts';
import type { RepositoryReview, ReviewFile } from './repositoryReview.ts';
import { activeUri, openChanges, realUri } from './reviewDocuments.ts';
import type { ReviewManager } from './reviewManager.ts';
import type { ReviewOpener } from './reviewOpener.ts';
import { isEnabled } from './settings.ts';

type Target = vscode.Uri | ChangesNode | undefined;

const APPROVE_FILE = 'agentCodeReview.approveFile';
const REJECT_FILE = 'agentCodeReview.rejectFile';

/** Files named in a confirmation before it gets too tall. */
const MAX_LISTED = 10;

/** Something the user should know about, as opposed to a defect. */
class ReviewError extends Error {}

export function registerCommands(
  manager: ReviewManager,
  view: ChangesView,
  opener: ReviewOpener,
  log: vscode.LogOutputChannel,
): vscode.Disposable {
  const register = <Args extends unknown[]>(
    name: string,
    run: (...args: Args) => Thenable<unknown>,
  ) =>
    vscode.commands.registerCommand(`agentCodeReview.${name}`, async (...args: Args) => {
      try {
        await run(...args);
      } catch (error) {
        if (!(error instanceof ReviewError)) {
          log.error(error instanceof Error ? error : String(error));
        }
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      }
    });

  const filesFor = (target: Target, selection?: ChangesNode[]): ReviewFile[] => {
    if (target && 'kind' in target) {
      const nodes = selection?.length ? selection : [target];
      // Nodes hold files as they were when listed, so look them up again. A selection may include
      // both a folder and files in it.
      const files = nodes.flatMap(filesOf).flatMap((file) => manager.file(file.uri) ?? []);
      return [...new Set(files)];
    }
    const uri = target ?? activeUri();
    const file = uri && manager.file(realUri(uri));
    if (!file) {
      throw new ReviewError('This file has no uncommitted changes to review.');
    }
    return [file];
  };

  /**
   * To be called before a decision about a file. The result, called after it, opens the next
   * pending file if nothing is left in this one. The order is taken first because a rejected file
   * may leave the list.
   */
  const planNextFile = (uri: vscode.Uri | undefined): (() => Promise<void>) => {
    const current = uri && manager.file(realUri(uri));
    if (!current?.pending) {
      return async () => {};
    }
    const pending = manager.pendingFiles;
    const index = pending.indexOf(current);
    const queue = [...pending.slice(index + 1), ...pending.slice(0, index)];
    return async () => {
      if (isEnabled('goToNextChange', view) && !manager.file(current.uri)?.pending) {
        const next = queue.map((file) => manager.file(file.uri)).find((file) => file?.pending);
        if (next) {
          await openChanges(next);
        }
      }
    };
  };

  return vscode.Disposable.from(
    register('refresh', () => manager.refresh()),
    register('viewAsTree', () => view.setLayout('tree')),
    register('viewAsList', () => view.setLayout('list')),

    register('openChange', async (target: Target) => {
      for (const file of filesFor(target)) {
        await openChanges(file);
      }
    }),

    register('openFile', async (target: Target) => {
      for (const file of filesFor(target)) {
        if (file.working.kind === 'absent') {
          throw new ReviewError('This file was deleted.');
        }
        await opener.openRegular(file.uri);
      }
    }),

    register('openNext', () => openPending(manager, 1)),
    register('openPrevious', () => openPending(manager, -1)),

    register('approveAll', () =>
      byReview(manager.pendingFiles, (review, files) => review.approve(files)),
    ),

    // Folders share the behaviour of files, under commands of their own for the sake of the titles.
    ...['approveFile', 'approveFolder'].map((name) =>
      register(name, async (target: Target, selection?: ChangesNode[]) => {
        const files = filesFor(target, selection);
        if (!includesFolder(target, selection) || (await confirmApprove(files))) {
          const goOn = planNextFile(activeUri());
          await byReview(files, (review, own) => review.approve(own));
          await goOn();
        }
      }),
    ),
    ...['markPending', 'markFolderPending'].map((name) =>
      register(name, (target: Target, selection?: ChangesNode[]) =>
        byReview(filesFor(target, selection), (review, files) => review.markPending(files)),
      ),
    ),
    ...['rejectFile', 'rejectFolder'].map((name) =>
      register(name, async (target: Target, selection?: ChangesNode[]) => {
        const files = filesFor(target, selection);
        const goOn = planNextFile(activeUri());
        await rejectFiles(files);
        await goOn();
      }),
    ),
    register('rejectAll', () => rejectFiles(manager.files)),

    // The same actions as a text label, which the editor title only uses without an icon.
    register('approveActiveFile', () => vscode.commands.executeCommand(APPROVE_FILE)),
    register('rejectActiveFile', () => vscode.commands.executeCommand(REJECT_FILE)),

    register('approveChange', async (uri?: vscode.Uri, key?: string) => {
      const { file, document, reviewed, hunk } = findChange(manager, uri, key);
      const goOn = planNextFile(file.uri);
      await file.review.approveText(file, applyHunk(reviewed, hunk));
      if (isEnabled('goToNextChange', view)) {
        goToChangeAfter(manager, document, hunk);
      }
      await goOn();
    }),

    register('rejectChange', async (uri?: vscode.Uri, key?: string) => {
      const { file, document, hunk } = findChange(manager, uri, key);
      const goOn = planNextFile(file.uri);
      await revertHunks(document, [hunk]);
      if (isEnabled('goToNextChange', view)) {
        goToChangeAfter(manager, document, hunk);
      }
      await goOn();
    }),

    register('nextChange', async (uri?: vscode.Uri, key?: string) => {
      stepChange(manager, 1, uri, key);
    }),
    register('previousChange', async (uri?: vscode.Uri, key?: string) => {
      stepChange(manager, -1, uri, key);
    }),
  );
}

/** Opens the pending file after or before the active one, going around at the ends. */
async function openPending(manager: ReviewManager, step: 1 | -1): Promise<void> {
  const active = activeUri();
  const current = active && manager.file(realUri(active));
  const files = manager.files.filter((file) => file.pending || file === current);
  const index = current ? files.indexOf(current) : step > 0 ? -1 : 0;
  const next = files.at((index + step) % files.length);
  if (next?.pending) {
    await openChanges(next);
  } else {
    vscode.window.showInformationMessage('All changes are approved.');
  }
}

function editorOf(document: vscode.TextDocument): vscode.TextEditor | undefined {
  const { activeTextEditor, visibleTextEditors } = vscode.window;
  return activeTextEditor?.document === document
    ? activeTextEditor
    : visibleTextEditors.find((editor) => editor.document === document);
}

/** Moves on once a change is dealt with, going back to the first one after the last. */
function goToChangeAfter(manager: ReviewManager, document: vscode.TextDocument, done: Hunk): void {
  const editor = editorOf(document);
  const file = manager.file(document.uri);
  const hunks = file ? changesIn(file, document) : [];
  const next = hunks.find((hunk) => hunk.newStart >= done.newStart) ?? hunks[0];
  if (editor && next) {
    goToChange(editor, next);
  }
}

function stepChange(manager: ReviewManager, step: 1 | -1, uri?: vscode.Uri, key?: string): void {
  const { file, document } = findDocument(manager, uri);
  const editor = editorOf(document);
  const hunks = changesIn(file, document);
  if (!editor || hunks.length === 0) {
    return;
  }
  const line = editor.selection.active.line;
  const index =
    key === undefined
      ? indexOfChangeAt(hunks, line, document)
      : hunks.findIndex((hunk) => hunkKey(hunk) === key);
  const target =
    index >= 0
      ? hunks.at((index + step) % hunks.length)
      : step > 0
        ? (hunks.find((hunk) => hunk.newStart > line) ?? hunks[0])
        : (hunks.findLast((hunk) => hunk.newStart < line) ?? hunks.at(-1));
  if (target) {
    goToChange(editor, target);
  }
}

function findDocument(manager: ReviewManager, uri?: vscode.Uri) {
  const document = uri
    ? vscode.workspace.textDocuments.find((open) => open.uri.toString() === uri.toString())
    : vscode.window.activeTextEditor?.document;
  const file = document && manager.file(document.uri);
  if (!document || !file?.pending) {
    throw new ReviewError('There is no pending change here.');
  }
  return { document, file };
}

/** Finds the change a button refers to or, without a key, the one at the cursor. */
function findChange(manager: ReviewManager, uri?: vscode.Uri, key?: string) {
  const { document, file } = findDocument(manager, uri);
  if (file.reviewed.kind !== 'text') {
    throw new ReviewError('This file can only be approved or rejected as a whole.');
  }

  const hunks = changesIn(file, document);
  const line = editorOf(document)?.selection.active.line ?? 0;
  const hunk =
    key === undefined
      ? hunks[indexOfChangeAt(hunks, line, document)]
      : hunks.find((candidate) => hunkKey(candidate) === key);
  if (!hunk) {
    throw new ReviewError(
      key === undefined
        ? 'There is no pending change at the cursor.'
        : 'This change was modified in the meantime. Review it again.',
    );
  }
  return { file, document, reviewed: file.reviewed.text, hunk };
}

async function byReview(
  files: readonly ReviewFile[],
  run: (review: RepositoryReview, files: ReviewFile[]) => Promise<void>,
): Promise<void> {
  for (const review of new Set(files.map((file) => file.review))) {
    await run(
      review,
      files.filter((file) => file.review === review),
    );
  }
}

async function rejectFiles(files: ReviewFile[]): Promise<void> {
  const pending = files.filter((file) => file.pending);
  if (pending.length > 0 && (await confirmReject(pending))) {
    for (const file of pending) {
      await rejectFile(file);
    }
    await byReview(pending, (review) => review.refresh());
  }
}

function includesFolder(target: Target, selection: ChangesNode[] = []): boolean {
  const nodes = target && 'kind' in target ? [target, ...selection] : selection;
  return nodes.some((node) => node.kind !== 'file');
}

/** Folders are approved without looking at each file, so it takes more than one click. */
async function confirmApprove(files: ReviewFile[]): Promise<boolean> {
  const subject = files.length === 1 ? files[0]?.path : `all ${files.length} files`;
  const choice = await vscode.window.showWarningMessage(
    `Approve the pending changes in ${subject}?`,
    {
      modal: true,
      detail: files
        .map((file) => file.path)
        .slice(0, MAX_LISTED)
        .join('\n'),
    },
    'Approve',
  );
  return choice === 'Approve';
}

async function confirmReject(files: ReviewFile[]): Promise<boolean> {
  const added = files.filter((file) => file.reviewed.kind === 'absent').length;
  const subject = files.length === 1 ? files[0]?.path : `${files.length} files`;
  const choice = await vscode.window.showWarningMessage(
    `Reject the pending changes in ${subject}?`,
    {
      modal: true,
      detail: [
        'What you have not approved goes back to the last reviewed version.',
        added > 0 && (files.length === 1 ? 'The new file is deleted.' : 'New files are deleted.'),
      ]
        .filter(Boolean)
        .join(' '),
    },
    'Reject',
  );
  return choice === 'Reject';
}

async function rejectFile(file: ReviewFile): Promise<void> {
  const { reviewed, working } = file;
  if (reviewed.kind === 'text' && working.kind === 'text') {
    const document = await vscode.workspace.openTextDocument(file.uri);
    await revertHunks(document, computeHunks(reviewed.text, document.getText()));
  } else if (reviewed.kind === 'absent') {
    const edit = new vscode.WorkspaceEdit();
    edit.deleteFile(file.uri, { ignoreIfNotExists: true });
    await apply(edit);
  } else if (sameContent(reviewed, file.head)) {
    await file.review.restoreFromHead(file);
  } else if (reviewed.kind === 'text') {
    await vscode.workspace.fs.writeFile(file.uri, Buffer.from(reviewed.text));
  } else {
    throw new ReviewError(
      `${file.path} is not text, so the version you approved was not kept and cannot be restored.`,
    );
  }
}

async function revertHunks(document: vscode.TextDocument, hunks: Hunk[]): Promise<void> {
  const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const lines = splitLines(document.getText());
  const edit = new vscode.WorkspaceEdit();
  for (const hunk of hunks) {
    const { startLine, startCharacter, endLine, endCharacter, text } = revertEdit(lines, hunk, eol);
    const range = new vscode.Range(startLine, startCharacter, endLine, endCharacter);
    edit.replace(document.uri, range, text);
  }
  // Edits the user had not saved stay unsaved.
  const save = !document.isDirty;
  await apply(edit);
  if (save) {
    await document.save();
  }
}

async function apply(edit: vscode.WorkspaceEdit): Promise<void> {
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new ReviewError('VS Code could not apply the change. Try again.');
  }
}
