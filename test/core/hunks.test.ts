import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitLines } from '../../src/core/content.ts';
import {
  applyHunk,
  computeHunks,
  hunkKey,
  revertEdit,
  type TextEdit,
} from '../../src/core/hunks.ts';

function applyEdit(text: string, edit: TextEdit, eol = '\n'): string {
  const lines = splitLines(text);
  const before = [
    ...lines.slice(0, edit.startLine),
    lines[edit.startLine]?.slice(0, edit.startCharacter),
  ].join(eol);
  const after = [
    lines[edit.endLine]?.slice(edit.endCharacter),
    ...lines.slice(edit.endLine + 1),
  ].join(eol);
  return before + edit.text + after;
}

const cases: [name: string, oldText: string, newText: string][] = [
  ['modified line', 'a\nb\nc\n', 'a\nB\nc\n'],
  ['two separate changes', 'a\nb\nc\nd\n', 'A\nb\nc\nD\n'],
  ['insertion at the start', 'a\n', 'x\na\n'],
  ['insertion at the end', 'a\n', 'a\nb\n'],
  ['deletion in the middle', 'a\nb\nc\n', 'a\nc\n'],
  ['deletion of the last line', 'a\nb', 'a'],
  ['final line break removed', 'a\n', 'a'],
  ['final line break added', 'a', 'a\n'],
  ['everything removed', 'a\nb\n', ''],
  ['written from empty', '', 'a\nb\n'],
  ['everything replaced', 'a\nb', 'x\ny\nz'],
];

for (const [name, oldText, newText] of cases) {
  test(`approving and rejecting every hunk is consistent: ${name}`, () => {
    const hunks = computeHunks(oldText, newText);
    assert.ok(hunks.length > 0);

    let approved = oldText;
    for (const hunk of hunks.toReversed()) {
      approved = applyHunk(approved, hunk);
    }
    assert.equal(approved, newText);

    let rejected = newText;
    for (const hunk of hunks.toReversed()) {
      rejected = applyEdit(rejected, revertEdit(splitLines(rejected), hunk, '\n'));
    }
    assert.equal(rejected, oldText);
  });
}

test('approving one hunk leaves only the others pending', () => {
  const oldText = 'a\nb\nc\nd\n';
  const newText = 'A\nb\nc\nD\n';
  const [first] = computeHunks(oldText, newText);
  assert.ok(first);
  const pending = computeHunks(applyHunk(oldText, first), newText);
  assert.deepEqual(
    pending.map((hunk) => hunk.newLines),
    [['D']],
  );
});

test('line endings do not count as changes and are preserved', () => {
  assert.deepEqual(computeHunks('a\r\nb\r\n', 'a\nb\n'), []);
  const [hunk] = computeHunks('a\r\nb\r\n', 'a\r\nB\r\n');
  assert.ok(hunk);
  assert.equal(applyHunk('a\r\nb\r\n', hunk), 'a\r\nB\r\n');
  assert.equal(revertEdit(['a', 'B', ''], hunk, '\r\n').text, 'b\r\n');
});

test('the key survives edits elsewhere but not a change of content', () => {
  const [, second] = computeHunks('a\nb\nc\n', 'A\nb\nC\n');
  const [moved] = computeHunks('a\nb\nc\n', 'a\nb\nC\n');
  const [other] = computeHunks('a\nb\nc\n', 'a\nb\nX\n');
  assert.ok(second && moved && other);
  assert.equal(hunkKey(second), hunkKey(moved));
  assert.notEqual(hunkKey(moved), hunkKey(other));
});

test('huge rewrites fall back to a single hunk that still round-trips', () => {
  const make = (prefix: string) =>
    ['same', ...Array.from({ length: 5000 }, (_, i) => `${prefix}${i}`), 'end'].join('\n');
  const hunks = computeHunks(make('a'), make('b'));
  assert.equal(hunks.length, 1);
  assert.ok(hunks[0]);
  assert.equal(hunks[0].newStart, 1);
  assert.equal(applyHunk(make('a'), hunks[0]), make('b'));
});
