import { createHash } from 'node:crypto';
import { diffArrays } from 'diff';
import { splitLines } from './content.ts';

/** One contiguous change between the reviewed text and the current text. Lines are zero-based. */
export interface Hunk {
  readonly oldStart: number;
  readonly oldLines: readonly string[];
  readonly newStart: number;
  readonly newLines: readonly string[];
}

export interface TextEdit {
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
  readonly text: string;
}

/** Past this many differing lines the exact diff gets too slow, so it becomes a single hunk. */
const MAX_EDIT_LENGTH = 2000;

export function computeHunks(oldText: string, newText: string): Hunk[] {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const changes = diffArrays(oldLines, newLines, { maxEditLength: MAX_EDIT_LENGTH });
  if (!changes) {
    return [coarseHunk(oldLines, newLines)];
  }

  const hunks: Hunk[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  let open: { oldStart: number; newStart: number } | undefined;
  const close = () => {
    if (open) {
      hunks.push({
        oldStart: open.oldStart,
        oldLines: oldLines.slice(open.oldStart, oldIndex),
        newStart: open.newStart,
        newLines: newLines.slice(open.newStart, newIndex),
      });
      open = undefined;
    }
  };

  for (const change of changes) {
    if (!change.added && !change.removed) {
      close();
      oldIndex += change.count;
      newIndex += change.count;
      continue;
    }
    open ??= { oldStart: oldIndex, newStart: newIndex };
    if (change.removed) {
      oldIndex += change.count;
    } else {
      newIndex += change.count;
    }
  }
  close();
  return hunks;
}

function coarseHunk(oldLines: string[], newLines: string[]): Hunk {
  const shortest = Math.min(oldLines.length, newLines.length);
  let start = 0;
  while (start < shortest && oldLines[start] === newLines[start]) {
    start++;
  }
  let tail = 0;
  while (tail < shortest - start && oldLines.at(-1 - tail) === newLines.at(-1 - tail)) {
    tail++;
  }
  return {
    oldStart: start,
    oldLines: oldLines.slice(start, oldLines.length - tail),
    newStart: start,
    newLines: newLines.slice(start, newLines.length - tail),
  };
}

/**
 * Identifies a hunk by what it changes. An action carries the key of the hunk the user saw, so it
 * can never land on different content that took its place in the meantime.
 */
export function hunkKey(hunk: Hunk): string {
  const payload = JSON.stringify([hunk.oldStart, hunk.oldLines, hunk.newLines]);
  return createHash('sha1').update(payload).digest('hex');
}

/** Moves a hunk into the reviewed text, which is what approving it means. */
export function applyHunk(oldText: string, hunk: Hunk): string {
  const lines = splitLines(oldText);
  lines.splice(hunk.oldStart, hunk.oldLines.length, ...hunk.newLines);
  return lines.join(oldText.includes('\r\n') ? '\r\n' : '\n');
}

/** The edit that takes a hunk out of the current text, which is what rejecting it means. */
export function revertEdit(currentLines: readonly string[], hunk: Hunk, eol: string): TextEdit {
  const { newStart, newLines, oldLines } = hunk;
  const newEnd = newStart + newLines.length;

  if (newEnd < currentLines.length) {
    return {
      startLine: newStart,
      startCharacter: 0,
      endLine: newEnd,
      endCharacter: 0,
      text: oldLines.map((line) => line + eol).join(''),
    };
  }

  // The hunk reaches the last line, which has no line break after it to take along. Use the one
  // before the hunk instead.
  const lastLine = currentLines.length - 1;
  const end = { endLine: lastLine, endCharacter: currentLines[lastLine]?.length ?? 0 };
  if (newStart === 0) {
    return { startLine: 0, startCharacter: 0, ...end, text: oldLines.join(eol) };
  }
  return {
    startLine: newStart - 1,
    startCharacter: currentLines[newStart - 1]?.length ?? 0,
    ...end,
    text: oldLines.map((line) => eol + line).join(''),
  };
}
