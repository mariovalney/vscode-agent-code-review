import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { ABSENT, textContent } from '../../src/core/content.ts';
import { Git } from '../../src/core/git.ts';

function repository(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agent-review-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root }).toString();
  const write = (path: string, text: string) => writeFileSync(join(root, path), text);
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  return { root, git, write, reader: new Git('git', root) };
}

test('a repository without commits has no HEAD and lists new files', async (t) => {
  const { reader, write } = repository(t);
  write('new.txt', 'x');
  assert.equal(await reader.headCommit(), null);
  assert.deepEqual(await reader.changedPaths(), ['new.txt']);
  assert.equal((await reader.headEntries(null, ['new.txt'])).size, 0);
});

test('lists staged, unstaged, untracked, deleted and oddly named files alike', async (t) => {
  const { root, git, reader, write } = repository(t);
  for (const name of ['staged', 'unstaged', 'deleted', 'clean', 'renamed']) {
    write(name, `${name}\n`);
  }
  git('add', '.');
  git('commit', '-qm', 'base');

  write('staged', 'changed\n');
  git('add', 'staged');
  write('unstaged', 'changed\n');
  rmSync(join(root, 'deleted'));
  git('mv', 'renamed', 'moved');
  mkdirSync(join(root, 'dir'));
  write('dir/olá [1].txt', 'new\n');

  const paths = (await reader.changedPaths()).sort();
  assert.deepEqual(paths, ['deleted', 'dir/olá [1].txt', 'moved', 'renamed', 'staged', 'unstaged']);

  const commit = await reader.headCommit();
  assert.ok(commit);
  const entries = await reader.headEntries(commit, paths);
  assert.deepEqual([...entries.keys()].sort(), ['deleted', 'renamed', 'staged', 'unstaged']);
  const entry = entries.get('staged');
  assert.ok(entry);
  assert.deepEqual(await reader.readHead(commit, 'staged', entry), textContent('staged\n'));
  assert.deepEqual(await reader.readWorking('staged'), textContent('changed\n'));
  assert.deepEqual(await reader.readWorking('deleted'), ABSENT);
});

test('committed content comes with the line endings of a checkout', async (t) => {
  const { git, reader, write } = repository(t);
  write('.gitattributes', '*.txt text eol=crlf\n');
  write('a.txt', 'a\r\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const commit = await reader.headCommit();
  assert.ok(commit);
  const entry = (await reader.headEntries(commit, ['a.txt'])).get('a.txt');
  assert.ok(entry);
  assert.deepEqual(await reader.readHead(commit, 'a.txt', entry), textContent('a\r\n'));
});

test('restoring from HEAD keeps the index as it was', async (t) => {
  const { root, git, reader, write } = repository(t);
  write('a[1].txt', 'base\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  write('a[1].txt', 'staged\n');
  git('add', '.');
  await reader.restoreFromHead('a[1].txt');
  assert.equal(readFileSync(join(root, 'a[1].txt'), 'utf8'), 'base\n');
  assert.equal(git('show', ':a[1].txt'), 'staged\n');
});

test('stages exactly the given files, including deleted and oddly named ones', async (t) => {
  const { root, git, reader, write } = repository(t);
  write('gone.txt', 'x\n');
  write('other.txt', 'x\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  rmSync(join(root, 'gone.txt'));
  write('other.txt', 'y\n');
  write('a[1].txt', 'new\n');
  write('a1.txt', 'new\n');
  writeFileSync(join(root, '.git/index.lock'), '');
  setTimeout(() => rmSync(join(root, '.git/index.lock')), 150);
  await reader.stage(['gone.txt', 'a[1].txt']);
  assert.equal(git('diff', '--cached', '--name-status'), 'A\ta[1].txt\nD\tgone.txt\n');
});

test('symlinks are compared by target and never followed', {
  skip: process.platform === 'win32',
}, async (t) => {
  const { root, git, reader } = repository(t);
  symlinkSync('somewhere', join(root, 'link'));
  git('add', '.');
  git('commit', '-qm', 'base');
  const commit = await reader.headCommit();
  assert.ok(commit);
  const entry = (await reader.headEntries(commit, ['link'])).get('link');
  assert.ok(entry);
  assert.deepEqual(await reader.readHead(commit, 'link', entry), await reader.readWorking('link'));
});
