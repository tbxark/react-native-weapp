import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

function source(path) {
  return fileURLToPath(new URL(path, import.meta.url));
}

const [experiment = 'counter', profile, ...extra] = process.argv.slice(2);
const entries = {
  counter: { index: './page.tsx' },
  'router-native': { index: './router-home.ts', detail: './router-detail.ts' },
  'router-single': { index: './router-single.tsx' },
  'expo-module': { index: './expo-module.tsx' },
  benchmark: { index: './benchmark.tsx' },
  layout: { index: './layout.tsx' },
};
if (!Object.hasOwn(entries, experiment) || (profile && profile !== '--dev') || extra.length) {
  throw new Error(`Expected one of ${Object.keys(entries).join(', ')} followed by optional --dev`);
}

const production = profile !== '--dev';
const outputName = experiment === 'counter' && production ? 'dist' : `dist-${experiment}${production ? '' : '-dev'}`;
const output = source(`./${outputName}/`);
const input = Object.fromEntries(Object.entries(entries[experiment]).map(([name, file]) => [name, source(file)]));
const routerAliases = experiment.startsWith('router-') ? {
  'expo-router': source(`../06-expo-router/src/${experiment}.tsx`),
  '@tarojs/taro': source('./router-host.tsx'),
} : {};
const expoModuleAliases = experiment === 'expo-module' ? {
  'expo-clipboard': source('../05-expo-module/src/expo-clipboard.ts'),
  'expo-location': source('../05-expo-module/src/expo-location.ts'),
} : {};
const bundle = await rolldown({
  cwd: source('./'),
  input,
  platform: 'neutral',
  transform: {
    jsx: 'react-jsx',
    target: 'es2018',
    define: { 'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development') },
  },
  resolve: {
    mainFields: ['module', 'main'],
    extensions: ['.weapp.tsx', '.weapp.ts', '.tsx', '.ts', '.js', '.json'],
    alias: {
      'react-native': source('../04-rn-adapter/weapp/src/react-native-weapp.tsx'),
      '@tarojs/components': source('./host.ts'),
      ...routerAliases,
      ...expoModuleAliases,
    },
    modules: [source('./node_modules/'), 'node_modules'],
  },
  onwarn(warning, warn) {
    if (warning.code === 'UNRESOLVED_IMPORT') throw new Error(warning.message);
    warn(warning);
  },
});

await rm(output, { recursive: true, force: true });
await cp(source('./native/'), output, { recursive: true });
if (experiment === 'router-native' || experiment === 'expo-module') {
  const app = JSON.parse(await readFile(`${output}app.json`, 'utf8'));
  if (experiment === 'expo-module') {
    app.permission = { 'scope.userLocation': { desc: '用于验证前台定位' } };
    app.requiredPrivateInfos = ['getLocation'];
  } else {
    await cp(`${output}pages/index`, `${output}pages/detail`, { recursive: true });
    app.pages.push('pages/detail/index');
  }
  await writeFile(`${output}app.json`, JSON.stringify(app, null, 2) + '\n');
}
await bundle.write({
  dir: output,
  entryFileNames: 'pages/[name]/index.js',
  chunkFileNames: 'chunks/[name]-[hash].js',
  exports: 'none',
  format: 'cjs',
  minify: production,
});
await bundle.close();

// Generate a bounded WXML tree for this fixture.
const levels = experiment === 'layout' ? 8 : 6;
const templates = Array.from({ length: levels }, (_, depth) => {
  const children = depth < levels - 1
    ? `<block wx:for="{{node.children}}" wx:key="id"><template is="node${depth + 1}" data="{{node: item}}" /></block>`
    : '';
  return `
<template name="node${depth}">
  <block wx:if="{{node.type === '#text'}}">{{node.text}}</block>
  <text wx:elif="{{node.type === 'text'}}" style="{{node.style}}">
    <block wx:for="{{node.children}}" wx:key="id">{{item.text}}</block>
  </text>${experiment === 'layout' ? `
  <scroll-view wx:elif="{{node.type === 'scroll-view'}}" scroll-y="{{node.scrollY}}" style="{{node.style}}">${children}</scroll-view>` : ''}
  <view wx:else style="{{node.style}}" data-id="{{node.id}}" bindtap="onTap">
    ${children}
  </view>
</template>`;
}).join('\n');
const wxml = `${templates}
<block wx:for="{{tree}}" wx:key="id"><template is="node0" data="{{node: item}}" /></block>
`;
for (const name of Object.keys(input)) {
  await writeFile(`${output}pages/${name}/index.wxml`, wxml);
}
