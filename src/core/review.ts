import { type Content, sameContent } from './content.ts';

/**
 * Approvals are kept as the content the user has already reviewed, per file. What is pending is
 * the difference between that and the current file, so an approved file that the agent touches
 * again shows only what is new.
 */
export interface ReviewRecord {
  /** Blob of the file in HEAD when it was approved, or null when HEAD did not have it. */
  readonly headOid: string | null;
  readonly reviewed: Content;
}

export interface ReviewState {
  headCommit: string | null;
  files: Record<string, ReviewRecord>;
}

export type FileStatus = 'added' | 'modified' | 'deleted';

export function emptyState(): ReviewState {
  return { headCommit: null, files: {} };
}

/**
 * Drops the approvals a commit made obsolete: those of files whose committed version changed, and
 * those of files that have nothing uncommitted left. Files left out of the commit keep theirs.
 * Returns whether anything was dropped or the commit moved.
 */
export function reconcile(
  state: ReviewState,
  headCommit: string | null,
  changed: ReadonlyMap<string, string | null>,
): boolean {
  const moved = state.headCommit !== headCommit;
  let dirty = moved;
  for (const [path, record] of Object.entries(state.files)) {
    const headOid = changed.get(path);
    const keep = headOid === undefined ? !moved : headOid === record.headOid;
    if (!keep) {
      delete state.files[path];
      dirty = true;
    }
  }
  state.headCommit = headCommit;
  return dirty;
}

export function fileStatus(head: Content, working: Content): FileStatus | undefined {
  if (sameContent(head, working)) {
    return undefined;
  }
  if (head.kind === 'absent') {
    return 'added';
  }
  return working.kind === 'absent' ? 'deleted' : 'modified';
}
