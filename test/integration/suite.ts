import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { ReviewManager } from '../../src/reviewManager.ts';

const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
const uriOf = (path: string) => vscode.Uri.file(join(root, path));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const write = (path: string, text: string) => writeFileSync(join(root, path), text);
const git = (...args: string[]) => execFileSync('git', args, { cwd: root }).toString();
const invoke = (command: string, ...args: unknown[]) =>
  vscode.commands.executeCommand(`agentCodeReview.${command}`, ...args);

async function until(description: string, condition: () => unknown): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`Timed out waiting until ${description}`);
}

async function lensesOf(path: string): Promise<vscode.Command[]> {
  const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>(
    'vscode.executeCodeLensProvider',
    uriOf(path),
  );
  return lenses.flatMap(({ command }) =>
    command?.command.startsWith('agentCodeReview.') ? command : [],
  );
}

async function press(path: string, name: string, index: number): Promise<void> {
  const button = (await lensesOf(path)).filter(({ command }) => command.endsWith(name))[index];
  assert.ok(button, `${name} #${index} in ${path}`);
  await vscode.commands.executeCommand(button.command, ...(button.arguments ?? []));
}

async function suite(manager: ReviewManager): Promise<void> {
  const names = (pending: boolean) =>
    manager.files.filter((file) => file.pending === pending).map((file) => file.path);
  // Without a value, the setting goes back to its default.
  const setting = (value: string | undefined, name = 'openPendingFilesInReview') =>
    vscode.workspace
      .getConfiguration('agentCodeReview')
      .update(name, value, vscode.ConfigurationTarget.Global);
  const step = (name: string) => console.log(`✔ ${name}`);

  await until('the repository is open', () => manager.repositories.length === 1);

  const base = read('src/app.ts');
  const agent = `${base
    .replace('line 2\n', 'line two\nline two and a half\n')
    .replace('line 6\n', '')
    .replace('line 11\n', 'line eleven\n')}`;
  write('src/app.ts', agent);
  write('src/new.ts', 'new\n');
  write('src/staged.ts', 'after\n');
  write('image.bin', 'a\0b');
  rmSync(join(root, 'src/deleted.ts'));
  git('add', 'src/staged.ts');
  await until('every change is listed', () => names(true).length === 5);
  assert.deepEqual(names(true), [
    'src/app.ts',
    'src/deleted.ts',
    'src/new.ts',
    'src/staged.ts',
    'image.bin',
  ]);
  step('lists changes whether staged or not');

  await setting('always', 'goToNextChange');
  await invoke('openChange', uriOf('src/app.ts'));
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  assert.ok(input instanceof vscode.TabInputTextDiff);
  assert.equal(input.modified.toString(), uriOf('src/app.ts').toString());
  const left = () =>
    vscode.workspace.textDocuments.find((d) => d.uri.toString() === input.original.toString());
  assert.equal(left()?.getText(), base);
  const buttons = (await lensesOf('src/app.ts')).filter(({ command }) =>
    /eChange|tChange/.test(command),
  );
  assert.equal(buttons.length, 9);

  step('opens the real file in a diff with actions on each change');

  const editor = () => {
    const active = vscode.window.activeTextEditor;
    assert.equal(active?.document.uri.toString(), uriOf('src/app.ts').toString());
    return active as vscode.TextEditor;
  };
  const line = () => editor().selection.active.line;
  assert.equal(line(), 1);
  await invoke('nextChange');
  assert.equal(line(), 6);
  await invoke('previousChange');
  await invoke('previousChange');
  assert.equal(line(), 10);
  await invoke('nextChange');
  assert.equal(line(), 1);
  step('moves between changes, going around at the ends');

  await press('src/app.ts', 'approveChange', 0);
  assert.equal(read('src/app.ts'), agent);
  await until('the diff drops the approved change', () => left()?.getText().includes('line two'));
  assert.equal(vscode.window.activeTextEditor?.selection.active.line, 6);
  step('approving a change leaves the file alone and hides the change');

  // Without arguments, as the keyboard shortcut does.
  await invoke('rejectChange');
  assert.ok(read('src/app.ts').includes('line 5\nline 6\nline 7\n'));
  assert.ok(read('src/app.ts').includes('line two\nline two and a half\n'));
  step('rejecting a change reverts only that change and saves');

  await press('src/app.ts', 'approveChange', 0);
  assert.deepEqual(names(false), ['src/app.ts']);
  assert.equal(git('diff', '--cached', '--name-only'), 'src/staged.ts\n');
  step('a file is approved with its last change, without staging it');

  git('add', '.');
  await manager.refresh();
  assert.deepEqual(names(false), ['src/app.ts']);
  step('staging does not approve');

  const reviewed = read('src/app.ts');
  write('src/app.ts', reviewed.replace('line 9\n', 'line nine\n'));
  await until('the file is pending again', () => names(true).includes('src/app.ts'));
  assert.equal(manager.file(uriOf('src/app.ts'))?.hunks.length, 1);
  step('a new agent edit to an approved file shows only what is new');

  await invoke('openChange', uriOf('src/app.ts'));
  const stale = (await lensesOf('src/app.ts')).find(({ command }) => command.endsWith('eChange'));
  write('src/app.ts', reviewed.replace('line 9\n', 'line 9 again\n'));
  await until('the new edit is loaded', async () => {
    const document = await vscode.workspace.openTextDocument(uriOf('src/app.ts'));
    return document.getText().includes('again');
  });
  assert.ok(stale);
  void vscode.commands.executeCommand(stale.command, ...(stale.arguments ?? []));
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.ok(names(true).includes('src/app.ts'));
  step('an outdated button does not approve content that was not shown');

  await invoke('approveFile', uriOf('src/app.ts'));
  await invoke('approveFile', uriOf('src/deleted.ts'));
  await invoke('approveFile', uriOf('image.bin'));
  assert.deepEqual(names(true), ['src/new.ts', 'src/staged.ts']);
  await invoke('markPending', uriOf('image.bin'));
  assert.ok(names(true).includes('image.bin'));
  step('whole files are approved and put back to pending');

  git('commit', '-qm', 'part', '--', 'src/staged.ts', 'src/app.ts');
  await until('the commit is noticed', () => !manager.file(uriOf('src/app.ts')));
  assert.deepEqual(names(false), ['src/deleted.ts']);
  write('src/app.ts', 'rewritten\n');
  await until('the next edit is pending', () => names(true).includes('src/app.ts'));
  assert.equal(
    manager.file(uriOf('src/app.ts'))?.reviewed,
    manager.file(uriOf('src/app.ts'))?.head,
  );
  step('a commit resets the files in it and keeps the others');

  const active = () => {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return tab instanceof vscode.TabInputTextDiff && tab.modified.path.slice(root.length + 1);
  };
  await invoke('openChange', uriOf('src/new.ts'));
  await invoke('openPrevious');
  assert.equal(active(), 'src/app.ts');
  await invoke('openNext');
  assert.equal(active(), 'src/new.ts');
  step('moves between files with something pending');

  const spaced = 'a\nb\nc\nd\n';
  write('src/staged.ts', spaced);
  git('commit', '-qm', 'spaced', '--', 'src/staged.ts');
  write('src/staged.ts', 'A\nb\nC\nd\n');
  await until('both changes are listed', () => {
    const file = manager.file(uriOf('src/staged.ts'));
    return file?.hunks.length === 2;
  });
  for (const [value, focus, expected] of [
    ['off', 'agentCodeReview.changes.focus', 0],
    [undefined, 'workbench.view.explorer', 0],
    [undefined, 'agentCodeReview.changes.focus', 2],
  ] as const) {
    await setting(value, 'goToNextChange');
    await vscode.commands.executeCommand(focus);
    await invoke('openChange', uriOf('src/staged.ts'));
    await invoke('approveChange');
    assert.equal(
      vscode.window.activeTextEditor?.selection.active.line,
      expected,
      `${value} with ${focus}`,
    );
    await invoke('markPending', uriOf('src/staged.ts'));
  }
  await invoke('approveFile', uriOf('src/staged.ts'));
  step('goes to the next change according to the setting');

  const showInExplorer = (value: boolean | undefined) =>
    vscode.workspace
      .getConfiguration('agentCodeReview')
      .update('showInExplorer', value, vscode.ConfigurationTarget.Global);
  await invoke('markPending', uriOf('src/staged.ts'));
  await showInExplorer(true);
  await vscode.commands.executeCommand('agentCodeReview.explorer.focus');
  await invoke('openChange', uriOf('src/staged.ts'));
  await invoke('approveChange');
  assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
  await showInExplorer(undefined);
  await invoke('approveFile', uriOf('src/staged.ts'));
  step('a second list in the Explorer counts as reviewing, if enabled');

  await vscode.commands.executeCommand('agentCodeReview.changes.focus');
  await invoke('markPending', uriOf('src/staged.ts'));
  const order = names(true);
  const after = (path: string) => order[(order.indexOf(path) + 1) % order.length];
  await invoke('openChange', uriOf('src/staged.ts'));
  await invoke('approveChange');
  assert.equal(active(), 'src/staged.ts');
  await invoke('approveChange');
  assert.ok(!names(true).includes('src/staged.ts'));
  await until('the next file opens', () => {
    const front = vscode.window.tabGroups.activeTabGroup.activeTab?.label;
    return front?.startsWith((after('src/staged.ts') ?? '').split('/').at(-1) ?? '?');
  });
  await invoke('openChange', uriOf('src/app.ts'));
  await invoke('approveFile');
  assert.equal(active(), after('src/app.ts'));
  await invoke('markPending', uriOf('src/app.ts'));

  write('src/staged.ts', 'a\nb\nC\nd\n');
  await until('one change is left', () => {
    const file = manager.file(uriOf('src/staged.ts'));
    return file?.pending && file.hunks.length > 0;
  });
  await invoke('markPending', uriOf('src/staged.ts'));
  await invoke('openChange', uriOf('src/staged.ts'));
  await invoke('rejectChange');
  assert.equal(read('src/staged.ts'), spaced);
  assert.notEqual(active(), 'src/staged.ts');
  step('goes to the next file after the last change of one');

  const stageOnApprove = (value: boolean | undefined) =>
    vscode.workspace
      .getConfiguration('agentCodeReview')
      .update('stageOnApprove', value, vscode.ConfigurationTarget.Global);
  const staged = () => git('diff', '--cached', '--name-only').trim().split('\n').filter(Boolean);
  git('reset', '-q');
  await stageOnApprove(true);
  write('src/staged.ts', 'A\nb\nC\nd\n');
  await until('two changes are pending', () => {
    return manager.file(uriOf('src/staged.ts'))?.hunks.length === 2;
  });
  await invoke('openChange', uriOf('src/staged.ts'));
  await invoke('approveChange');
  assert.deepEqual(staged(), []);
  await invoke('approveChange');
  assert.deepEqual(staged(), ['src/staged.ts']);
  await stageOnApprove(undefined);
  git('reset', '-q');
  step('stages a file once it is approved, if enabled');
  await invoke('markPending', uriOf('src/staged.ts'));

  write('src/staged.ts', 'A\nb\nC\nd\n');
  await until('the file is listed again', () => manager.file(uriOf('src/staged.ts')));
  await invoke('approveFile', uriOf('src/staged.ts'));

  const open = async (path: string, selection?: vscode.Range) => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.window.showTextDocument(uriOf(path), { selection });
    await new Promise((resolve) => setTimeout(resolve, 600));
  };
  await setting('no');
  await open('src/new.ts');
  assert.equal(active(), false);
  await setting('always');
  write('src/new.ts', 'one\ntwo\nthree\n');
  await until('the new file is read again', () =>
    JSON.stringify(manager.file(uriOf('src/new.ts'))?.working).includes('three'),
  );
  await open('src/new.ts', new vscode.Range(2, 0, 2, 3));
  assert.equal(active(), 'src/new.ts');
  assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
  assert.equal(vscode.window.tabGroups.activeTabGroup.tabs.length, 1);
  await open('src/staged.ts');
  assert.equal(active(), false);
  await invoke('openFile', uriOf('src/new.ts'));
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(active(), false);
  await setting(undefined);
  await vscode.commands.executeCommand('workbench.view.explorer');
  await open('src/new.ts');
  assert.equal(active(), false);
  await vscode.commands.executeCommand('agentCodeReview.changes.focus');
  await open('src/new.ts');
  assert.equal(active(), 'src/new.ts');
  await setting('no');
  step('opens pending files in the review according to the setting');

  await open('src/new.ts');
  assert.equal(active(), false);
  assert.deepEqual(await lensesOf('src/new.ts'), []);
  await vscode.workspace
    .getConfiguration('agentCodeReview')
    .update('showChangesInEditor', true, vscode.ConfigurationTarget.Global);
  await until('the actions show', async () => (await lensesOf('src/new.ts')).length > 0);
  await vscode.workspace
    .getConfiguration('agentCodeReview')
    .update('showChangesInEditor', undefined, vscode.ConfigurationTarget.Global);
  await until('the actions are gone', async () => (await lensesOf('src/new.ts')).length === 0);
  await invoke('openChange', uriOf('src/new.ts'));
  await until('the diff has them', async () => (await lensesOf('src/new.ts')).length > 0);
  step('regular editors show changes according to the setting');

  const exclude = (patterns: object | undefined, target: vscode.ConfigurationTarget) =>
    vscode.workspace.getConfiguration('agentCodeReview').update('exclude', patterns, target);
  const excluded = () =>
    manager.files.filter((file) => file.state === 'excluded').map((file) => file.path);
  const { Global, Workspace } = vscode.ConfigurationTarget;
  const pendingBefore = names(true);
  assert.ok(pendingBefore.includes('src/new.ts') && pendingBefore.includes('image.bin'));
  await exclude({ '/src': true }, Global);
  // Workspace settings are a file in the repository, so they would be listed too.
  await exclude({ '**/*.bin': true, '.vscode': true }, Workspace);
  await until('user and workspace patterns add up', () => excluded().includes('image.bin'));
  assert.ok(excluded().includes('src/new.ts'));
  assert.deepEqual(names(true), []);
  assert.deepEqual(await lensesOf('src/new.ts'), []);
  await exclude({ '/src': false, '.vscode': true }, Workspace);
  await until('the workspace turns a user pattern off', () => names(true).includes('src/new.ts'));
  assert.ok(names(true).includes('image.bin'));
  await exclude(undefined, Global);
  await exclude(undefined, Workspace);
  rmSync(join(root, '.vscode'), { recursive: true, force: true });
  await manager.refresh();
  assert.deepEqual(names(true), pendingBefore);
  step('excludes files by pattern, from user and workspace settings');

  await invoke('approveAll');
  assert.deepEqual(names(true), []);
  step('everything is approved at once');

  // Nobody can answer the confirmations here.
  let answer: string | undefined;
  Object.assign(vscode.window, { showWarningMessage: async () => answer });
  const committed = git('show', 'HEAD:src/app.ts');
  for (const file of manager.files) {
    await invoke('markPending', file.uri);
  }
  const files = manager.files.filter((file) => file.path.startsWith('src/'));
  const folder = {
    kind: 'folder',
    review: files[0]?.review,
    state: 'pending',
    folder: { path: 'src', name: 'src', folders: [], files },
  };
  await invoke('approveFolder', folder);
  await invoke('rejectFolder', folder);
  assert.equal(names(true).length, manager.files.length);
  answer = 'Approve';
  await invoke('approveFolder', folder);
  assert.deepEqual(names(true), ['image.bin']);
  await invoke('markFolderPending', folder);
  step('folders are only approved or rejected after a confirmation');

  answer = 'Reject';
  await invoke('rejectFile', uriOf('src/app.ts'));
  assert.equal(read('src/app.ts'), committed);
  await invoke('rejectFile', uriOf('src/deleted.ts'));
  assert.equal(read('src/deleted.ts'), 'gone\n');
  await invoke('rejectFile', uriOf('src/new.ts'));
  assert.ok(!existsSync(join(root, 'src/new.ts')));
  await invoke('rejectFolder', folder);
  assert.equal(read('src/staged.ts'), spaced);
  assert.deepEqual(names(true), ['image.bin']);
  await invoke('rejectAll');
  assert.ok(!existsSync(join(root, 'image.bin')));
  assert.deepEqual(manager.files, []);
  step('rejecting files restores modified and deleted ones and removes new ones');
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension('mariovalney.agent-code-review');
  assert.ok(extension);
  const { manager } = await extension.activate();
  await suite(manager);
  // Cursor exits with 0 even when this function throws, so success is reported explicitly.
  writeFileSync(process.env.SUITE_PASSED_FILE ?? '', '');
}
