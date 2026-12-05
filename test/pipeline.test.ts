import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { buildWeapp, watchWeapp } from '../dist/build.js';
import { stubModuleCode } from '../packages/cli/src/build/stub.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = promisify(execFile);

async function fixture(t?, files?, config?): Promise<any> {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-pipeline-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries<any>(files)) {
    await mkdir(dirname(join(cwd, name)), { recursive: true });
    await writeFile(join(cwd, name), source);
  }
  const configFile = join(cwd, 'weapp.config.mjs');
  const serialize = (value) => {
    if (value instanceof RegExp) return String(value);
    if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`;
    if (value && typeof value === 'object')
      return `{${Object.entries<any>(value)
        .map(([key, item]) => `${JSON.stringify(key)}:${serialize(item)}`)
        .join(',')}}`;
    return JSON.stringify(value);
  };
  await writeFile(configFile, `export default ${serialize(config)};`);
  return { cwd, configFile };
}

function executePage(output?, route?, wx = {}): any {
  const modules = new Map<any, any>();
  let definition;
  function load(path?): any {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (id) => load(resolve(dirname(path), id)),
        Page: (page) => {
          definition = page;
        },
        Component() {},
        console,
        wx,
        setTimeout,
        clearTimeout,
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, `${route}.js`));
  const page = {
    ...definition,
    data: { tree: [] },
    sets: [],
    setData(change, callback): any {
      Object.assign(this.data, structuredClone(change));
      this.sets.push(change);
      callback?.();
    },
  };
  page.onLoad({});
  return page;
}

function flatten(node?): any {
  return [node, ...(node.children ?? []).flatMap(flatten)];
}
function treeNodes(page?): any {
  return (page.data.tree ?? []).flatMap(flatten);
}
function findTestId(page?, testID?): any {
  return treeNodes(page).find((node) => node.testID === testID);
}
function textOf(node?): any {
  return node.type === '#text' ? node.text : (node.children ?? []).map(textOf).join('');
}

test('alias and exclude rules replace modules with runtime-throwing stubs', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { View, Text, Pressable } from 'react-native';
      import { aliasedValue } from 'aliased';
      import MissingDefault, { named } from 'excluded-pkg/sub';
      import RegexMissing from 'regex-only';
      const Widget = require('./widgets/Foo');
      export default function App() {
        return <View>
          <Text testID="aliased">{aliasedValue}</Text>
          <Pressable testID="call" onPress={() => { MissingDefault(); named(); RegexMissing(); Widget(); }}><Text>call</Text></Pressable>
        </View>;
      }
    `,
      'actual.ts': 'export const aliasedValue = "alias works";',
      'widgets/Foo.tsx': 'require("native-only-widget"); export default function Foo(){}',
    },
    {
      pages: { 'pages/index/index': './App.tsx' },
      alias: { aliased: './actual.ts', blocked: false },
      exclude: ['excluded-pkg', 'widgets/Foo', /regex-only/],
    },
  );
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const page = executePage(output, 'pages/index/index');
  assert.equal(textOf(findTestId(page, 'aliased')), 'alias works');
  const button = findTestId(page, 'call');
  assert.throws(
    () =>
      page.onWeappEvent({
        type: 'tap',
        currentTarget: { dataset: { nodeId: String(button.id) } },
        detail: {},
        timeStamp: 1,
      }),
    /excluded-pkg\/sub is excluded from the react-native-weapp build/,
  );
});

test('build diagnostics summarize resolved shims and stubs without exposing configuration values', async (t) => {
  const { configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { Text } from 'react-native';
      import * as SecureStore from 'expo-secure-store';
      import * as Haptics from 'expo-haptics';
      import widgets from 'expo-widgets';
      export default function App() {
        return <Text>{String(SecureStore.isAvailableAsync)}:{Haptics.custom}:{String(widgets)}:{process.env.EXPO_PUBLIC_TEST_SECRET}</Text>;
      }
    `,
      'custom.js': 'export const custom = "user alias";',
      '.env': 'EXPO_PUBLIC_TEST_SECRET=private-config-value',
    },
    {
      pages: { 'pages/index/index': './App.tsx' },
      alias: { 'expo-haptics': './custom.js' },
      web: true,
    },
  );
  const { stderr } = await run(process.execPath, [cli, configFile]);
  assert.match(stderr, /Compatibility shims resolved: expo-secure-store/);
  assert.match(stderr, /expo-secure-store: is unavailable; storage operations fail/);
  assert.match(stderr, /Excluded modules resolved as stubs: expo-widgets/);
  assert.doesNotMatch(stderr, /expo-haptics|private-config-value/);
  assert.equal((stderr.match(/Compatibility shims resolved/g) ?? []).length, 1);
  assert.equal((stderr.match(/Excluded modules resolved as stubs/g) ?? []).length, 1);
});

test('exclusion regexes match every specifier and resolved path independently', async (t) => {
  const { configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import 'native-one';
      import 'native-two';
      import './widgets/first';
      import './widgets/second';
      export default function App() { return null; }
    `,
      'widgets/first.weapp.ts': 'import "missing-native-dependency";',
      'widgets/second.weapp.ts': 'import "missing-native-dependency";',
    },
    {
      pages: { 'pages/index/index': './App.tsx' },
      exclude: [/^native-/g, /\/widgets\/\w+\.weapp\.ts$/g],
      web: true,
    },
  );

  const { stderr } = await run(process.execPath, [cli, configFile]);
  assert.match(
    stderr,
    /Excluded modules resolved as stubs: \.\/widgets\/first, \.\/widgets\/second, native-one, native-two\./,
  );
});

test('the most specific alias wins and directory aliases handle the separator', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { Text } from 'react-native';
      import { label } from '@/feature';
      import { name } from '@/other';
      export default function App() { return <Text testID="alias">{label} {name}</Text>; }
    `,
      'src/feature.ts': 'export const label = "broad";',
      'src/other.ts': 'export const name = "directory";',
      'special.ts': 'export const label = "specific";',
    },
    {
      pages: { 'pages/index/index': './App.tsx' },
      alias: { '@/': './src', '@/feature': './special.ts' },
    },
  );

  await run(process.execPath, [cli, configFile]);
  const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index');
  assert.equal(textOf(findTestId(page, 'alias')), 'specific directory');
});

test('Expo configuration omits private fields from WeChat and web builds', async (t) => {
  const config = {
    name: 'Example',
    _internal: { token: 'DUMMY_INTERNAL_SECRET' },
    hooks: { token: 'DUMMY_HOOK_SECRET' },
    ios: { bundleIdentifier: 'example.ios', config: { token: 'DUMMY_IOS_SECRET' } },
    android: { package: 'example.android', config: { token: 'DUMMY_ANDROID_SECRET' } },
    updates: {
      url: 'https://example.test/updates',
      codeSigningCertificate: 'DUMMY_CERT_SECRET',
      codeSigningMetadata: { keyid: 'DUMMY_SIGNING_SECRET' },
    },
    extra: { visible: 'public' },
  };
  for (const mode of ['automatic', 'explicit-object', 'explicit-wrapped', 'explicit-json']) {
    const files = {
      'App.tsx':
        'import { Text } from "react-native"; import Constants from "expo-constants"; export default function App(){return <Text testID="config">{JSON.stringify(Constants.expoConfig)}</Text>}',
      'app.json': JSON.stringify({ expo: config }),
    };
    const options: any = { pages: { 'pages/index/index': './App.tsx' }, web: true };
    if (mode === 'explicit-object') options.expoConfig = config;
    if (mode === 'explicit-wrapped') options.expoConfig = { expo: config };
    if (mode === 'explicit-json') options.expoConfig = 'app.json';
    const { cwd, configFile } = await fixture(t, files, options);
    await run(process.execPath, [cli, configFile]);
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index');
    const exposed = JSON.parse(textOf(findTestId(page, 'config')));
    assert.deepEqual(exposed, {
      name: 'Example',
      ios: { bundleIdentifier: 'example.ios' },
      android: { package: 'example.android' },
      updates: { url: 'https://example.test/updates' },
      extra: { visible: 'public' },
    });
    const web = await readFile(join(cwd, 'dist-web/app.js'), 'utf8');
    assert.doesNotMatch(web, /DUMMY_(?:INTERNAL|HOOK|IOS|ANDROID|CERT|SIGNING)_SECRET/);
    assert.match(web, /example\.ios/);
  }
});

test('shim paths decode spaces and non-ASCII characters in installed package paths', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp 空格 '));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const source = fileURLToPath(new URL('../packages/shims/dist/shims/index.js', import.meta.url));
  await copyFile(source, join(cwd, 'index.js'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  const { shimMap }: any = await import(pathToFileURL(join(cwd, 'index.js')).href);
  const actualDir = await realpath(cwd);
  assert.equal(shimMap['expo-constants'], join(actualDir, 'expo-constants.js'));
  assert.equal(shimMap['expo-file-system/legacy'], join(actualDir, 'expo-file-system.js'));
});

test('manual pages cannot collide with scanned router pages', async (t) => {
  const { configFile } = await fixture(
    t,
    {
      'app/index.tsx': 'export default function Index(){ return null }',
      'Other.tsx': 'export default function Other(){ return null }',
    },
    {
      pages: { 'pages/index/index': './Other.tsx' },
      router: { appDir: './app' },
    },
  );
  await assert.rejects(
    run(process.execPath, [cli, configFile]),
    /Configured page pages\/index\/index conflicts with a scanned router page/,
  );
});

test('exclusion stubs have thenable-safe dynamic shapes', () => {
  const module = { exports: {} };
  runInNewContext(stubModuleCode('native-module'), { module, exports: module.exports });
  const stub: any = module.exports;
  assert.equal(stub.__esModule, true);
  assert.equal(stub.then, undefined);
  assert.equal(`${stub}`, '');
  assert.equal(stub.deeply.nested, stub);
  assert.throws(() => stub(), /native-module is excluded/);
  assert.throws(() => new stub(), /native-module is excluded/);
});

test('invalid fixed aliases are rejected and false aliases build as stubs', async (t) => {
  const bad = await fixture(
    t,
    { 'App.tsx': 'export default function App(){ return null }' },
    {
      pages: { 'pages/index/index': './App.tsx' },
      alias: { 'react-native': './actual.ts' },
    },
  );
  await assert.rejects(run(process.execPath, [cli, bad.configFile]), /alias cannot override/);

  const good = await fixture(
    t,
    { 'App.tsx': 'import x from "blocked"; export default function App(){return null}' },
    {
      pages: { 'pages/index/index': './App.tsx' },
      alias: { blocked: false },
    },
  );
  await run(process.execPath, [cli, good.configFile]);
});

test('private API declarations are explicit, validated and preserved in app.json', async (t) => {
  const base = { pages: { 'pages/index/index': './App.tsx' } };
  const declarations = {
    requiredPrivateInfos: ['getLocation', 'startLocationUpdate', 'onLocationChange'],
    permission: { 'scope.userLocation': { desc: '用于显示附近门店' } },
  };
  const { cwd, configFile } = await fixture(
    t,
    { 'App.tsx': 'export default function App() { return null; }' },
    { ...base, ...declarations },
  );
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp/app.json');
  const original = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(original, {
    pages: ['pages/index/index'],
    window: {},
    lazyCodeLoading: 'requiredComponents',
    ...declarations,
  });
  for (const requiredPrivateInfos of [null, 'getLocation', [42], ['']]) {
    await assert.rejects(buildWeapp({ ...base, requiredPrivateInfos }, cwd), /requiredPrivateInfos must be/);
  }
  for (const permission of [
    null,
    [],
    { 'scope.userLocation': true },
    { 'scope.userLocation': { desc: 42 } },
    { 'scope.userLocation': { desc: ' ' } },
    { 'scope.userLocation': { desc: 'x'.repeat(31) } },
  ]) {
    await assert.rejects(buildWeapp({ ...base, permission }, cwd), /permission must map/);
  }
  assert.deepEqual(
    JSON.parse(await readFile(output, 'utf8')),
    original,
    'invalid declarations do not replace the last build',
  );
  await buildWeapp(base, cwd);
  const omitted = JSON.parse(await readFile(output, 'utf8'));
  assert.equal(Object.hasOwn(omitted, 'permission'), false);
  assert.equal(Object.hasOwn(omitted, 'requiredPrivateInfos'), false);
});

test('env defines dotenv values safely and platform extension order wins', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { Text } from 'react-native';
      import { a } from './both';
      import { b } from './nativeOnly';
      export default function App(){ return <Text testID="env">{process.env.EXPO_PUBLIC_A}|{process.env.EXPO_PUBLIC_B}|{String(process.env.SECRET)}|{String(__DEV__)}|{MY_CONST}|{a}|{b}|{process.env.EXPO_PUBLIC_C}|{Object.keys(process.env).length}|{process.env.EXPO_PUBLIC_MULTILINE}</Text> }
    `,
      '.env':
        'EXPO_PUBLIC_A=env-a\nexport EXPO_PUBLIC_B="env b # kept" # comment\nEXPO_PUBLIC_MULTILINE="first\nsecond"\nSECRET=nope\n',
      '.env.local': 'EXPO_PUBLIC_A=local-a\nEXPO_PUBLIC_C=local-c',
      'both.ts': 'export const a="plain"',
      'both.native.ts': 'export const a="native"',
      'both.weapp.ts': 'export const a="weapp"',
      'nativeOnly.ts': 'export const b="plain-b"',
      'nativeOnly.native.ts': 'export const b="native-b"',
    },
    {
      pages: { 'pages/index/index': './App.tsx' },
      define: { MY_CONST: 42 },
    },
  );
  await run(process.execPath, [cli, configFile], { env: { ...process.env, EXPO_PUBLIC_A: 'process-a' } });
  const output = join(cwd, 'dist-weapp');
  const page = executePage(output, 'pages/index/index');
  assert.equal(
    textOf(findTestId(page, 'env')),
    'process-a|env b # kept|undefined|false|42|weapp|native-b|local-c|0|first\nsecond',
  );
  const js = await readFile(join(output, 'pages/index/index.js'), 'utf8');
  assert.equal(js.includes('process.env.EXPO_PUBLIC_'), false);
  assert.equal(js.includes('nope'), false);

  const disabled = await fixture(
    t,
    {
      'App.tsx':
        'import { Text } from "react-native"; export default function App(){ return <Text testID="env">{String(typeof process)}</Text> }',
      '.env': 'EXPO_PUBLIC_A=env-a',
    },
    { pages: { 'pages/index/index': './App.tsx' }, env: false },
  );
  await run(process.execPath, [cli, disabled.configFile]);
  executePage(join(disabled.cwd, 'dist-weapp'), 'pages/index/index');
});

test('dotenv files that cannot be read fail the build', async (t) => {
  const { configFile } = await fixture(
    t,
    {
      'App.tsx': 'export default function App() { return null; }',
      '.env/placeholder': '',
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  await assert.rejects(run(process.execPath, [cli, configFile]), /EISDIR/);
});

test('deep React Native imports use explicit implementations and warn once for unknown paths', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'node_modules/fake-lib/package.json': '{"name":"fake-lib","main":"index.js","type":"module"}',
      'node_modules/fake-lib/index.js': `
      import codegen from 'react-native/Libraries/Utilities/codegenNativeComponent';
      import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
      import AppContainer from 'react-native/Libraries/ReactNative/AppContainer';
      import { isEnabled } from 'react-native/Libraries/Pressability/PressabilityDebug';
      import unknown from 'react-native/Libraries/Unknown/Thing';
      import PlatformDeep from 'react-native/Libraries/Utilities/Platform';
      import { Platform } from 'react-native';
      import { requiredFocus } from './cjs.cjs';
      export const platformIdentity = () => Platform === PlatformDeep && Platform.constants === PlatformDeep.constants;
      export const platformVersion = () => PlatformDeep.Version;
      export const NativeThing = codegen('NativeThing');
      export const focused = () => TextInputState.currentlyFocusedInput();
      export const debug = () => isEnabled();
      export const Container = AppContainer;
      export const unknownThing = unknown;
      export { requiredFocus };
    `,
      'node_modules/fake-lib/cjs.cjs':
        'module.exports.requiredFocus = () => require("react-native/Libraries/Components/TextInput/TextInputState").currentlyFocusedInput();',
      'App.tsx': `
      import { Text } from 'react-native';
      import { NativeThing, focused, debug, Container, requiredFocus, platformIdentity, platformVersion } from 'fake-lib';
      export default function App(){ return <Container><NativeThing testID="native"><Text testID="deep">{String(focused())}:{String(debug())}:{String(requiredFocus())}:{String(platformIdentity())}:{platformVersion()}</Text></NativeThing></Container> }
    `,
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  const result = await run(process.execPath, [cli, configFile]);
  const warnings = `${result.stdout}${result.stderr}`.match(/stubbed React Native internal import/g) ?? [];
  assert.equal(warnings.length, 1);
  assert.match(`${result.stdout}${result.stderr}`, /react-native\/Libraries\/Unknown\/Thing/);
  for (const [api, version] of [
    [{}, '0'],
    [{ getAppBaseInfo: () => ({ SDKVersion: '3.9.0' }) }, '3.9.0'],
  ] as const) {
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', api);
    assert.ok(findTestId(page, 'native'));
    assert.equal(textOf(findTestId(page, 'deep')), `null:false:null:true:${version}`);
    page.onUnload();
  }
});

test('missing React Native exports produce one summary and parse errors carry the Flow hint', async (t) => {
  const missing = await fixture(
    t,
    {
      'App.tsx':
        'import { View, Text, NoSuchExport } from "react-native"; export default function App(){ return <View><Text>{String(NoSuchExport)}</Text></View> }',
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  const built = await run(process.execPath, [cli, missing.configFile]);
  assert.match(`${built.stdout}${built.stderr}`, /React Native exports used but not provided: NoSuchExport/);

  const flow = await fixture(
    t,
    {
      'node_modules/flow-lib/package.json': '{"name":"flow-lib","main":"index.js"}',
      'node_modules/flow-lib/index.js': '// @flow\nopaque type Value: number = number;\nexport const x = 1;',
      'App.tsx': 'import "flow-lib"; export default function App(){ return null }',
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  const flowResult = await run(process.execPath, [cli, flow.configFile]).then(
    () => null,
    (error: any) => error,
  );
  assert.ok(flowResult, 'Flow package build should fail');
  assert.match(`${flowResult.stdout}${flowResult.stderr}`, /Flow-typed source.*alias.*exclude/s);

  const unresolved = await fixture(
    t,
    {
      'App.tsx': 'import "definitely-missing-package"; export default function App(){ return null }',
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  await assert.rejects(run(process.execPath, [cli, unresolved.configFile]), /add it to `alias` or `exclude`/);
});

test('compatibility reports attribute missing RN and Expo exports and rank independent application frequency', async (t) => {
  const reports: string[] = [];
  for (const [sample, module] of [
    ['first', 'expo-clipboard'],
    ['second', 'expo-location'],
  ]) {
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': `import { Text, NoSuchExport as nativeGap } from 'react-native'; import { NoSuchExport as shimGap } from '${module}'; export default function App() { return <Text>{String(nativeGap) + ':' + String(shimGap)}</Text>; }`,
      },
      { pages: { 'pages/index/index': './App.tsx', 'pages/other/index': './App.tsx' }, web: true },
    );
    const built = await run(process.execPath, [cli, configFile]);
    assert.match(built.stderr, /React Native exports used but not provided: NoSuchExport/);
    assert.match(built.stderr, new RegExp(`Compatibility exports used but not provided: ${module}\\.NoSuchExport`));
    const native = join(cwd, 'dist-weapp/compatibility-report.json');
    const web = join(cwd, 'dist-web/compatibility-report.json');
    const report = JSON.parse(await readFile(native, 'utf8'));
    assert.deepEqual(report.missingExports, [
      { module, name: 'NoSuchExport' },
      { module: 'react-native', name: 'NoSuchExport' },
    ]);
    assert.deepEqual(JSON.parse(await readFile(web, 'utf8')), report);
    assert.equal(JSON.stringify(report).includes(cwd), false, 'reports must not disclose absolute local paths');
    assert.equal(report.version, 1);
    assert.ok(report.shims.includes(module));
    reports.push(`${sample}=${native}`, `${sample}=${web}`, `${sample}=${native}`);
  }
  const script = fileURLToPath(new URL('../scripts/report-compatibility.ts', import.meta.url));
  const summary = JSON.parse((await run(process.execPath, ['--import', 'tsx', script, ...reports])).stdout);
  assert.deepEqual(summary, {
    samples: ['first', 'second'],
    missingExports: [
      { module: 'react-native', name: 'NoSuchExport', frequency: 2, samples: ['first', 'second'] },
      { module: 'expo-clipboard', name: 'NoSuchExport', frequency: 1, samples: ['first'] },
      { module: 'expo-location', name: 'NoSuchExport', frequency: 1, samples: ['second'] },
    ],
  });
  await assert.rejects(run(process.execPath, ['--import', 'tsx', script]), /Usage:/);
  await assert.rejects(run(process.execPath, ['--import', 'tsx', script, 'unlabeled.json']), /must be labeled/);
});

test('compatibility reports record missing default exports without mistaking alias identifiers for exports', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `import { Text } from 'react-native'; import LocalAlias from 'expo-sharing'; export default function App() { return <Text>{String(LocalAlias)}</Text>; }`,
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  await run(process.execPath, [cli, configFile]);
  const report = JSON.parse(await readFile(join(cwd, 'dist-weapp/compatibility-report.json'), 'utf8'));
  assert.deepEqual(report.missingExports, [{ module: 'expo-sharing', name: 'default' }]);
  const script = fileURLToPath(new URL('../scripts/report-compatibility.ts', import.meta.url));
  for (const value of [
    { version: 2, missingExports: [] },
    { version: 1, missingExports: [{ module: 'expo-sharing', name: null }] },
  ]) {
    const path = join(cwd, 'invalid-report.json');
    await writeFile(path, JSON.stringify(value));
    await assert.rejects(
      run(process.execPath, ['--import', 'tsx', script, `app=${path}`]),
      /Unsupported compatibility report|Invalid missing export/,
    );
  }
});

test('compatibility reports leave user aliases and unrelated library warnings outside shim attribution', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `import { Text } from 'react-native'; import { NoSuchExport } from 'expo-sharing'; import { OtherGap } from 'other-library'; export default function App() { return <Text>{String(NoSuchExport) + String(OtherGap)}</Text>; }`,
      'sharing.ts': 'export const provided = true;',
      'node_modules/other-library/package.json': '{"name":"other-library","main":"index.js"}',
      'node_modules/other-library/index.js': 'export const provided = true;',
    },
    { pages: { 'pages/index/index': './App.tsx' }, alias: { 'expo-sharing': './sharing.ts' } },
  );
  const built = await run(process.execPath, [cli, configFile]);
  assert.match(built.stderr, /SHIMMED_EXPORT/);
  assert.match(built.stderr, /NoSuchExport/);
  assert.match(built.stderr, /OtherGap/);
  const report = JSON.parse(await readFile(join(cwd, 'dist-weapp/compatibility-report.json'), 'utf8'));
  assert.deepEqual(report.missingExports, []);
  assert.deepEqual(report.shims, []);
  assert.deepEqual(report.excludedModules, []);
});

test('share configuration rejects invalid switches and timeline without message before writing output', async (t) => {
  for (const share of [
    null,
    true,
    [],
    { message: 'true' },
    { timeline: 1 },
    { invalid: true },
    { timeline: true },
    { message: false, timeline: true },
  ]) {
    const { cwd, configFile } = await fixture(
      t,
      { 'App.tsx': 'export default function App() { return null; }' },
      { pages: { 'pages/index/index': './App.tsx' }, share, web: true },
    );
    await assert.rejects(
      run(process.execPath, [cli, configFile]),
      /share must be an object|share\.timeline requires share\.message/,
    );
    for (const output of ['dist-weapp', 'dist-web'])
      await assert.rejects(fs.access(join(cwd, output)), { code: 'ENOENT' });
  }
});

test('shared template is emitted once and page entries stay small', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx':
        'import { View, Text } from "react-native"; export default function App(){ return <View><Text>hello</Text></View> }',
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const template = await readFile(join(output, 'templates/node.wxml'), 'utf8');
  assert.match(template, /<template name="node0">/);
  const pageWxml = await readFile(join(output, 'pages/index/index.wxml'), 'utf8');
  assert.match(pageWxml, /<import src="\/templates\/node\.wxml" \/>/);
  assert.ok(Buffer.byteLength(pageWxml) < 400);
  const segmentWxml = await readFile(join(output, 'components/rn-segment/index.wxml'), 'utf8');
  assert.match(segmentWxml, /<import src="\/templates\/node\.wxml" \/>/);
});

test('a blocked Web output leaves the Mini Program destination untouched', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': 'export default function App() { return null; }',
      'dist-web/keep.txt': 'existing files',
    },
    { pages: { 'pages/index/index': './App.tsx' }, web: true },
  );
  const output = join(cwd, 'dist-weapp');

  await assert.rejects(run(process.execPath, [cli, configFile]), /not generated by react-native-weapp: .*dist-web/);
  await assert.rejects(readdir(output), { code: 'ENOENT' });

  await rm(join(cwd, 'dist-web'), { recursive: true });
  await run(process.execPath, [cli, configFile]);
  const previous = await readFile(join(output, 'pages/index/index.js'), 'utf8');
  await writeFile(join(cwd, 'App.tsx'), 'export default function App() { return "updated screen"; }');
  await rm(join(cwd, 'dist-web/.react-native-weapp'));

  await assert.rejects(run(process.execPath, [cli, configFile]), /not generated by react-native-weapp: .*dist-web/);
  assert.equal(await readFile(join(output, 'pages/index/index.js'), 'utf8'), previous);
});

test('Web and Mini Program output names must differ beyond letter case', async (t) => {
  const { configFile } = await fixture(
    t,
    {
      'App.tsx': 'export default function App() { return null; }',
    },
    { pages: { 'pages/index/index': './App.tsx' }, outDir: 'Build', web: { outDir: 'build' } },
  );

  await assert.rejects(run(process.execPath, [cli, configFile]), /web\.outDir must be different from outDir/);
});

test('a failed Web install restores both previous builds', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': 'export default function App() { return "original screen"; }',
      'fail-install.mjs': `
      import fs from 'node:fs/promises';
      import { syncBuiltinESMExports } from 'node:module';
      import { basename } from 'node:path';
      const rename = fs.rename;
      fs.rename = async (source, target) => {
        if (basename(source) === 'web' && basename(target) === 'dist-web') {
          throw new Error('simulated Web output failure');
        }
        await rename(source, target);
      };
      syncBuiltinESMExports();
    `,
    },
    { pages: { 'pages/index/index': './App.tsx' }, web: true },
  );
  const paths = ['dist-weapp/pages/index/index.js', 'dist-web/app.js'].map((file) => join(cwd, file));
  await run(process.execPath, [cli, configFile]);
  await writeFile(join(cwd, 'App.tsx'), 'export default function App() { return "updated screen"; }');

  await assert.rejects(
    run(process.execPath, ['--import', join(cwd, 'fail-install.mjs'), cli, configFile]),
    /simulated Web output failure/,
  );
  for (const path of paths) assert.match(await readFile(path, 'utf8'), /original screen/);
  assert.ok(!(await readdir(cwd)).some((name) => name.startsWith('.react-native-weapp-')));

  await run(process.execPath, [cli, configFile]);
  for (const path of paths) assert.match(await readFile(path, 'utf8'), /updated screen/);
});

test('overlapping builds cannot publish to the same destinations', async (t) => {
  const firstConfig = { pages: { 'pages/index/index': './First.tsx' }, web: true };
  const secondConfig = { pages: { 'pages/index/index': './Second.tsx' }, web: true };
  const { cwd } = await fixture(
    t,
    {
      'First.tsx': 'export default function App() { return "first screen"; }',
      'Second.tsx': 'export default function App() { return "second screen"; }',
    },
    firstConfig,
  );

  let pause = true;
  let signalMoved;
  let resume;
  const moved = new Promise<void>((resolve) => {
    signalMoved = resolve;
  });
  const proceed = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const rename = fs.rename;
  t.mock.method(fs, 'rename', async (source, target) => {
    await rename(source, target);
    if (pause && basename(source) === 'project' && target === join(cwd, 'dist-weapp')) {
      pause = false;
      signalMoved();
      await proceed;
    }
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const first = buildWeapp(firstConfig, cwd);
  try {
    await Promise.race([moved, first]);
    await assert.rejects(buildWeapp(secondConfig, cwd), /already publishing .*dist-weapp/);
    await assert.rejects(buildWeapp({ ...secondConfig, outDir: 'other-weapp' }, cwd), /already publishing .*dist-web/);
  } finally {
    resume();
    await first;
  }

  const output = ['dist-weapp/pages/index/index.js', 'dist-web/app.js'];
  for (const path of output) assert.match(await readFile(join(cwd, path), 'utf8'), /first screen/);
  await buildWeapp(secondConfig, cwd);
  for (const path of output) assert.match(await readFile(join(cwd, path), 'utf8'), /second screen/);
  assert.ok(!(await readdir(cwd)).some((name) => name.startsWith('.react-native-weapp-')));
});

test('optimizeImages recompresses png and jpeg, emits webp on request, and passes gif through', async (t) => {
  const sharp: any = (await import('sharp')).default;
  const { randomBytes }: any = await import('node:crypto');
  const width = 480;
  const height = 480;
  const noisy = await sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .blur(6)
    .png()
    .toBuffer();
  const noisyJpeg = await sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .blur(6)
    .jpeg({ quality: 95 })
    .toBuffer();
  const gif = await sharp(randomBytes(64 * 64 * 3), { raw: { width: 64, height: 64, channels: 3 } })
    .gif()
    .toBuffer();
  const files = {
    'cat.png': noisy,
    'cat.jpg': noisyJpeg,
    'anim.gif': gif,
    'App.tsx':
      'import { View, Image } from "react-native"; import cat from "./cat.png"; import catJpg from "./cat.jpg"; import anim from "./anim.gif"; export default function App(){ return <View><Image source={cat}/><Image source={catJpg}/><Image source={anim}/></View> }',
  };
  const assetNames = async (output) => (await readdir(join(output, 'assets'))).sort();
  const assetSize = async (output, partial) => {
    const name = (await assetNames(output)).find((item) => item.includes(partial));
    return { name, size: (await readFile(join(output, 'assets', name!))).length };
  };

  const plain = await fixture(t, files, { pages: { 'pages/index/index': './App.tsx' } });
  await run(process.execPath, [cli, plain.configFile]);
  const plainOut = join(plain.cwd, 'dist-weapp');
  const plainPng = await assetSize(plainOut, 'cat.png');
  assert.equal(plainPng.size, noisy.length, 'without optimizeImages assets are copied byte-identically');

  const optimized = await fixture(t, files, { pages: { 'pages/index/index': './App.tsx' }, optimizeImages: true });
  await run(process.execPath, [cli, optimized.configFile]);
  const optOut = join(optimized.cwd, 'dist-weapp');
  const optPng = await assetSize(optOut, 'cat.png');
  const optJpg = await assetSize(optOut, 'cat.jpg');
  assert.ok(optPng.size < noisy.length * 0.8, `png recompressed (${noisy.length} -> ${optPng.size})`);
  assert.ok(optJpg.size < noisyJpeg.length * 0.8, `jpeg recompressed (${noisyJpeg.length} -> ${optJpg.size})`);
  const pngMeta = await sharp(await readFile(join(optOut, 'assets', optPng.name!))).metadata();
  assert.equal(pngMeta.width, width, 'dimensions preserved');
  assert.equal(pngMeta.format, 'png', 'format kept by default');
  const gifAsset = await assetSize(optOut, 'anim.gif');
  assert.equal(gifAsset.size, gif.length, 'gif passes through unchanged');

  const webp = await fixture(t, files, {
    pages: { 'pages/index/index': './App.tsx' },
    optimizeImages: { format: 'webp', quality: 75 },
  });
  await run(process.execPath, [cli, webp.configFile]);
  const webpOut = join(webp.cwd, 'dist-weapp');
  const names = await assetNames(webpOut);
  assert.ok(
    names.some((name) => name.endsWith('cat.webp')),
    `webp extension emitted: ${names}`,
  );
  assert.ok(!names.some((name) => name.endsWith('cat.png') && !name.includes('anim')), 'no png for converted assets');
  const webpMeta = await sharp(
    await readFile(
      join(
        webpOut,
        'assets',
        names.find((name) => name.endsWith('cat.webp'))!,
      ),
    ),
  ).metadata();
  assert.equal(webpMeta.format, 'webp');
  const bundle = await readFile(join(webpOut, 'pages/index/index.js'), 'utf8');
  assert.match(bundle, /assets\/[\w-]+cat\.webp/, 'bundle references the webp asset path');
});

test('optimizeImages validates its configuration', async (t) => {
  const bad = await fixture(
    t,
    {
      'App.tsx': 'export default function App(){ return null }',
    },
    { pages: { 'pages/index/index': './App.tsx' }, optimizeImages: { quality: 500 } },
  );
  await assert.rejects(run(process.execPath, [cli, bad.configFile]), /quality must be between 1 and 100/);
});

test('image optimization resolves sharp independently for each project', async (t) => {
  const config = { pages: { 'pages/index/index': './App.tsx' }, web: true, optimizeImages: { format: 'webp' } };
  for (const marker of ['first encoder', 'second encoder']) {
    const { cwd } = await fixture(
      t,
      {
        'App.tsx':
          'import { Image } from "react-native"; import image from "./picture.png"; export default function App() { return <Image source={image} />; }',
        'picture.png': 'fixture bytes read by the mock encoder',
        'node_modules/sharp/package.json': '{"name":"sharp","main":"index.cjs"}',
        'node_modules/sharp/index.cjs': `module.exports = () => ({ webp: () => ({ toBuffer: async () => Buffer.from(${JSON.stringify(marker)}) }) });`,
      },
      config,
    );

    await buildWeapp(config, cwd);
    for (const target of ['dist-weapp', 'dist-web']) {
      const assets = join(cwd, target, 'assets');
      const [filename] = await readdir(assets);
      assert.match(filename, /picture\.webp$/);
      assert.equal(await readFile(join(assets, filename), 'utf8'), marker);
    }
  }
});

test('build resolves tsconfig paths, react-native entrypoints, and explicit dynamic app.config.ts', async (t) => {
  const { cwd } = await fixture(
    t,
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } },
      }),
      'app.config.ts': `export default { name: 'DynamicTS', version: '2.0.0' };`,
      'src/label.ts': `export const label = 'from-tsconfig';`,
      'node_modules/rn-entry-pkg/package.json': JSON.stringify({
        name: 'rn-entry-pkg',
        main: './browser.js',
        module: './browser.js',
        'react-native': './native.js',
        exports: {
          '.': {
            'react-native': './native.js',
            default: './browser.js',
          },
        },
      }),
      'node_modules/rn-entry-pkg/browser.js': `export const flavor = 'browser-wrong';`,
      'node_modules/rn-entry-pkg/native.js': `export const flavor = 'rn-correct';`,
      'App.tsx': `
        import { Text } from 'react-native';
        import Constants from 'expo-constants';
        import { label } from '@/label';
        import { flavor } from 'rn-entry-pkg';
        export default function App() {
          return <Text>{label + ':' + flavor + ':' + Constants.expoConfig?.name}</Text>;
        }
      `,
    },
    { pages: { 'pages/index/index': './App.tsx' }, expoConfig: './app.config.ts' },
  );
  await buildWeapp({ pages: { 'pages/index/index': './App.tsx' }, expoConfig: './app.config.ts' }, cwd);
  const code = await readFile(join(cwd, 'dist-weapp/pages/index/index.js'), 'utf8');
  assert.match(code, /from-tsconfig/);
  assert.match(code, /rn-correct/);
  assert.match(code, /DynamicTS/);
  assert.doesNotMatch(code, /browser-wrong/);
});

test('watchWeapp incrementally updates changed outputs without replacing unchanged files', async (t) => {
  const { cwd } = await fixture(
    t,
    {
      'App.tsx': `import { Text } from 'react-native'; export default function App() { return <Text>v1</Text>; }`,
    },
    { pages: { 'pages/index/index': './App.tsx' } },
  );
  let builds = 0;
  let resolveSecond!: () => void;
  const secondBuild = new Promise<void>((resolve) => {
    resolveSecond = resolve;
  });
  const handle = await watchWeapp({ pages: { 'pages/index/index': './App.tsx' } }, cwd, {
    onBuild() {
      builds++;
      if (builds === 2) resolveSecond();
    },
  });
  t.after(() => handle.close());
  const output = handle.output;
  assert.match(await readFile(join(output, 'pages/index/index.js'), 'utf8'), /v1/);
  const wxmlStatBefore = await fs.stat(join(output, 'templates/node.wxml'));
  await new Promise((r) => setTimeout(r, 30));
  await writeFile(
    join(cwd, 'App.tsx'),
    `import { Text } from 'react-native'; export default function App() { return <Text>v2</Text>; }`,
  );
  await secondBuild;
  assert.match(await readFile(join(output, 'pages/index/index.js'), 'utf8'), /v2/);
  const wxmlStatAfter = await fs.stat(join(output, 'templates/node.wxml'));
  assert.equal(wxmlStatAfter.mtimeMs, wxmlStatBefore.mtimeMs, 'unchanged templates keep their mtime in watch mode');
});
