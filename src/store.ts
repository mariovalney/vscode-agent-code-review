import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { emptyState, type ReviewState } from './core/review.ts';

const VERSION = 1;

/** Keeps the approvals of one repository in the workspace storage, outside the project. */
export class ReviewStore {
  private readonly file: string | undefined;
  private readonly directory: string | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(directory: string | undefined, root: string) {
    this.directory = directory;
    const name = createHash('sha1').update(root).digest('hex');
    this.file = directory && join(directory, `review-${name}.json`);
  }

  async load(): Promise<ReviewState> {
    if (!this.file) {
      return emptyState();
    }
    try {
      const { version, state } = JSON.parse(await readFile(this.file, 'utf8'));
      return version === VERSION ? state : emptyState();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) {
        return emptyState();
      }
      throw error;
    }
  }

  save(state: ReviewState): Promise<void> {
    const data = JSON.stringify({ version: VERSION, state });
    const result = this.writing.then(() => this.write(data));
    this.writing = result.catch(() => undefined);
    return result;
  }

  private async write(data: string): Promise<void> {
    if (this.file && this.directory) {
      await mkdir(this.directory, { recursive: true });
      await writeFile(`${this.file}.tmp`, data);
      await rename(`${this.file}.tmp`, this.file);
    }
  }
}
