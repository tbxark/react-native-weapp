import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);
const staging = mkdtempSync(join(tmpdir(), 'react-native-weapp-workspace-build-'));
try {
  for (const name of ['components', 'web']) mkdirSync(join(root, 'packages', name, 'types'), { recursive: true });
  for (const file of ['index.d.ts', 'wx.d.ts'])
    copyFileSync(join(root, 'types', file), join(root, 'packages', 'components', 'types', file));
  copyFileSync(join(root, 'types', 'web.d.ts'), join(root, 'packages', 'web', 'types', 'web.d.ts'));
  execFileSync(
    process.execPath,
    [require.resolve('typescript/lib/tsc.js'), '-p', join(root, 'tsconfig.json'), '--outDir', staging],
    { cwd: root, stdio: 'inherit' },
  );
  for (const name of ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web']) {
    const output = join(root, 'packages', name, 'dist');
    rmSync(output, { recursive: true, force: true });
    cpSync(join(staging, 'packages', name, 'src'), output, { recursive: true });
  }
  const output = join(root, 'dist');
  rmSync(output, { recursive: true, force: true });
  cpSync(join(staging, 'src'), output, { recursive: true });
} finally {
  rmSync(staging, { recursive: true, force: true });
}
