import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');

/** @type {esbuild.BuildOptions} */
const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vscode'],
  logLevel: 'info',
  minify: production,
  sourcemap: !production,
};

const builds = [{ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js' }];
if (!production) {
  builds.push({
    ...common,
    entryPoints: ['test/integration/suite.ts'],
    outfile: 'dist-test/suite.js',
  });
}

if (process.argv.includes('--watch')) {
  for (const options of builds) {
    await (await esbuild.context(options)).watch();
  }
} else {
  await Promise.all(builds.map((options) => esbuild.build(options)));
}
