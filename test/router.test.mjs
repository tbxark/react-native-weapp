import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { scanAppDir } from '../src/router/scan.js';
import { resolveHref, buildWeappUrl, normalizePath } from '../src/router/router.js';

async function appFixture(t, files) {
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-scan-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, 'app', name)), { recursive: true });
    await writeFile(join(cwd, 'app', name), source);
  }
  return join(cwd, 'app');
}

const pawlike = {
  '_layout.tsx': 'export default function L(){}',
  '(tabs)/_layout.tsx': 'export default function T(){}',
  '(tabs)/index.tsx': 'export default function H(){}',
  '(tabs)/pets.tsx': 'export default function P(){}',
  'pet/[id].tsx': 'export default function D(){}',
  'pet/create.tsx': 'export default function C(){}',
  'pet/photos.tsx': 'export default function Ph(){}',
  'settings/image-api.tsx': 'export default function S(){}',
  'tutorial.tsx': 'export default function Tu(){}',
  'onboarding.tsx': 'export default function O(){}',
  '+not-found.tsx': 'export default function N(){}',
  'widget/[id].tsx': 'export default function W(){}',
  'components.web.tsx': 'export default function X(){}',
  '__tests__/x.test.tsx': 'export default function Xt(){}',
  '_helpers.ts': 'export const a = 1;',
  'foo.test.tsx': 'export default function Ft(){}',
  'docs/[...rest].tsx': 'export default function R(){}',
};

test('scanAppDir maps a PawDays-like app directory to routes and pages', async (t) => {
  const appDir = await appFixture(t, pawlike);
  const { routes, manifest, initial } = await scanAppDir(appDir);
  const byName = Object.fromEntries(routes.map((route) => [route.name, route]));
  assert.equal(initial.pattern, '/');
  assert.equal(byName['(tabs)/index'].page, 'pages/index/index');
  assert.equal(byName['(tabs)/pets'].page, 'pages/pets/index');
  assert.equal(byName['pet/[id]'].page, 'pages/pet/_id_');
  assert.equal(byName['pet/create'].page, 'pages/pet/create');
  assert.equal(byName['widget/[id]'].page, 'pages/widget/_id_');
  assert.equal(byName['+not-found'].page, 'pages/_not-found/index');
  assert.equal(byName['tutorial'].page, 'pages/tutorial/index');
  assert.equal(byName['settings/image-api'].page, 'pages/settings/image-api');
  assert.equal(byName['docs/[...rest]'].page, 'pages/docs/_rest_');
  assert.ok(!byName['components.web'], 'web variant ignored');
  assert.ok(!byName['foo.test'], 'test file ignored');
  assert.ok(!byName._helpers, 'underscore ignored');
  assert.deepEqual(byName['(tabs)/pets'].layouts.map((file) => file.split('/').slice(-2).join('/')), ['app/_layout.tsx', '(tabs)/_layout.tsx']);
  assert.equal(byName['pet/[id]'].layouts.length, 1);
  assert.deepEqual(byName['pet/[id]'].segments, [{ type: 'static', value: 'pet' }, { type: 'param', name: 'id' }]);
  assert.equal(manifest.notFound, 'pages/_not-found/index');
  assert.equal(manifest.routes[0].pattern, '/', 'initial route first');
  const staticBeforeDynamic = manifest.routes.findIndex((r) => r.pattern === '/pet/create') < manifest.routes.findIndex((r) => r.pattern === '/pet/[id]');
  assert.ok(staticBeforeDynamic, 'static sorts before dynamic');
});

test('scanAppDir selects route and layout extensions in build resolution order', async (t) => {
  const extensions = [
    '.weapp.tsx', '.weapp.ts', '.weapp.jsx', '.weapp.js',
    '.native.tsx', '.native.ts', '.native.jsx', '.native.js',
    '.tsx', '.ts', '.jsx', '.js',
  ];
  const files = {
    '_layout.js': '',
    '_layout.native.tsx': '',
    '_layout.weapp.js': '',
    '_layout.weapp.ts': '',
    '(group)/_layout.tsx': '',
    '(group)/_layout.native.tsx': '',
    '(group)/_layout.weapp.js': '',
  };
  for (let index = 0; index < extensions.length - 1; index += 1) {
    const name = `choice-${index}`;
    const section = `section-${index}`;
    // Create the lower-priority candidate first; selection must not depend on readdir order.
    for (const extension of [extensions[index + 1], extensions[index]]) {
      files[`${name}${extension}`] = '';
      files[`(group)/${section}/_layout${extension}`] = '';
    }
    files[`(group)/${section}/index.tsx`] = '';
  }
  const appDir = await appFixture(t, files);
  const { routes } = await scanAppDir(appDir);
  const byName = Object.fromEntries(routes.map((route) => [route.name, route]));
  assert.equal(routes.length, (extensions.length - 1) * 2);
  for (let index = 0; index < extensions.length - 1; index += 1) {
    const name = `choice-${index}`;
    const section = `section-${index}`;
    assert.equal(byName[name].file, join(appDir, `${name}${extensions[index]}`));
    assert.deepEqual(byName[name].layouts, [join(appDir, '_layout.weapp.ts')]);
    const grouped = byName[`(group)/${section}/index`];
    assert.equal(grouped.pattern, `/${section}`);
    assert.deepEqual(grouped.layouts, [
      join(appDir, '_layout.weapp.ts'),
      join(appDir, '(group)', '_layout.weapp.js'),
      join(appDir, '(group)', section, `_layout${extensions[index]}`),
    ]);
  }
});

test('scanAppDir ignores unsupported platform variants and retains native fallback', async (t) => {
  const appDir = await appFixture(t, {
    'index.tsx': '',
    'index.weapp.js': '',
    'index.native.tsx': '',
    'index.web.weapp.tsx': '',
    'index.ios.weapp.tsx': '',
    'index.android.weapp.tsx': '',
    'index.weapp.web.tsx': '',
    'fallback.tsx': '',
    'fallback.native.js': '',
    'fallback.web.native.tsx': '',
    'only.web.tsx': '',
    'only.ios.ts': '',
    'only.android.jsx': '',
    'only.web.weapp.tsx': '',
    'only.ios.native.ts': '',
    'only.android.native.js': '',
    'webinar.tsx': '',
    'ignored.d.ts': '',
    'ignored.test.tsx': '',
    '_layout.tsx': '',
    '_layout.native.tsx': '',
    '_layout.weapp.js': '',
    '_layout.web.weapp.tsx': '',
    '_layout.ios.native.tsx': '',
    '_layout.android.tsx': '',
    '(group)/_layout.web.tsx': '',
    '(group)/_layout.ios.weapp.tsx': '',
    '(group)/_layout.android.native.tsx': '',
    '(group)/nested.tsx': '',
  });
  const { routes } = await scanAppDir(appDir);
  const byName = Object.fromEntries(routes.map((route) => [route.name, route]));
  assert.deepEqual(Object.keys(byName).sort(), ['(group)/nested', 'fallback', 'index', 'webinar']);
  assert.equal(byName.index.file, join(appDir, 'index.weapp.js'));
  assert.equal(byName.fallback.file, join(appDir, 'fallback.native.js'));
  assert.deepEqual(byName['(group)/nested'].layouts, [join(appDir, '_layout.weapp.js')]);
});

test('scanAppDir preserves explicit and fallback initial route selection', async (t) => {
  const appDir = await appFixture(t, {
    'static.tsx': '',
    'static.weapp.js': '',
    'docs/[id].tsx': '',
    'docs/[id].native.tsx': '',
    'docs/[id].weapp.js': '',
    'docs/[...rest].ts': '',
    'docs/[...rest].native.js': '',
    '+not-found.tsx': '',
    '+not-found.native.tsx': '',
    '+not-found.weapp.js': '',
  });
  const explicit = await scanAppDir(appDir, { initialRoute: '/docs/[id]' });
  assert.equal(explicit.initial.pattern, '/docs/[id]');
  assert.equal(explicit.initial.file, join(appDir, 'docs', '[id].weapp.js'));
  assert.equal(explicit.manifest.routes[0].pattern, '/docs/[id]');
  assert.equal(explicit.routes.find((route) => route.notFound).file, join(appDir, '+not-found.weapp.js'));
  assert.equal(explicit.routes.find((route) => route.name === 'docs/[...rest]').file, join(appDir, 'docs', '[...rest].native.js'));
  assert.equal(explicit.manifest.notFound, 'pages/_not-found/index');
  const fallback = await scanAppDir(appDir, { initialRoute: '/missing' });
  assert.equal(fallback.initial.pattern, '/static');
  assert.equal(fallback.initial.file, join(appDir, 'static.weapp.js'));
  assert.equal(fallback.manifest.routes[0].pattern, '/static');
});

test('scanAppDir reports page collisions', async (t) => {
  const appDir = await appFixture(t, {
    'pet create.tsx': 'export default function A(){}',
    'pet~create.tsx': 'export default function B(){}',
  });
  await assert.rejects(() => scanAppDir(appDir), /same WeChat page/);
});

test('scanAppDir still reports grouped page collisions using selected variants', async (t) => {
  const appDir = await appFixture(t, {
    '(left)/index.tsx': '',
    '(left)/index.weapp.js': '',
    '(right)/index.tsx': '',
    '(right)/index.native.js': '',
  });
  await assert.rejects(() => scanAppDir(appDir), (error) => {
    assert.match(error.message, /same WeChat page pages\/index\/index/);
    assert.ok(error.message.includes(join(appDir, '(left)', 'index.weapp.js')));
    assert.ok(error.message.includes(join(appDir, '(right)', 'index.native.js')));
    return true;
  });
});

const manifest = {
  routes: [
    { name: 'index', pattern: '/', segments: [], page: 'pages/index/index' },
    { name: 'pets', pattern: '/pets', segments: [{ type: 'static', value: 'pets' }], page: 'pages/pets/index' },
    { name: 'pet/create', pattern: '/pet/create', segments: [{ type: 'static', value: 'pet' }, { type: 'static', value: 'create' }], page: 'pages/pet/create' },
    { name: 'pet/[id]', pattern: '/pet/[id]', segments: [{ type: 'static', value: 'pet' }, { type: 'param', name: 'id' }], page: 'pages/pet/_id_' },
    { name: 'docs/[...rest]', pattern: '/docs/[...rest]', segments: [{ type: 'static', value: 'docs' }, { type: 'rest', name: 'rest' }], page: 'pages/docs/_rest_rest' },
  ],
  notFound: 'pages/_not-found/index',
  tabs: [],
};

test('resolveHref resolves strings objects relatives and edge cases', () => {
  assert.equal(resolveHref('/', '/', manifest).page, 'pages/index/index');
  assert.equal(resolveHref('/(tabs)', '/', manifest).pathname, '/');
  assert.equal(resolveHref('/(tabs)/pets', '/', manifest).page, 'pages/pets/index');
  assert.equal(resolveHref('/pets/', '/', manifest).page, 'pages/pets/index');
  const detail = resolveHref('/pet/abc', '/', manifest);
  assert.equal(detail.page, 'pages/pet/_id_');
  assert.equal(detail.params.id, 'abc');
  assert.equal(detail.pathname, '/pet/abc');
  const query = resolveHref('/pet/abc?x=1&y=2%20z', '/', manifest);
  assert.equal(query.params.x, '1');
  assert.equal(query.params.y, '2 z');
  const createWins = resolveHref('/pet/create?id=7', '/', manifest);
  assert.equal(createWins.page, 'pages/pet/create', 'static beats dynamic');
  assert.equal(createWins.params.id, '7');
  const objectPattern = resolveHref({ pathname: '/pet/[id]', params: { id: 'a b', ref: 'q' } }, '/', manifest);
  assert.equal(objectPattern.page, 'pages/pet/_id_');
  assert.equal(objectPattern.params.ref, 'q');
  assert.match(buildWeappUrl(objectPattern), /id=a%20b/);
  const objectConcrete = resolveHref({ pathname: '/pet/abc' }, '/', manifest);
  assert.equal(objectConcrete.page, 'pages/pet/_id_');
  assert.equal(resolveHref('./create', '/pet/abc', manifest).page, 'pages/pet/create');
  assert.equal(resolveHref('../pets', '/pet/abc', manifest).page, 'pages/pets/index');
  const rest = resolveHref('/docs/a/b/c', '/', manifest);
  assert.equal(rest.page, 'pages/docs/_rest_rest');
  assert.equal(rest.params.rest, 'a/b/c');
  assert.equal(resolveHref('/nope', '/', manifest).notFound, true);
});

test('normalizePath handles empty relative and grouped input', () => {
  assert.equal(normalizePath(''), '/');
  assert.equal(normalizePath('/(tabs)/pets'), '/pets');
  assert.equal(buildWeappUrl({ page: 'pages/pet/_id_', params: { id: 'a b', x: '1' } }), '/pages/pet/_id_?id=a%20b&x=1');
});
