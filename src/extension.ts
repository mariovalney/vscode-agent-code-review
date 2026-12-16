import * as vscode from 'vscode';
import { ChangeLenses } from './changeLenses.ts';
import { ChangesView } from './changesView.ts';
import { registerCommands } from './commands.ts';
import { EditorDecorations } from './editorDecorations.ts';
import { getGitApi } from './gitExtension.ts';
import { ReviewDocuments } from './reviewDocuments.ts';
import { ReviewManager } from './reviewManager.ts';
import { ReviewOpener } from './reviewOpener.ts';
import { ReviewStatus } from './reviewStatus.ts';

export async function activate(context: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel('Agent Code Review', { log: true });
  context.subscriptions.push(log);

  const git = await getGitApi(context.subscriptions);
  const manager = new ReviewManager(git, context.storageUri?.fsPath, log);
  const view = new ChangesView(manager, context.globalState);
  const opener = new ReviewOpener(manager, view);
  context.subscriptions.push(
    manager,
    view,
    opener,
    new ReviewDocuments(manager),
    new ChangeLenses(manager),
    new EditorDecorations(manager),
    new ReviewStatus(manager),
    registerCommands(manager, view, opener, log),
  );

  // Not a public API: only the integration tests get to look inside.
  return context.extensionMode === vscode.ExtensionMode.Test ? { manager } : undefined;
}
