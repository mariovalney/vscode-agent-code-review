import picomatch from 'picomatch';

/** Glob patterns in the format of `files.exclude`, where `false` turns a pattern off. */
export type ExcludePatterns = Readonly<Record<string, unknown>>;

/** A pattern that matches a folder covers everything in it. */
export function compileExclusions(patterns: ExcludePatterns): (path: string) => boolean {
  const matchers = Object.entries(patterns)
    .filter(([, enabled]) => enabled === true)
    .map(([pattern]) => normalize(pattern))
    .filter(Boolean)
    .map((pattern) => picomatch(pattern, { dot: true, nonegate: true, noextglob: true }));

  return (path) => {
    const parts = path.split('/');
    return parts.some((_, index) => {
      const ancestor = parts.slice(0, index + 1).join('/');
      return matchers.some((matches) => matches(ancestor));
    });
  };
}

function normalize(pattern: string): string {
  return (
    pattern
      .trim()
      // `/test`, `./test` and `test/` all mean the folder `test`.
      .replace(/^\.?\/+/, '')
      .replace(/\/+$/, '')
      // Parentheses are common in folder names, as in the route groups of Next.js.
      .replace(/[()]/g, '\\$&')
  );
}
