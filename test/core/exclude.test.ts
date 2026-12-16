import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileExclusions } from '../../src/core/exclude.ts';

const cases: [pattern: string, matching: string[], others: string[]][] = [
  ['/test', ['test/a.ts', 'test/deep/.b/c.ts'], ['src/test/a.ts', 'tests/a.ts', 'test.ts']],
  ['test/', ['test/a.ts'], ['src/test/a.ts']],
  ['test/**', ['test/a.ts', 'test/deep/c.ts'], ['src/test/a.ts']],
  ['**/test', ['test/a.ts', 'src/test/deep/a.ts'], ['src/testing/a.ts']],
  ['**/openapi.yaml', ['openapi.yaml', 'a/.b/openapi.yaml'], ['a/openapi.yaml.ts']],
  ['*.lock', ['yarn.lock'], ['packages/a/yarn.lock']],
  ['**/*.{snap,lock}', ['a/b.snap', 'c.lock'], ['a/snap']],
  ['src/(frontend)/**', ['src/(frontend)/a.ts'], ['src/frontend/a.ts']],
];

for (const [pattern, matching, others] of cases) {
  test(`excludes by path: ${pattern}`, () => {
    const isExcluded = compileExclusions({ [pattern]: true });
    assert.deepEqual([...matching, ...others].filter(isExcluded), matching);
  });
}

test('patterns can be turned off, and empty ones exclude nothing', () => {
  const isExcluded = compileExclusions({ 'a/**': false, 'b/**': true, '': true, '/': true });
  assert.equal(isExcluded('a/x'), false);
  assert.equal(isExcluded('b/x'), true);
});
