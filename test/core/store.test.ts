import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { textContent } from '../../src/core/content.ts';
import { emptyState } from '../../src/core/review.ts';
import { ReviewStore } from '../../src/store.ts';

test('approvals are still there after a restart, per repository', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'agent-review-store-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const storage = join(directory, 'created on demand');
  const state = {
    headCommit: 'c1',
    files: { 'src/a.ts': { headOid: null, reviewed: textContent('olá\n') } },
  };

  const store = new ReviewStore(storage, '/repo');
  await Promise.all([store.save(emptyState()), store.save(state)]);

  assert.deepEqual(await new ReviewStore(storage, '/repo').load(), state);
  assert.deepEqual(await new ReviewStore(storage, '/other').load(), emptyState());

  writeFileSync(join(storage, readdirSync(storage)[0] ?? ''), '{"version":');
  assert.deepEqual(await new ReviewStore(storage, '/repo').load(), emptyState());
});
