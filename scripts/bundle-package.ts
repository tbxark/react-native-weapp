import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = resolve(process.argv[2] ?? join(root, 'dist-bundle'));
const entryNames = ['index', 'wx', 'web', 'config', 'cli'] as const;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const externalPackages = new Set([
  'react',
  'react/jsx-runtime',
  'react-reconciler',
  'react-reconciler/constants',
  'rolldown',
  '@babel/core',
  'babel-plugin-react-compiler',
  'sharp',
]);

const bundle = await rolldown({
  cwd: root,
  tsconfig: true,
  input: Object.fromEntries(entryNames.map((name) => [name, join(root, 'src', `${name}.ts`)])),
  external: (id) =>
    id.startsWith('node:') || externalPackages.has(id) || [...externalPackages].some((pkg) => id.startsWith(`${pkg}/`)),
  platform: 'neutral',
  resolve: {
    alias: {
      '@react-native-weapp/host-spec': join(root, 'packages/host-spec/src/host.ts'),
      '@react-native-weapp/runtime': join(root, 'packages/runtime/src/index.ts'),
      '@react-native-weapp/components': join(root, 'packages/components/src/index.ts'),
      '@react-native-weapp/shims': join(root, 'packages/shims/src/index.ts'),
      '@react-native-weapp/cli': join(root, 'packages/cli/src/index.ts'),
      '@react-native-weapp/web': join(root, 'packages/web/src/index.ts'),
    },
  },
});

try {
  await bundle.write({
    dir: join(outDir, 'dist'),
    format: 'esm',
    entryFileNames: '[name].js',
    chunkFileNames: 'chunks/[name]-[hash].js',
  });
} finally {
  await bundle.close();
}

cpSync(join(root, 'types'), join(outDir, 'types'), { recursive: true });
console.log(dirname(join(outDir, 'dist/index.js')));
