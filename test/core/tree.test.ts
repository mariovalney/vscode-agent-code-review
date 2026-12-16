import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTree, comparePaths, type Folder, filesIn } from '../../src/core/tree.ts';

const sorted = [
  'src/app/(frontend)/api/route.ts',
  'src/app/(frontend)/api/route2.ts',
  'src/app/(frontend)/api/route10.ts',
  'src/utils/a.ts',
  'src/index.ts',
  'README.md',
];

test('subfolders come before files, and numbers in numeric order', () => {
  assert.deepEqual(sorted.toReversed().sort(comparePaths), sorted);
  assert.deepEqual([...sorted].sort(comparePaths), sorted);
});

test('groups by folder, joining the ones that hold a single folder', () => {
  const tree = buildTree(sorted.map((path) => ({ path })));
  const outline = (folder: Folder<{ path: string }>): unknown => [
    folder.name,
    folder.path,
    folder.folders.map(outline),
    folder.files.length,
  ];
  assert.deepEqual(outline(tree), [
    '',
    '',
    [
      [
        'src',
        'src',
        [
          ['app/(frontend)/api', 'src/app/(frontend)/api', [], 3],
          ['utils', 'src/utils', [], 1],
        ],
        1,
      ],
    ],
    1,
  ]);
  assert.deepEqual(
    filesIn(tree).map((file) => file.path),
    sorted,
  );
});
