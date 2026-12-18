import * as vscode from 'vscode';
import type { ChangesView } from './changesView.ts';

type Setting = 'openPendingFilesInReview' | 'goToNextChange';

/** Whether a setting applies now. `on-reviewing` means while the list of changes is visible. */
export function isEnabled(setting: Setting, view: ChangesView): boolean {
  const value = vscode.workspace.getConfiguration('agentCodeReview').get<string>(setting);
  return value === 'always' || (value === 'on-reviewing' && view.visible);
}

const IN_EDITOR = 'agentCodeReview.showChangesInEditor';

/** Whether pending changes are to be shown in the regular editor of a file. */
export function showsChangesInEditor(uri: vscode.Uri): boolean {
  return vscode.workspace.getConfiguration(undefined, uri).get<boolean>(IN_EDITOR, false);
}

export function onDidChangeShowsChangesInEditor(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration(
    (event) => event.affectsConfiguration(IN_EDITOR) && listener(),
  );
}
