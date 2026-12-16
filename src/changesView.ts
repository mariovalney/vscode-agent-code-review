import { basename, posix } from 'node:path';
import * as vscode from 'vscode';
import { pendingCounts } from './changes.ts';
import { buildTree, type Folder, filesIn } from './core/tree.ts';
import type { RepositoryReview, ReviewFile, ReviewFileState } from './repositoryReview.ts';
import type { ReviewManager } from './reviewManager.ts';

interface RepositoryNode {
  readonly kind: 'repository';
  readonly review: RepositoryReview;
}

interface GroupNode {
  readonly kind: 'group';
  readonly review: RepositoryReview;
  readonly state: ReviewFileState;
}

interface FolderNode {
  readonly kind: 'folder';
  readonly review: RepositoryReview;
  readonly state: ReviewFileState;
  readonly folder: Folder<ReviewFile>;
}

export interface FileNode {
  readonly kind: 'file';
  readonly file: ReviewFile;
}

export type ChangesNode = RepositoryNode | GroupNode | FolderNode | FileNode;

/** Every file a node of the list stands for. */
export function filesOf(node: ChangesNode): ReviewFile[] {
  switch (node.kind) {
    case 'repository':
      return node.review.files;
    case 'group':
      return node.review.files.filter((file) => file.state === node.state);
    case 'folder':
      return filesIn(node.folder);
    case 'file':
      return [node.file];
  }
}

const GROUPS: Record<ReviewFileState, string> = {
  pending: 'Pending',
  approved: 'Approved',
  excluded: 'Excluded',
};

type Layout = 'tree' | 'list';

const LAYOUT_KEY = 'layout';

/**
 * Lists every uncommitted file, split by review status and not by what is staged. The list in the
 * Explorer only shows if the user turns it on, as decided by the manifest.
 */
export class ChangesView implements vscode.TreeDataProvider<ChangesNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  private readonly manager: ReviewManager;
  private readonly memento: vscode.Memento;
  private readonly main: vscode.TreeView<ChangesNode>;
  private readonly explorer: vscode.TreeView<ChangesNode>;
  private readonly subscription: vscode.Disposable;

  constructor(manager: ReviewManager, memento: vscode.Memento) {
    this.manager = manager;
    this.memento = memento;
    const options = { treeDataProvider: this, canSelectMany: true };
    this.main = vscode.window.createTreeView('agentCodeReview.changes', options);
    this.explorer = vscode.window.createTreeView('agentCodeReview.explorer', options);
    this.subscription = vscode.Disposable.from(
      this.emitter,
      this.main,
      this.explorer,
      manager.onDidChange(() => this.update()),
    );
    setContext('layout', this.layout);
    this.update();
  }

  dispose(): void {
    this.subscription.dispose();
  }

  get visible(): boolean {
    return this.main.visible || this.explorer.visible;
  }

  private get layout(): Layout {
    return this.memento.get<Layout>(LAYOUT_KEY, 'tree');
  }

  async setLayout(layout: Layout): Promise<void> {
    await this.memento.update(LAYOUT_KEY, layout);
    setContext('layout', layout);
    this.emitter.fire();
  }

  private update(): void {
    const pending = this.manager.pendingFiles;
    const tooltip = `${pending.length} ${pending.length === 1 ? 'file' : 'files'} to review`;
    this.main.badge = pending.length > 0 ? { value: pending.length, tooltip } : undefined;
    setContext('hasPending', pending.length > 0);
    setContext(
      'pendingPaths',
      pending.map((file) => file.uri.fsPath),
    );
    this.emitter.fire();
  }

  getChildren(node?: ChangesNode): ChangesNode[] {
    if (!node) {
      const reviews = this.manager.repositories.filter((review) => review.files.length > 0);
      return reviews.length === 1 && reviews[0]
        ? groupsOf(reviews[0])
        : reviews.map((review) => ({ kind: 'repository', review }));
    }
    switch (node.kind) {
      case 'repository':
        return groupsOf(node.review);
      case 'group':
        return this.layout === 'tree'
          ? childrenOf(buildTree(filesOf(node)), node)
          : filesOf(node).map((file) => ({ kind: 'file', file }));
      case 'folder':
        return childrenOf(node.folder, node);
      case 'file':
        return [];
    }
  }

  getTreeItem(node: ChangesNode): vscode.TreeItem {
    const { Collapsed, Expanded } = vscode.TreeItemCollapsibleState;
    switch (node.kind) {
      case 'repository': {
        const item = new vscode.TreeItem(basename(node.review.root), Expanded);
        item.id = node.review.root;
        item.iconPath = new vscode.ThemeIcon('repo');
        return item;
      }
      case 'group': {
        const label = GROUPS[node.state];
        const collapsed = node.state === 'excluded';
        const item = new vscode.TreeItem(label, collapsed ? Collapsed : Expanded);
        item.id = `${node.review.root}:${label}`;
        item.description = String(filesOf(node).length);
        return item;
      }
      case 'file':
        return fileItem(node.file, this.layout === 'list');
      case 'folder': {
        const { review, folder, state } = node;
        const uri = vscode.Uri.joinPath(vscode.Uri.file(review.root), folder.path);
        const item = new vscode.TreeItem(uri, Expanded);
        item.label = folder.name;
        item.id = `${review.root}:${state}:${folder.path}/`;
        item.iconPath = vscode.ThemeIcon.Folder;
        item.contextValue = `folder.${state}`;
        return item;
      }
    }
  }
}

function groupsOf(review: RepositoryReview): GroupNode[] {
  return (Object.keys(GROUPS) as ReviewFileState[])
    .filter((state) => review.files.some((file) => file.state === state))
    .map((state) => ({ kind: 'group', review, state }));
}

function childrenOf(
  folder: Folder<ReviewFile>,
  { review, state }: GroupNode | FolderNode,
): ChangesNode[] {
  return [
    ...folder.folders.map((child) => ({ kind: 'folder', review, state, folder: child }) as const),
    ...folder.files.map((file) => ({ kind: 'file', file }) as const),
  ];
}

function fileItem(file: ReviewFile, showFolder: boolean): vscode.TreeItem {
  // With a resource URI and no label, name, icon, colour and status letter match the git list.
  const item = new vscode.TreeItem(file.uri);
  const directory = posix.dirname(file.path);
  const partial = file.pending && file.reviewed !== file.head;
  item.id = `${file.review.root}:${file.state}:${file.path}`;
  item.iconPath = vscode.ThemeIcon.File;
  item.description = [
    file.pending ? pendingCounts(file) : '',
    showFolder && directory !== '.' ? directory : '',
    partial ? 'partly approved' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  item.tooltip = `${file.path} • ${file.status}${partial ? ', partly approved' : ''}`;
  item.contextValue = `file.${file.state}`;
  item.command = {
    title: 'Open Changes',
    command: 'agentCodeReview.openChange',
    arguments: [file.uri],
  };
  return item;
}

function setContext(key: string, value: unknown): void {
  void vscode.commands.executeCommand('setContext', `agentCodeReview.${key}`, value);
}
