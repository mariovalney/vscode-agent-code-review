import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ABSENT, decodeContent, sameContent, textContent } from '../../src/core/content.ts';
import { fileStatus, type ReviewState, reconcile } from '../../src/core/review.ts';

const approved = (headOid: string | null) => ({ headOid, reviewed: textContent('approved') });

function state(files: ReviewState['files']): ReviewState {
  return { headCommit: 'c1', files };
}

test('approvals survive while there is no new commit', () => {
  const review = state({ a: approved('1'), stashed: approved('2') });
  assert.equal(reconcile(review, 'c1', new Map([['a', '1']])), false);
  assert.deepEqual(Object.keys(review.files), ['a', 'stashed']);
});

test('a commit clears committed files and keeps the ones left out', () => {
  const review = state({
    committed: approved('1'),
    partlyCommitted: approved('2'),
    leftOut: approved('3'),
    newAndLeftOut: approved(null),
  });
  const changed = new Map([
    ['partlyCommitted', '2b'],
    ['leftOut', '3'],
    ['newAndLeftOut', null],
  ]);
  assert.equal(reconcile(review, 'c2', changed), true);
  assert.deepEqual(Object.keys(review.files), ['leftOut', 'newAndLeftOut']);
  assert.equal(review.headCommit, 'c2');
});

test('file status compares HEAD with the working tree', () => {
  assert.equal(fileStatus(textContent('a'), textContent('a')), undefined);
  assert.equal(fileStatus(textContent('a'), textContent('b')), 'modified');
  assert.equal(fileStatus(ABSENT, textContent('')), 'added');
  assert.equal(fileStatus(textContent('a'), ABSENT), 'deleted');
});

test('only valid UTF-8 without NUL is text', () => {
  assert.deepEqual(decodeContent(Buffer.from('﻿olá')), textContent('olá'));
  assert.equal(decodeContent(Buffer.from([0x61, 0x00])).kind, 'opaque');
  assert.equal(decodeContent(Buffer.from([0x6f, 0xe1])).kind, 'opaque');
  assert.ok(sameContent(decodeContent(Buffer.from([0])), decodeContent(Buffer.from([0]))));
});
