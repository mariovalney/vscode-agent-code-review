import { relative, sep } from 'node:path';
import * as vscode from 'vscode';
import { ABSENT, type Content, sameContent, textContent } from './core/content.ts';
import type { Git, HeadEntry } from './core/git.ts';
import { computeHunks, type Hunk } from './core/hunks.ts';
import {
  emptyState,
  type FileStatus,
  fileStatus,
  type ReviewState,
  reconcile,
} from './core/review.ts';
import { comparePaths } from './core/tree.ts';
import type { Exclusions } from './exclusions.ts';
import type { ReviewStore } from './store.ts';

/** `excluded` files match a pattern in the settings and need no review. */
export type ReviewFileState = 'pending' | 'approved' | 'excluded';

export interface ReviewFile {
  readonly review: RepositoryReview;
  readonly path: string;
  readonly uri: vscode.Uri;
  readonly status: FileStatus;
  readonly head: Content;
  /** What the user has approved so far; the same as `head` when nothing was. */
  readonly reviewed: Content;
  readonly working: Content;
  readonly state: ReviewFileState;
  readonly pending: boolean;
  /** Changes still pending. Empty when the file can only be reviewed as a whole. */
  readonly hunks: readonly Hunk[];
}

interface HeadVersion {
  readonly oid: string | null;
  readonly content: Content;
}

const REFRESH_DELAY = 250;
const CONCURRENCY = 8;

/** The review of everything uncommitted in one repository. */
export class RepositoryReview implements vscode.Disposable {
  readonly root: string;
  private readonly git: Git;
  private readonly store: ReviewStore;
  private readonly exclusions: Exclusions;
  private readonly onError: (error: unknown) => void;

  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changeEmitter.event;

  private state: ReviewState = emptyState();
  private loaded = false;
  private heads = new Map<string, HeadVersion>();
  private fileMap = new Map<string, ReviewFile>();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stale = false;

  constructor(
    root: string,
    git: Git,
    store: ReviewStore,
    exclusions: Exclusions,
    onError: (error: unknown) => void,
  ) {
    this.root = root;
    this.git = git;
    this.store = store;
    this.exclusions = exclusions;
    this.onError = onError;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.changeEmitter.dispose();
  }

  get files(): ReviewFile[] {
    // Follows the order of the known paths, as files come and go while the user types.
    return [...this.heads.keys()].flatMap((path) => this.fileMap.get(path) ?? []);
  }

  file(uri: vscode.Uri): ReviewFile | undefined {
    return this.fileMap.get(this.pathOf(uri));
  }

  pathOf(uri: vscode.Uri): string {
    return relative(this.root, uri.fsPath).split(sep).join('/');
  }

  /** Committed text of a file that may have nothing left to review. */
  async committedText(path: string): Promise<string> {
    const commit = await this.git.headCommit();
    const entry = (await this.git.headEntries(commit, [path])).get(path);
    const content = commit && entry ? await this.git.readHead(commit, path, entry) : ABSENT;
    return content.kind === 'text' ? content.text : '';
  }

  /** Groups bursts of events, without letting a constant stream of them postpone the refresh. */
  scheduleRefresh(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.refresh();
    }, REFRESH_DELAY);
  }

  /** Reads the repository again. Calls made during a refresh share one more run after it. */
  refresh(): Promise<void> {
    this.stale = true;
    this.running ??= this.refreshUntilFresh().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async refreshUntilFresh(): Promise<void> {
    while (this.stale) {
      this.stale = false;
      try {
        await this.readRepository();
      } catch (error) {
        this.onError(error);
      }
    }
  }

  private async readRepository(): Promise<void> {
    if (!this.loaded) {
      this.state = await this.store.load();
      this.loaded = true;
    }

    const commit = await this.git.headCommit();
    const paths = (await this.git.changedPaths()).sort(comparePaths);
    const entries = await this.git.headEntries(commit, paths);
    // Filled in advance because the reads below finish in any order.
    const heads = new Map<string, HeadVersion>(
      paths.map((path) => [path, { oid: null, content: ABSENT }]),
    );
    const workings = new Map<string, Content>();
    await forEachLimited(paths, async (path) => {
      heads.set(path, await this.readHead(commit, path, entries.get(path)));
      workings.set(path, await this.git.readWorking(path));
    });

    // From here on nothing is awaited, so an approval made meanwhile is not lost.
    this.heads = heads;
    const oids = new Map(paths.map((path) => [path, heads.get(path)?.oid ?? null]));
    if (reconcile(this.state, commit, oids)) {
      this.save();
    }
    const documents = openDocuments();
    const files = new Map<string, ReviewFile>();
    for (const path of paths) {
      const document = documents.get(this.uriOf(path).toString());
      const working = document ? textContent(document.getText()) : workings.get(path);
      const file = working && this.buildFile(path, working);
      if (file) {
        files.set(path, file);
      }
    }
    this.fileMap = files;
    this.changeEmitter.fire();
  }

  private async readHead(
    commit: string | null,
    path: string,
    entry: HeadEntry | undefined,
  ): Promise<HeadVersion> {
    if (!commit || !entry) {
      return { oid: null, content: ABSENT };
    }
    const known = this.heads.get(path);
    if (known?.oid === entry.oid) {
      return known;
    }
    return { oid: entry.oid, content: await this.git.readHead(commit, path, entry) };
  }

  private buildFile(path: string, working: Content): ReviewFile | undefined {
    const head = this.heads.get(path)?.content ?? ABSENT;
    const status = fileStatus(head, working);
    if (!status) {
      return undefined;
    }
    const reviewed = this.state.files[path]?.reviewed ?? head;
    const previous = this.fileMap.get(path);
    const uri = this.uriOf(path);
    const excluded = this.exclusions.isExcluded(uri, this.root);
    const unchanged =
      previous &&
      (previous.state === 'excluded') === excluded &&
      identical(previous.reviewed, reviewed) &&
      identical(previous.working, working);
    let state: ReviewFileState = 'excluded';
    if (unchanged) {
      state = previous.state;
    } else if (!excluded) {
      state = sameContent(reviewed, working) ? 'approved' : 'pending';
    }
    return {
      review: this,
      path,
      uri,
      status,
      head,
      reviewed,
      working,
      state,
      pending: state === 'pending',
      hunks: unchanged
        ? previous.hunks
        : state === 'pending'
          ? pendingHunks(reviewed, working)
          : [],
    };
  }

  /** Sorts the files again after the exclusions changed. */
  applyExclusions(): void {
    for (const file of this.files) {
      this.replaceFile(file.path, file.working, false);
    }
    this.changeEmitter.fire();
  }

  /** Takes in unsaved edits of a file that is already known to differ from HEAD. */
  updateFromDocument(document: vscode.TextDocument): void {
    const path = this.pathOf(document.uri);
    if (this.heads.has(path)) {
      this.replaceFile(path, textContent(document.getText()));
    }
  }

  /** Records what the user has reviewed in the given files, as they were when shown. */
  async approve(files: readonly ReviewFile[]): Promise<void> {
    await this.setReviewed(files.map((file) => ({ file, reviewed: file.working })));
    await this.stageApproved(files);
  }

  markPending(files: readonly ReviewFile[]): Promise<void> {
    return this.setReviewed(files.map((file) => ({ file, reviewed: undefined })));
  }

  async approveText(file: ReviewFile, reviewed: string): Promise<void> {
    await this.setReviewed([{ file, reviewed: textContent(reviewed) }]);
    await this.stageApproved([file]);
  }

  /**
   * Stages the files that have nothing pending left, if the user wants that. Git stages what is on
   * disk, so a file with unsaved edits, or written again since it was shown, is left out.
   */
  private async stageApproved(files: readonly ReviewFile[]): Promise<void> {
    const enabled = vscode.workspace
      .getConfiguration('agentCodeReview', vscode.Uri.file(this.root))
      .get<boolean>('stageOnApprove', false);
    if (!enabled) {
      return;
    }
    const paths: string[] = [];
    await forEachLimited([...files], async ({ path }) => {
      const file = this.fileMap.get(path);
      if (file?.state === 'approved') {
        const onDisk = await this.git.readWorking(path);
        if (sameContent(onDisk, file.working)) {
          paths.push(path);
        }
      }
    });
    if (paths.length > 0) {
      await this.git.stage(paths);
    }
  }

  restoreFromHead(file: ReviewFile): Promise<void> {
    return this.git.restoreFromHead(file.path);
  }

  private async setReviewed(
    changes: { file: ReviewFile; reviewed: Content | undefined }[],
  ): Promise<void> {
    for (const { file, reviewed } of changes) {
      if (reviewed) {
        const headOid = this.heads.get(file.path)?.oid ?? null;
        this.state.files[file.path] = { headOid, reviewed };
      } else {
        delete this.state.files[file.path];
      }
      const current = this.fileMap.get(file.path);
      const updated = current && this.buildFile(file.path, current.working);
      if (updated) {
        this.fileMap.set(file.path, updated);
      }
    }
    this.changeEmitter.fire();
    await this.save();
  }

  private replaceFile(path: string, working: Content, notify = true): void {
    const file = this.buildFile(path, working);
    if (file) {
      this.fileMap.set(path, file);
    } else {
      this.fileMap.delete(path);
    }
    if (notify) {
      this.changeEmitter.fire();
    }
  }

  private save(): Promise<void> {
    return this.store.save(this.state).catch(this.onError);
  }

  private uriOf(path: string): vscode.Uri {
    return vscode.Uri.joinPath(vscode.Uri.file(this.root), path);
  }
}

function pendingHunks(reviewed: Content, working: Content): Hunk[] {
  return reviewed.kind === 'text' && working.kind === 'text'
    ? computeHunks(reviewed.text, working.text)
    : [];
}

function identical(a: Content, b: Content): boolean {
  if (a.kind === 'text' && b.kind === 'text') {
    return a.text === b.text;
  }
  return sameContent(a, b);
}

function openDocuments(): Map<string, vscode.TextDocument> {
  // Only unsaved documents: a saved one may lag behind what the agent has just written to disk.
  const documents = vscode.workspace.textDocuments.filter((document) => document.isDirty);
  return new Map(documents.map((document) => [document.uri.toString(), document]));
}

async function forEachLimited<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  const worker = async () => {
    for (const item of queue) {
      await run(item);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}
