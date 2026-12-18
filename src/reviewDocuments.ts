import * as vscode from 'vscode';
import type { Content } from './core/content.ts';
import type { ReviewFile, ReviewFileState } from './repositoryReview.ts';
import type { ReviewManager } from './reviewManager.ts';

export const REVIEW_SCHEME = 'agent-code-review';

type Version = 'head' | 'reviewed' | 'empty';

function versionUri(file: vscode.Uri, version: Version): vscode.Uri {
  return file.with({ scheme: REVIEW_SCHEME, query: version });
}

/** The real file behind one of the read-only documents of a diff. */
export function realUri(uri: vscode.Uri): vscode.Uri {
  return uri.scheme === REVIEW_SCHEME ? uri.with({ scheme: 'file', query: '' }) : uri;
}

export function activeUri(): vscode.Uri | undefined {
  const input = activeInput();
  if (input instanceof vscode.TabInputTextDiff) {
    return input.modified;
  }
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
    return input.uri;
  }
  return undefined;
}

/** Whether the active tab is one of the diffs opened by this extension. */
export function isReviewing(): boolean {
  return isReview(activeInput());
}

/** Whether a file is in front in one of those diffs, in any editor group. */
export function isInReview(uri: vscode.Uri): boolean {
  return vscode.window.tabGroups.all.some(({ activeTab }) => {
    const input = activeTab?.input;
    return isReview(input) && input.modified.toString() === uri.toString();
  });
}

function isReview(input: unknown): input is vscode.TabInputTextDiff {
  return input instanceof vscode.TabInputTextDiff && input.original.scheme === REVIEW_SCHEME;
}

function activeInput(): unknown {
  return vscode.window.tabGroups.activeTabGroup.activeTab?.input;
}

/**
 * Serves the left side of the review diffs. As changes are approved they move into it, so they
 * stop being shown as differences.
 */
export class ReviewDocuments implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;
  private readonly manager: ReviewManager;
  private readonly subscription: vscode.Disposable;

  constructor(manager: ReviewManager) {
    this.manager = manager;
    this.subscription = vscode.Disposable.from(
      this.emitter,
      vscode.workspace.registerTextDocumentContentProvider(REVIEW_SCHEME, this),
      manager.onDidChange(() => {
        for (const { uri } of vscode.workspace.textDocuments) {
          if (uri.scheme === REVIEW_SCHEME) {
            this.emitter.fire(uri);
          }
        }
      }),
    );
  }

  dispose(): void {
    this.subscription.dispose();
  }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const version = uri.query as Version;
    if (version === 'empty') {
      return '';
    }
    const target = realUri(uri);
    const file = this.manager.file(target);
    if (file) {
      return textOf(version === 'head' ? file.head : file.reviewed);
    }
    // Nothing left to review: the file is back to what is committed.
    const review = this.manager.reviewFor(target);
    return (await review?.committedText(review.pathOf(target))) ?? '';
  }
}

function textOf(content: Content): string {
  return content.kind === 'text' ? content.text : '';
}

const TITLES: Record<ReviewFileState, string> = {
  pending: 'Review',
  approved: 'Approved',
  excluded: 'Excluded',
};

/** Opens what is pending in a file, or everything uncommitted if nothing is. */
export async function openChanges(
  file: ReviewFile,
  options?: vscode.TextDocumentShowOptions,
): Promise<void> {
  const name = file.path.slice(file.path.lastIndexOf('/') + 1);
  const before = file.pending ? file.reviewed : file.head;
  if (before.kind === 'opaque' || file.working.kind === 'opaque') {
    if (file.working.kind === 'absent') {
      vscode.window.showInformationMessage(`${name} was deleted and has no text to show.`);
    } else {
      await vscode.commands.executeCommand('vscode.open', file.uri);
    }
    return;
  }
  // Starts on the first change, so the keyboard shortcuts act on it right away.
  const line = file.hunks[0]?.newStart ?? 0;
  await vscode.commands.executeCommand(
    'vscode.diff',
    versionUri(file.uri, file.pending ? 'reviewed' : 'head'),
    file.working.kind === 'absent' ? versionUri(file.uri, 'empty') : file.uri,
    `${name} (${TITLES[file.state]})`,
    {
      preview: true,
      selection: new vscode.Range(line, 0, line, 0),
      ...options,
    } satisfies vscode.TextDocumentShowOptions,
  );
}
