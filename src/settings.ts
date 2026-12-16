import * as vscode from 'vscode';
import type { ChangesView } from './changesView.ts';

type Setting = 'openPendingFilesInReview' | 'goToNextChange';

/** Whether a setting applies now. `on-reviewing` means while the list of changes is visible. */
export function isEnabled(setting: Setting, view: ChangesView): boolean {
  const value = vscode.workspace.getConfiguration('agentCodeReview').get<string>(setting);
  return value === 'always' || (value === 'on-reviewing' && view.visible);
}
