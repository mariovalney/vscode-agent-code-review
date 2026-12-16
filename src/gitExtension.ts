import * as vscode from 'vscode';

/** The part of the built-in git extension's API that is used here. */
export interface GitApi {
  readonly git: { readonly path: string };
  readonly repositories: GitRepository[];
  readonly onDidOpenRepository: vscode.Event<GitRepository>;
  readonly onDidCloseRepository: vscode.Event<GitRepository>;
}

export interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: { readonly onDidChange: vscode.Event<void> };
}

interface GitExtension {
  readonly enabled: boolean;
  readonly onDidChangeEnablement: vscode.Event<boolean>;
  getAPI(version: 1): GitApi;
}

/** Resolves once git is available, which may be later if the user has `git.enabled` off. */
export async function getGitApi(subscriptions: vscode.Disposable[]): Promise<GitApi> {
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!extension) {
    throw new Error('The built-in Git extension is not available.');
  }
  const git = await extension.activate();
  if (!git.enabled) {
    await new Promise<void>((resolve) => {
      subscriptions.push(git.onDidChangeEnablement((enabled) => enabled && resolve()));
    });
  }
  return git.getAPI(1);
}
