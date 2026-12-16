export interface Folder<T> {
  /** Path from the root. Empty for the root itself. */
  readonly path: string;
  /** Last part of the path, or several when folders with nothing else in them were joined. */
  readonly name: string;
  readonly folders: Folder<T>[];
  readonly files: T[];
}

/** Order of a file explorer: in each folder, subfolders come before files. */
export function comparePaths(a: string, b: string): number {
  const left = a.split('/');
  const right = b.split('/');
  const shared = Math.min(left.length, right.length) - 1;
  for (let i = 0; i < shared; i++) {
    const order = compareNames(left[i] ?? '', right[i] ?? '');
    if (order !== 0) {
      return order;
    }
  }
  if (left.length !== right.length && Math.min(left.length, right.length) === shared + 1) {
    return right.length - left.length;
  }
  return compareNames(left.at(-1) ?? '', right.at(-1) ?? '');
}

function compareNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Groups files by folder, keeping the order they come in. */
export function buildTree<T extends { readonly path: string }>(files: readonly T[]): Folder<T> {
  const root: Folder<T> = { path: '', name: '', folders: [], files: [] };
  const known = new Map<string, Folder<T>>([['', root]]);
  const folderAt = (path: string): Folder<T> => {
    const existing = known.get(path);
    if (existing) {
      return existing;
    }
    const slash = path.lastIndexOf('/');
    const folder: Folder<T> = { path, name: path.slice(slash + 1), folders: [], files: [] };
    known.set(path, folder);
    folderAt(path.slice(0, Math.max(slash, 0))).folders.push(folder);
    return folder;
  };
  for (const file of files) {
    folderAt(file.path.slice(0, Math.max(file.path.lastIndexOf('/'), 0))).files.push(file);
  }
  return { ...root, folders: root.folders.map(joinSingleFolders) };
}

function joinSingleFolders<T>(folder: Folder<T>): Folder<T> {
  const [only, ...others] = folder.folders;
  if (only && others.length === 0 && folder.files.length === 0) {
    const joined = joinSingleFolders(only);
    return { ...joined, name: `${folder.name}/${joined.name}` };
  }
  return { ...folder, folders: folder.folders.map(joinSingleFolders) };
}

export function filesIn<T>(folder: Folder<T>): T[] {
  return [...folder.folders.flatMap(filesIn), ...folder.files];
}
