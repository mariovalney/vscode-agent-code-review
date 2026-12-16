import { sep } from 'node:path';
import * as vscode from 'vscode';
import { Git } from './core/git.ts';
import { Exclusions } from './exclusions.ts';
import type { GitApi, GitRepository } from './gitExtension.ts';
import { RepositoryReview, type ReviewFile } from './repositoryReview.ts';
import { ReviewStore } from './store.ts';

/** Keeps one review per open repository and decides when each has to be read again. */
export class ReviewManager implements vscode.Disposable {
  private readonly reviews = new Map<string, vscode.Disposable & { review: RepositoryReview }>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  private readonly exclusions = new Exclusions();
  private readonly git: GitApi;
  private readonly storage: string | undefined;
  private readonly log: vscode.LogOutputChannel;

  constructor(git: GitApi, storage: string | undefined, log: vscode.LogOutputChannel) {
    this.git = git;
    this.storage = storage;
    this.log = log;

    const watcher = vscode.workspace.createFileSystemWatcher('**/*');
    const onFile = (uri: vscode.Uri) => {
      // Commits and index changes are reported by the git extension.
      if (!uri.path.includes('/.git/')) {
        this.reviewFor(uri)?.scheduleRefresh();
      }
    };
    this.subscriptions.push(
      this.changeEmitter,
      this.exclusions,
      this.exclusions.onDidChange(() => {
        for (const review of this.repositories) {
          review.applyExclusions();
        }
      }),
      watcher,
      watcher.onDidChange(onFile),
      watcher.onDidCreate(onFile),
      watcher.onDidDelete(onFile),
      vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (document.uri.scheme === 'file' && contentChanges.length > 0) {
          this.reviewFor(document.uri)?.updateFromDocument(document);
        }
      }),
      vscode.window.onDidChangeWindowState(({ focused }) => focused && this.scheduleRefresh()),
      git.onDidOpenRepository((repository) => this.open(repository)),
      git.onDidCloseRepository((repository) => this.close(repository)),
    );
    for (const repository of git.repositories) {
      this.open(repository);
    }
  }

  dispose(): void {
    for (const entry of this.reviews.values()) {
      entry.dispose();
    }
    vscode.Disposable.from(...this.subscriptions).dispose();
  }

  get repositories(): RepositoryReview[] {
    return [...this.reviews.values()].map((entry) => entry.review);
  }

  get files(): ReviewFile[] {
    return this.repositories.flatMap((review) => review.files);
  }

  get pendingFiles(): ReviewFile[] {
    return this.files.filter((file) => file.pending);
  }

  file(uri: vscode.Uri): ReviewFile | undefined {
    return this.reviewFor(uri)?.file(uri);
  }

  /** The innermost repository that contains the file. */
  reviewFor(uri: vscode.Uri): RepositoryReview | undefined {
    return this.repositories
      .filter((review) => uri.fsPath.startsWith(review.root + sep))
      .reduce<RepositoryReview | undefined>(
        (best, review) => (best && best.root.length > review.root.length ? best : review),
        undefined,
      );
  }

  async refresh(): Promise<void> {
    await Promise.all(this.repositories.map((review) => review.refresh()));
  }

  private scheduleRefresh(): void {
    for (const review of this.repositories) {
      review.scheduleRefresh();
    }
  }

  private open(repository: GitRepository): void {
    const root = repository.rootUri.fsPath;
    if (this.reviews.has(root)) {
      return;
    }
    const review = new RepositoryReview(
      root,
      new Git(this.git.git.path, root),
      new ReviewStore(this.storage, root),
      this.exclusions,
      (error) => this.log.error(error instanceof Error ? error : String(error)),
    );
    const disposable = vscode.Disposable.from(
      review,
      review.onDidChange(() => this.changeEmitter.fire()),
      repository.state.onDidChange(() => review.scheduleRefresh()),
    );
    this.reviews.set(root, { review, dispose: () => disposable.dispose() });
    void review.refresh();
  }

  private close(repository: GitRepository): void {
    const root = repository.rootUri.fsPath;
    this.reviews.get(root)?.dispose();
    this.reviews.delete(root);
    this.changeEmitter.fire();
  }
}
