import { execFile } from 'node:child_process';
import { lstat, readFile, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import { ABSENT, type Content, decodeContent, opaqueContent } from './content.ts';

export interface HeadEntry {
  readonly oid: string;
  readonly mode: string;
}

const SYMLINK_MODE = '120000';
const MAX_PATH_ARGS = 500;
const LOCK_ATTEMPTS = 5;
const LOCK_DELAY = 100;

/**
 * Reads the repository directly instead of through the git extension, whose lists depend on user
 * settings such as `git.untrackedChanges` and are split by index status.
 */
export class Git {
  private readonly executable: string;
  private readonly root: string;

  constructor(executable: string, root: string) {
    this.executable = executable;
    this.root = root;
  }

  /** The current commit, or null in a repository without commits. */
  async headCommit(): Promise<string | null> {
    try {
      const output = await this.run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
      return output.toString().trim();
    } catch (error) {
      if ((error as { code?: unknown }).code === 1) {
        return null;
      }
      throw error;
    }
  }

  /** Paths that differ from HEAD in any way, staged or not, including untracked files. */
  async changedPaths(): Promise<string[]> {
    const output = await this.run([
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      '--no-renames',
      '--ignore-submodules=all',
    ]);
    return splitNul(output)
      .map((entry) => entry.slice(3))
      .filter((path) => !path.endsWith('/'));
  }

  async headEntries(commit: string | null, paths: string[]): Promise<Map<string, HeadEntry>> {
    const entries = new Map<string, HeadEntry>();
    if (!commit || paths.length === 0) {
      return entries;
    }
    const selection = paths.length > MAX_PATH_ARGS ? ['-r', commit] : [commit, '--', ...paths];
    const wanted = new Set(paths);
    for (const line of splitNul(await this.run(['ls-tree', '-z', '--full-tree', ...selection]))) {
      const tab = line.indexOf('\t');
      const [mode, type, oid] = line.slice(0, tab).split(' ');
      const path = line.slice(tab + 1);
      if (mode && oid && type === 'blob' && wanted.has(path)) {
        entries.set(path, { oid, mode });
      }
    }
    return entries;
  }

  /** Committed content as it would be checked out, with line ending and other filters applied. */
  async readHead(commit: string, path: string, entry: HeadEntry): Promise<Content> {
    const bytes = await this.run(['cat-file', '--filters', `${commit}:${path}`]);
    return entry.mode === SYMLINK_MODE ? opaqueContent(`link:${bytes}`) : decodeContent(bytes);
  }

  async readWorking(path: string): Promise<Content> {
    const file = join(this.root, path);
    try {
      const stats = await lstat(file);
      if (stats.isSymbolicLink()) {
        return opaqueContent(`link:${await readlink(file)}`);
      }
      return stats.isFile() ? decodeContent(await readFile(file)) : ABSENT;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return ABSENT;
      }
      throw error;
    }
  }

  /** Puts the committed version back in the working tree without changing what is staged. */
  async restoreFromHead(path: string): Promise<void> {
    await this.run(['--literal-pathspecs', 'restore', '--source=HEAD', '--worktree', '--', path]);
  }

  /** Stages files as they are on disk, including deleted ones. */
  async stage(paths: readonly string[]): Promise<void> {
    const args = ['--literal-pathspecs', 'add', '--all', '--pathspec-from-file=-'];
    for (let attempt = 1; ; attempt++) {
      try {
        await this.run([...args, '--pathspec-file-nul'], paths.join('\0'));
        return;
      } catch (error) {
        // Another git process, often the one of the editor, may hold the index for a moment.
        if (attempt === LOCK_ATTEMPTS || !String(error).includes('index.lock')) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, LOCK_DELAY * attempt));
      }
    }
  }

  private run(args: string[], input?: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        this.executable,
        args,
        {
          cwd: this.root,
          encoding: 'buffer',
          maxBuffer: Number.POSITIVE_INFINITY,
          // Without this, `git status` may rewrite the index, which the git extension reports as a
          // change, which would trigger another refresh here.
          env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
        },
        (error, stdout, stderr) => {
          if (error) {
            error.message = `git ${args[0]} failed: ${stderr.toString().trim() || error.message}`;
            reject(error);
          } else {
            resolve(stdout);
          }
        },
      );
      if (input !== undefined) {
        child.stdin?.end(input);
      }
    });
  }
}

function splitNul(output: Buffer): string[] {
  return output.toString('utf8').split('\0').filter(Boolean);
}
