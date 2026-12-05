import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createElement, Suspense, useContext } from 'react';
import { mount } from '../packages/runtime/src/runtime/renderer.js';
import { scanAppDir } from '../packages/cli/src/router/scan.js';
import {
  matchRoute,
  resolveHref,
  buildWeappUrl,
  normalizePath,
  navigation,
  setManifest,
  getManifest,
} from '../packages/runtime/src/router/router.js';
import {
  createRouteScreen,
  currentRoute,
  pendingParamsStore,
  RouteContext,
} from '../packages/runtime/src/router/page.js';
import {
  createSharedContext,
  SubNavigator,
  useSubNavigation,
  useSubRoute,
} from '../packages/runtime/src/router/shared.js';

async function appFixture(t?, files?): Promise<any> {
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-scan-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries<any>(files)) {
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
  assert.deepEqual(
    byName['(tabs)/pets'].layouts.map((file) => file.split('/').slice(-2).join('/')),
    ['app/_layout.tsx', '(tabs)/_layout.tsx'],
  );
  assert.equal(byName['pet/[id]'].layouts.length, 1);
  assert.deepEqual(byName['pet/[id]'].segments, [
    { type: 'static', value: 'pet' },
    { type: 'param', name: 'id' },
  ]);
  assert.equal(manifest.notFound, 'pages/_not-found/index');
  assert.equal(manifest.routes[0].pattern, '/', 'initial route first');
  const staticBeforeDynamic =
    manifest.routes.findIndex((r) => r.pattern === '/pet/create') <
    manifest.routes.findIndex((r) => r.pattern === '/pet/[id]');
  assert.ok(staticBeforeDynamic, 'static sorts before dynamic');
});

test('scanAppDir selects route and layout extensions in build resolution order', async (t) => {
  const extensions = [
    '.weapp.tsx',
    '.weapp.ts',
    '.weapp.jsx',
    '.weapp.js',
    '.native.tsx',
    '.native.ts',
    '.native.jsx',
    '.native.js',
    '.tsx',
    '.ts',
    '.jsx',
    '.js',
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
    'ignored.test.weapp.tsx': '',
    'ignored.spec.native.js': '',
    '_layout.tsx': '',
    '_layout.native.tsx': '',
    '_layout.weapp.js': '',
    '_layout.web.weapp.tsx': '',
    '_layout.ios.native.tsx': '',
    '_layout.android.tsx': '',
    '(group)/_layout.web.tsx': '',
    '(group)/_layout.ios.weapp.tsx': '',
    '(group)/_layout.android.native.tsx': '',
    '(group)/_layout.helper.weapp.tsx': '',
    '(group)/nested.tsx': '',
  });
  const { routes } = await scanAppDir(appDir);
  const byName = Object.fromEntries(routes.map((route) => [route.name, route]));
  assert.deepEqual(Object.keys(byName).sort(), ['(group)/nested', 'fallback', 'index', 'webinar']);
  assert.equal(byName.index.file, join(appDir, 'index.weapp.js'));
  assert.equal(byName.fallback.file, join(appDir, 'fallback.native.js'));
  assert.deepEqual(byName['(group)/nested'].layouts, [join(appDir, '_layout.weapp.js')]);
});

test('scanAppDir treats index as a directory name within a route', async (t) => {
  const appDir = await appFixture(t, {
    'index.tsx': '',
    'index/_layout.tsx': '',
    'index/help.tsx': '',
    'docs/index/index.tsx': '',
  });
  const { routes } = await scanAppDir(appDir);
  const byName = Object.fromEntries(routes.map((route) => [route.name, route]));
  assert.equal(byName.index.pattern, '/');
  assert.equal(byName['index/help'].pattern, '/index/help');
  assert.equal(byName['docs/index/index'].pattern, '/docs/index');
  assert.deepEqual(byName['index/help'].layouts, [join(appDir, 'index', '_layout.tsx')]);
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
  assert.equal(
    explicit.routes.find((route) => route.name === 'docs/[...rest]').file,
    join(appDir, 'docs', '[...rest].native.js'),
  );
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
  await assert.rejects(
    () => scanAppDir(appDir),
    (error: any) => {
      assert.match(error.message, /same WeChat page pages\/index\/index/);
      assert.ok(error.message.includes(join(appDir, '(left)', 'index.weapp.js')));
      assert.ok(error.message.includes(join(appDir, '(right)', 'index.native.js')));
      return true;
    },
  );
});

const manifest = {
  routes: [
    { name: 'index', pattern: '/', segments: [], page: 'pages/index/index' },
    { name: 'pets', pattern: '/pets', segments: [{ type: 'static', value: 'pets' }], page: 'pages/pets/index' },
    {
      name: 'pet/create',
      pattern: '/pet/create',
      segments: [
        { type: 'static', value: 'pet' },
        { type: 'static', value: 'create' },
      ],
      page: 'pages/pet/create',
    },
    {
      name: 'pet/[id]',
      pattern: '/pet/[id]',
      segments: [
        { type: 'static', value: 'pet' },
        { type: 'param', name: 'id' },
      ],
      page: 'pages/pet/_id_',
    },
    {
      name: 'docs/[...rest]',
      pattern: '/docs/[...rest]',
      segments: [
        { type: 'static', value: 'docs' },
        { type: 'rest', name: 'rest' },
      ],
      page: 'pages/docs/_rest_rest',
    },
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

test('overlapping routes compare specificity from the first segment, independent of manifest order', async (t) => {
  const appDir = await appFixture(t, {
    '[id]/settings.tsx': '',
    'user/[id].tsx': '',
    '[...rest].tsx': '',
    '[id]/[...rest].tsx': '',
    'user/[...rest].tsx': '',
    'user/index.tsx': '',
  });
  const { manifest: scanned } = await scanAppDir(appDir);
  for (const routes of [scanned.routes, [...scanned.routes].reverse()]) {
    const options = { ...scanned, routes };
    assert.equal(resolveHref('/user/settings', '/', options).route.name, 'user/[id]');
    assert.equal(resolveHref('/other/settings', '/', options).route.name, '[id]/settings');
    assert.equal(resolveHref('/user/other/deep', '/', options).route.name, 'user/[...rest]');
    assert.equal(resolveHref('/other/other/deep', '/', options).route.name, '[id]/[...rest]');
    assert.equal(resolveHref('/user', '/', options).route.name, 'user/index');
    assert.equal(
      resolveHref({ pathname: '/[id]/settings', params: { id: 'user' } }, '/', options).route.name,
      '[id]/settings',
      'an explicit template still wins',
    );
  }
});

test('nonterminal catch-alls match the entire suffix and reject ambiguous multiple rests', async (t) => {
  const appDir = await appFixture(t, {
    'foo/[...rest]/edit.tsx': '',
    'foo/[...rest]/[leaf]/view.tsx': '',
    'foo/[...rest].tsx': '',
    'foo/[id]/other.tsx': '',
    'foo/[id]/edit.tsx': '',
    'foo/fixed/edit.tsx': '',
    'foo/[...left]/mid/[...right].tsx': '',
  });
  const { manifest: scanned } = await scanAppDir(appDir);
  const edit = scanned.routes.find((route) => route.name === 'foo/[...rest]/edit');
  const ambiguous = scanned.routes.find((route) => route.name === 'foo/[...left]/mid/[...right]');
  assert.equal(matchRoute([edit], '/foo/a/other'), null);
  assert.equal(matchRoute([edit], '/foo/a/edit/extra'), null);
  assert.equal(matchRoute([ambiguous], '/foo/a/mid/b'), null);
  assert.equal(matchRoute([ambiguous], '/foo/mid'), null);

  for (const routes of [scanned.routes, [...scanned.routes].reverse()]) {
    const options = { ...scanned, routes };
    assert.equal(resolveHref('/foo/a/other', '/', options).route.name, 'foo/[id]/other');
    assert.equal(resolveHref('/foo/fixed/edit', '/', options).route.name, 'foo/fixed/edit');
    assert.equal(resolveHref('/foo/a/edit', '/', options).route.name, 'foo/[id]/edit');
    assert.equal(resolveHref('/foo/a/b/edit', '/', options).route.name, 'foo/[...rest]/edit');
    assert.equal(resolveHref('/foo/a/b/other', '/', options).route.name, 'foo/[...rest]');
    assert.equal(resolveHref('/foo/edit', '/', options).route.name, 'foo/[...rest]/edit');
    const empty = resolveHref('/foo/edit', '/', options);
    assert.deepEqual(empty.restParams.rest, []);
    assert.equal(empty.pathname, '/foo/edit');
    const withParam = resolveHref('/foo/a/b/leaf/view', '/', options);
    assert.equal(withParam.route.name, 'foo/[...rest]/[leaf]/view');
    assert.deepEqual(withParam.restParams.rest, ['a', 'b']);
    assert.equal(withParam.params.leaf, 'leaf');
    assert.deepEqual(
      resolveHref('/foo', '/', options).restParams.rest,
      [],
      'a trailing rest still accepts zero segments',
    );
    assert.deepEqual(resolveHref('/foo/a/b', '/', options).restParams.rest, ['a', 'b']);
  }

  const encoded = resolveHref(
    {
      pathname: '/foo/[...rest]/[leaf]/view',
      params: {
        rest: ['a/b', '%2F', '中文'],
        leaf: 'x/y',
        source: 'q&v',
      },
    },
    '/',
    scanned,
  );
  assert.deepEqual(encoded.restParams.rest, ['a/b', '%2F', '中文']);
  assert.equal(encoded.params.leaf, 'x/y');
  assert.equal(encoded.pathname, '/foo/a%2Fb/%252F/%E4%B8%AD%E6%96%87/x%2Fy/view');
  assert.equal(
    buildWeappUrl(encoded),
    '/pages/foo/_rest_/_leaf_/view?rest=a%2Fb/%252F/%E4%B8%AD%E6%96%87&leaf=x%2Fy&source=q%26v',
  );
  assert.deepEqual(resolveHref(encoded.pathname, '/', scanned).restParams.rest, encoded.restParams.rest);

  const previousEntry = currentRoute.entry;
  let screenInfo;
  const Root = createRouteScreen({
    route: edit,
    Screen() {
      screenInfo = useContext(RouteContext);
      return null;
    },
  });
  const root = mount((createElement as any)(Root, { query: { rest: '' } }), () => {});
  assert.equal(screenInfo.pathname, '/foo/edit', 'an empty interior catch-all has no extra slash on screen');
  root.unmount();
  currentRoute.entry = previousEntry;
});

test('object dynamic values remain one segment and are decoded exactly once', () => {
  const id = 'a/b?role=admin#fragment %2F 中文';
  const href = { pathname: '/pet/[id]?from=url#ignored', params: { id, ref: 'a&b=c' } };
  const resolved = resolveHref(href, '/', manifest);
  assert.equal(resolved.page, 'pages/pet/_id_');
  assert.equal(resolved.pathname, `/pet/${encodeURIComponent(id)}`);
  assert.deepEqual(resolved.params, { id, ref: 'a&b=c', from: 'url' });
  assert.equal(buildWeappUrl(resolved), `/pages/pet/_id_?id=${encodeURIComponent(id)}&ref=a%26b%3Dc&from=url`);
  assert.equal(href.params.id, id, 'resolution does not mutate the href');
  assert.deepEqual(resolveHref(resolved.pathname, '/', manifest).params, { id });

  for (const [value, encoded] of [
    ['(tabs)', '%28tabs%29'],
    ['.', '%2E'],
    ['..', '%2E%2E'],
    ['%2F', '%252F'],
  ]) {
    const result = resolveHref({ pathname: '[id]', params: { id: value } }, '/pet/old', manifest);
    assert.equal(result.page, 'pages/pet/_id_');
    assert.equal(result.pathname, `/pet/${encoded}`);
    assert.equal(result.params.id, value);
    assert.equal(resolveHref(result.pathname, '/', manifest).params.id, value);
  }
  const array = resolveHref({ pathname: '/pet/[id]', params: { id: ['a/b', 'c?#%'] } }, '/', manifest);
  assert.equal(array.params.id, 'a/b/c?#%');
  assert.equal(array.pathname, '/pet/a%2Fb%2Fc%3F%23%25');
  const queryArray = resolveHref({ pathname: '/pet/[id]', params: { id: 'abc', ref: ['a&b', '中%'] } }, '/', manifest);
  assert.deepEqual(queryArray.params.ref, ['a&b', '中%']);
  assert.equal(buildWeappUrl(queryArray), '/pages/pet/_id_?id=abc&ref=a%26b%2F%E4%B8%AD%25');
  assert.equal(resolveHref('/pet/a/b', '/', manifest).notFound, true, 'string slashes remain structural');
  assert.equal(resolveHref('/pet/create', '/', manifest).page, 'pages/pet/create', 'string static routes still win');
  assert.equal(resolveHref({ pathname: '/pet/[id]', params: { id: 'create' } }, '/', manifest).page, 'pages/pet/_id_');
});

test('catch-all values preserve segment boundaries through query serialization', () => {
  const parts = ['a/b', '问?#', '%2F', '(group)', '..'];
  const result = resolveHref({ pathname: '/docs/[...rest]', params: { rest: parts, ref: 'x/y' } }, '/', manifest);
  assert.equal(result.page, 'pages/docs/_rest_rest');
  assert.equal(result.pathname, '/docs/a%2Fb/%E9%97%AE%3F%23/%252F/%28group%29/%2E%2E');
  assert.equal(result.params.rest, parts.join('/'), 'the public catch-all value remains a slash-joined string');
  assert.deepEqual(result.restParams.rest, parts);
  assert.equal(buildWeappUrl(result), '/pages/docs/_rest_rest?rest=a%2Fb/%E9%97%AE%3F%23/%252F/(group)/..&ref=x%2Fy');
  const roundTrip = resolveHref(result.pathname, '/', manifest);
  assert.deepEqual(roundTrip.restParams.rest, parts);
  assert.equal(roundTrip.params.rest, parts.join('/'));

  const scalar = resolveHref({ pathname: '/docs/[...rest]', params: { rest: 'a/b' } }, '/', manifest);
  assert.deepEqual(scalar.restParams.rest, ['a', 'b'], 'catch-all strings still contain path separators');
  assert.equal(buildWeappUrl(scalar), '/pages/docs/_rest_rest?rest=a/b');
  assert.equal(resolveHref('/docs/a/b/c', '/', manifest).params.rest, 'a/b/c');
  assert.equal(resolveHref('/pet/%252F', '/', manifest).params.id, '%2F');
  assert.equal(resolveHref('/pet/%ZZ', '/', manifest).params.id, '%ZZ', 'malformed escapes remain literal');
});

test('a suspended or abandoned route render does not publish context or consume pending params', async (t) => {
  const route = manifest.routes[1];
  const previousEntry = currentRoute.entry;
  const previousPending = pendingParamsStore[route.page];
  const prior = { pathname: '/previous' };
  const page = { weappVisible: true };
  const request = { from: 'tab' };
  let resolveSuspended;
  const suspended = new Promise<void>((resolve) => {
    resolveSuspended = resolve;
  });
  let ready = false;
  let seen;
  t.after(() => {
    currentRoute.entry = previousEntry;
    currentRoute.pages.delete(page);
    if (previousPending === undefined) delete pendingParamsStore[route.page];
    else pendingParamsStore[route.page] = previousPending;
  });
  currentRoute.entry = prior;
  pendingParamsStore[route.page] = request;
  function Screen(): any {
    const context = useContext(RouteContext);
    if (!ready) throw suspended;
    seen = context;
    return null;
  }
  const Root = createRouteScreen({ route, Screen });
  const element = (createElement as any)(
    Suspense,
    { fallback: null },
    (createElement as any)(Root, { routePage: page, query: {} }),
  );
  const abandoned = mount(element, () => {});
  assert.equal(currentRoute.entry, prior);
  assert.equal(currentRoute.pages.has(page), false);
  assert.equal(pendingParamsStore[route.page], request);
  abandoned.unmount();
  assert.equal(currentRoute.entry, prior);
  assert.equal(pendingParamsStore[route.page], request);

  const committed = mount(element, () => {});
  const newer = { from: 'newer' };
  pendingParamsStore[route.page] = newer;
  ready = true;
  resolveSuspended();
  const deadline = Date.now() + 2000;
  while (!currentRoute.pages.has(page) && Date.now() < deadline)
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  assert.deepEqual(seen?.params, { from: 'newer' }, 'a retried render reads the latest request');
  assert.equal(currentRoute.pages.get(page)?.pathname, '/pets');
  assert.equal(pendingParamsStore[route.page], undefined);
  committed.unmount();
  assert.equal(currentRoute.pages.has(page), false);
  assert.equal(currentRoute.entry, null);
});

test('an explicit page query does not consume a pending switchTab request', (t) => {
  const route = manifest.routes[1];
  const previousEntry = currentRoute.entry;
  const previousPending = pendingParamsStore[route.page];
  const request = { from: 'pending' };
  let seen;
  t.after(() => {
    currentRoute.entry = previousEntry;
    if (previousPending === undefined) delete pendingParamsStore[route.page];
    else pendingParamsStore[route.page] = previousPending;
  });
  pendingParamsStore[route.page] = request;
  function Screen(): any {
    seen = useContext(RouteContext);
    return null;
  }
  const Root = createRouteScreen({ route, Screen });
  const root = mount((createElement as any)(Root, { query: { source: 'a%2Fb' } }), () => {});
  assert.deepEqual(seen.params, { source: 'a/b' });
  assert.equal(pendingParamsStore[route.page], request);
  root.unmount();
});

test('synchronous tab errors discard their own request without deleting a reentrant newer one', (t) => {
  const previousManifest = getManifest();
  const previousWx = globalThis.wx;
  const page = 'pages/pets/index';
  const previousPending = pendingParamsStore[page];
  t.after(() => {
    setManifest(previousManifest);
    if (previousWx === undefined) delete globalThis.wx;
    else globalThis.wx = previousWx;
    if (previousPending === undefined) delete pendingParamsStore[page];
    else pendingParamsStore[page] = previousPending;
  });
  setManifest({ ...manifest, tabs: [page] });
  globalThis.wx = {
    switchTab() {
      throw new Error('switch failed');
    },
  };
  assert.throws(() => navigation.push('/pets?from=failed'), /switch failed/);
  assert.equal(pendingParamsStore[page], undefined);

  let calls = 0;
  globalThis.wx.switchTab = () => {
    if (++calls === 1) {
      navigation.push('/pets?from=new');
      throw new Error('old switch failed');
    }
  };
  assert.throws(() => navigation.replace('/pets?from=old'), /old switch failed/);
  assert.deepEqual(pendingParamsStore[page], { from: 'new' });
});

test('navigate uses registered instances and compares complete parameter values', (t) => {
  const previousManifest = getManifest();
  const previousWx = globalThis.wx;
  const previousPages = globalThis.getCurrentPages;
  const previousEntry = currentRoute.entry;
  const previousEntries = new Map(currentRoute.pages);
  t.after(() => {
    setManifest(previousManifest);
    if (previousWx === undefined) delete globalThis.wx;
    else globalThis.wx = previousWx;
    if (previousPages === undefined) delete globalThis.getCurrentPages;
    else globalThis.getCurrentPages = previousPages;
    currentRoute.entry = previousEntry;
    currentRoute.pages.clear();
    for (const [page, entry] of previousEntries) currentRoute.pages.set(page, entry);
  });
  setManifest(manifest);
  currentRoute.pages.clear();
  const route: any = manifest.routes.find((item) => item.name === 'pet/[id]');
  const old = { route: route.page, options: { id: 'stale' } };
  const newer = { __route__: `/${route.page}`, options: {} };
  const top = { route: 'pages/pets/index', options: {} };
  const stack = [old, newer, top];
  const calls: any[] = [];
  globalThis.getCurrentPages = () => stack;
  globalThis.wx = {
    navigateBack: ({ delta }) => calls.push(['back', delta]),
    navigateTo: ({ url }) => calls.push(['push', url]),
    redirectTo: ({ url }) => calls.push(['replace', url]),
  };
  const oldEntry = { route, params: { id: 'old', a: 'b&c=d' }, pathname: '/pet/old' };
  const newerEntry = { route, params: { id: 'new' }, pathname: '/pet/new' };
  currentRoute.pages.set(old, oldEntry);
  currentRoute.pages.set(newer, newerEntry);
  currentRoute.entry = { route: manifest.routes[1], params: {}, pathname: '/pets' };

  navigation.navigate('/pet/new');
  assert.deepEqual(calls.pop(), ['back', 1]);
  navigation.navigate('/pet/old?a=b%26c%3Dd');
  assert.deepEqual(calls.pop(), ['back', 2]);
  navigation.navigate('/pet/old?a=b&c=d');
  assert.deepEqual(calls.pop(), ['push', '/pages/pet/_id_?id=old&a=b&c=d'], 'parameter delimiters cannot collide');
  currentRoute.pages.delete(newer);
  navigation.navigate('/pet/new');
  assert.deepEqual(calls.pop(), ['push', '/pages/pet/_id_?id=new'], 'unregistered options are not proof of a target');
  stack.pop();
  currentRoute.pages.set(newer, newerEntry);
  currentRoute.entry = newerEntry;
  navigation.navigate('/pet/new');
  assert.equal(calls.length, 0, 'the exact current target is a no-op');
  navigation.navigate('/pet/other');
  assert.deepEqual(calls.pop(), ['replace', '/pages/pet/_id_?id=other']);

  const restRoute: any = manifest.routes.find((item) => item.name === 'docs/[...rest]');
  const firstRest: any = { route: restRoute.page };
  const secondRest: any = { route: restRoute.page };
  stack.splice(0, stack.length, firstRest, secondRest, top);
  currentRoute.pages.set(firstRest, { route: restRoute, params: { rest: ['a/b', 'c'] } } as any);
  currentRoute.pages.set(secondRest, { route: restRoute, params: { rest: ['a', 'b/c'] } } as any);
  currentRoute.entry = { route: manifest.routes[1], params: {}, pathname: '/pets' };
  navigation.navigate({ pathname: '/docs/[...rest]', params: { rest: ['a/b', 'c'] } });
  assert.deepEqual(calls.pop(), ['back', 2]);
  navigation.navigate({ pathname: '/docs/[...rest]', params: { rest: ['a', 'b/c'] } });
  assert.deepEqual(calls.pop(), ['back', 1]);
  navigation.navigate('/docs/a/b/c');
  assert.deepEqual(
    calls.pop(),
    ['push', '/pages/docs/_rest_rest?rest=a/b/c'],
    'different catch-all boundaries are different targets',
  );
  stack.length = 0;
  navigation.navigate('/pet/new');
  assert.deepEqual(calls.pop(), ['push', '/pages/pet/_id_?id=new'], 'an empty stack is not the current page');
});

test('normalizePath handles empty relative and grouped input', () => {
  assert.equal(normalizePath(''), '/');
  assert.equal(normalizePath('/(tabs)/pets'), '/pets');
  assert.equal(
    buildWeappUrl({ page: 'pages/pet/_id_', params: { id: 'a b', x: '1' } }),
    '/pages/pet/_id_?id=a%20b&x=1',
  );
});

test('createSharedContext synchronizes state reactively across independent mounted page roots', async () => {
  const CounterContext = createSharedContext({ count: 0 });
  const snapshotsA: number[] = [];
  const snapshotsB: number[] = [];
  let updateFromB: (next: { count: number } | ((prev: { count: number }) => { count: number })) => void;

  function PageA() {
    const value = CounterContext.useValue();
    snapshotsA.push(value.count);
    return (createElement as any)('view', { testID: 'a' }, String(value.count));
  }
  function PageB() {
    const [value, setValue] = CounterContext.useSharedState();
    updateFromB = setValue;
    snapshotsB.push(value.count);
    return (createElement as any)('view', { testID: 'b' }, String(value.count));
  }

  const rootA = mount(createElement(PageA), () => {});
  const rootB = mount(createElement(PageB), () => {});
  assert.deepEqual(snapshotsA, [0]);
  assert.deepEqual(snapshotsB, [0]);

  updateFromB!((prev) => ({ count: prev.count + 1 }));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(snapshotsA, [0, 1]);
  assert.deepEqual(snapshotsB, [0, 1]);

  CounterContext.reset();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(CounterContext.get().count, 0);
  assert.equal(snapshotsA.at(-1), 0);

  rootA.unmount();
  rootB.unmount();
});

test('SubNavigator maintains in-page push, replace, back, and popToTop stack transitions', async () => {
  let nav!: ReturnType<typeof useSubNavigation>;
  const rendered: Array<[string, Record<string, any>]> = [];

  function Step({ name }: { name: string }) {
    nav = useSubNavigation();
    const route = useSubRoute();
    rendered.push([name, route.params]);
    return (createElement as any)('view', { testID: name }, route.name);
  }

  const root = mount(
    createElement(SubNavigator, {
      initialRoute: 'step1',
      initialParams: { step: 1 },
      screens: {
        step1: () => createElement(Step, { name: 'step1' }),
        step2: () => createElement(Step, { name: 'step2' }),
        step3: () => createElement(Step, { name: 'step3' }),
      },
    }),
    () => {},
  );

  assert.equal(nav.canGoBack(), false);
  assert.equal(nav.back(), false);

  nav.push('step2', { id: 42 });
  await new Promise((r) => setImmediate(r));
  assert.equal(nav.canGoBack(), true);
  assert.deepEqual(rendered.at(-1), ['step2', { id: 42 }]);

  nav.replace('step3', { final: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(nav.stack.length, 2);
  assert.deepEqual(rendered.at(-1), ['step3', { final: true }]);

  assert.equal(nav.back(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(nav.current.name, 'step1');
  assert.equal(nav.canGoBack(), false);

  nav.push('step2');
  nav.push('step3');
  await new Promise((r) => setImmediate(r));
  assert.equal(nav.stack.length, 3);
  nav.popToTop();
  await new Promise((r) => setImmediate(r));
  assert.equal(nav.stack.length, 1);
  assert.equal(nav.current.name, 'step1');

  root.unmount();
});

test('createSharedContext Provider initializes unmutated stores without clobbering updates on remount', async () => {
  const Shared = createSharedContext({ count: 1 });
  const seen: number[] = [];
  function PageA() {
    const val = Shared.useValue();
    seen.push(val.count);
    return createElement(
      Shared.Provider,
      { value: { count: 10 } },
      (createElement as any)('view', null, String(val.count)),
    );
  }
  const firstMount = mount(createElement(PageA), () => {});
  await new Promise((r) => setImmediate(r));
  assert.equal(Shared.get().count, 10);

  // Another page updates the store.
  Shared.set({ count: 99 });
  firstMount.unmount();

  // Remounting PageA with its initial value={...} object literal must not overwrite 99 with 10.
  const secondMount = mount(createElement(PageA), () => {});
  await new Promise((r) => setImmediate(r));
  assert.equal(Shared.get().count, 99);
  assert.equal(seen.at(-1), 99);
  secondMount.unmount();
});
