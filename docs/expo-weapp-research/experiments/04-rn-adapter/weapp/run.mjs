import { cpSync, mkdirSync, rmSync, watch, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = dirname(fileURLToPath(import.meta.url));
const [experiment = 'adapter', ...options] = process.argv.slice(2);
const sources = {
  baseline: '../../01-taro-baseline/src',
  rnw: '../../02-rnw-taro/src',
  'rnw-patch': '../../02-rnw-taro/src',
  adapter: '../expo/src',
  layout: '../expo/src',
  'expo-module': '../../05-expo-module/src',
  'router-native': '../../06-expo-router/src',
  'router-single': '../../06-expo-router/src',
  business: '../../07-business-components/src',
  'benchmark-baseline': '../../08-benchmark/workload',
  'benchmark-rnw': '../../08-benchmark/workload',
  'benchmark-adapter': '../../08-benchmark/workload',
};
const args = new Set(options);
if (!Object.hasOwn(sources, experiment) || options.some((option) => !['--watch', '--dev', '--prepare'].includes(option))) {
  console.error(`Usage: node run.mjs [${Object.keys(sources).join('|')}] [--dev] [--watch] [--prepare]`);
  process.exit(1);
}

const output = process.env.WEAPP_OUTPUT || 'dist';
const source = resolve(root, sources[experiment]);
const destination = resolve(root, 'src/proof');
const nativeRoutes = experiment === 'router-native';
const pages = nativeRoutes ? ['pages/index/index', 'pages/detail/index'] : ['pages/index/index'];

rmSync(destination, { recursive: true, force: true });
mkdirSync(destination, { recursive: true });
function stageSource() {
  cpSync(source, destination, { recursive: true });
  if (experiment === 'rnw-patch') {
    cpSync(resolve(root, '../../03-rnw-patch/create-element.ts'), resolve(destination, 'create-element.ts'));
  }
}
stageSource();
const entry = { adapter: 'Counter', layout: 'LayoutLab', 'router-native': 'Home', 'router-single': 'Single' }[experiment] || 'Page';
writeFileSync(resolve(destination, 'index.ts'), `export { default } from './${entry}';\n`);
writeFileSync(resolve(root, 'src/app.config.ts'), `export default defineAppConfig(${JSON.stringify({
  pages,
  window: { navigationBarTitleText: 'Expo WeApp PoC' },
  ...(experiment === 'expo-module' && {
    permission: { 'scope.userLocation': { desc: '用于验证前台定位' } },
    requiredPrivateInfos: ['getLocation'],
  }),
})});\n`);

if (args.has('--prepare')) process.exit(0);

const watching = args.has('--watch');
const child = spawn(process.execPath, [
  resolve(root, 'node_modules/@tarojs/cli/bin/taro'),
  'build', '--type', 'weapp', ...(watching ? ['--watch'] : []),
], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: watching || args.has('--dev') ? 'development' : 'production',
    WEAPP_EXPERIMENT: experiment,
    WEAPP_OUTPUT: output,
  },
});
const watcher = watching ? watch(source, { recursive: true }, stageSource) : undefined;
child.on('exit', (code) => {
  watcher?.close();
  process.exitCode = code ?? 1;
});
