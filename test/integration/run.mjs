// Runs the suite inside VS Code, in a throwaway repository.
// See CONTRIBUTING.md for the environment variables it accepts.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

const extension = resolve(import.meta.dirname, '../..');
const temporary = mkdtempSync(join(tmpdir(), 'acr-'));
const workspace = join(temporary, 'workspace');
const profile = join(temporary, 'profile');
const passed = join(temporary, 'passed');

const git = (...args) => execFileSync('git', args, { cwd: workspace });
const write = (path, text) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true });
  writeFileSync(join(workspace, path), text);
};

const numbered = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n');
write('src/app.ts', `${numbered}\n`);
write('src/deleted.ts', 'gone\n');
write('src/staged.ts', 'before\n');
git('init', '-q');
git('config', 'user.name', 'Test');
git('config', 'user.email', 'test@example.com');
git('config', 'commit.gpgsign', 'false');
git('add', '.');
git('commit', '-qm', 'base');

mkdirSync(join(profile, 'User'), { recursive: true });
writeFileSync(
  join(profile, 'User/settings.json'),
  JSON.stringify({
    'diffEditor.renderSideBySide': false,
    'files.enableTrash': false,
    'workbench.colorTheme': 'Monokai',
    'workbench.colorCustomizations': { 'editor.background': '#272822' },
  }),
);

try {
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_PATH,
    version: process.env.VSCODE_VERSION,
    extensionDevelopmentPath: extension,
    extensionTestsEnv: { SUITE_PASSED_FILE: passed },
    extensionTestsPath: join(extension, 'dist-test/suite.js'),
    launchArgs: [
      workspace,
      `--user-data-dir=${profile}`,
      `--extensions-dir=${join(temporary, 'extensions')}`,
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      ...(process.env.VSCODE_ARGS?.split(' ') ?? []),
    ],
  });
  if (!existsSync(passed)) {
    throw new Error('The suite did not finish. See the output above.');
  }
} catch (error) {
  if (process.env.KEEP_LOGS) {
    cpSync(join(profile, 'logs'), process.env.KEEP_LOGS, { recursive: true });
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
}
