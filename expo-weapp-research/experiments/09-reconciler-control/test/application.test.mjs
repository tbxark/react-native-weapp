import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

function loadApp(experiment, api = {}) {
  const base = new URL(`../dist-${experiment}/`, import.meta.url);
  const app = JSON.parse(readFileSync(new URL('app.json', base), 'utf8'));
  const definitions = new Map();
  const modules = new Map();
  const stack = [];
  const navigation = [];
  let onUpdate;
  const wx = {
    ...api,
    navigateTo({ url }) {
      navigation.push(url);
      const [path, query] = url.slice(1).split('?');
      mountPage(path, Object.fromEntries(new URLSearchParams(query)));
    },
    navigateBack() {
      navigation.push('back');
      stack.pop().onUnload();
    },
  };

  function requireFile(file, registerPage) {
    if (modules.has(file.href)) return modules.get(file.href).exports;
    const module = { exports: {} };
    modules.set(file.href, module);
    runInNewContext(readFileSync(file, 'utf8'), {
      Page: registerPage,
      wx, console, setTimeout, clearTimeout,
      module,
      exports: module.exports,
      require: (path) => requireFile(new URL(path, file)),
    }, { filename: file.pathname });
    return module.exports;
  }

  for (const path of app.pages) {
    requireFile(new URL(`${path}.js`, base), (definition) => definitions.set(path, definition));
  }

  function mountPage(path, params) {
    const definition = definitions.get(path);
    assert.ok(definition, `unregistered page ${path}`);
    const page = {
      ...definition,
      data: structuredClone(definition.data),
      setData(data) {
        Object.assign(this.data, data);
        onUpdate?.();
        onUpdate = undefined;
      },
    };
    stack.push(page);
    page.onLoad(params);
  }

  const active = () => stack.at(-1);
  const content = (node) => node.text ?? node.children.map(content).join('');
  function find(nodes, predicate) {
    for (const node of nodes) {
      const child = find(node.children, predicate);
      if (child) return child;
      if (predicate(node)) return node;
    }
  }
  mountPage(app.pages[0], {});
  return {
    pages: app.pages,
    requiredPrivateInfos: app.requiredPrivateInfos,
    navigation,
    depth: () => stack.length,
    text: () => active().data.tree.map(content).join(''),
    find: (predicate) => find(active().data.tree, predicate),
    nextUpdate: () => new Promise((resolve) => { onUpdate = resolve; }),
    tap(label) {
      const page = active();
      const button = find(page.data.tree, (node) => node.type === 'view' && content(node) === label);
      assert.ok(button, `missing button ${label}`);
      page.onTap({ currentTarget: { dataset: { id: button.id } } });
    },
  };
}

test('native navigation opens a second Page with its own layout and returns to retained state', () => {
  const app = loadApp('router-native');
  assert.deepEqual(app.pages, ['pages/index/index', 'pages/detail/index']);
  app.tap('Increment layout count');
  app.tap('Open product');
  assert.equal(app.depth(), 2);
  assert.match(app.text(), /Product sku \/ 42 · Layout count 0/);
  app.tap('Back');
  assert.equal(app.depth(), 1);
  assert.match(app.text(), /Home · Layout count 1/);
  assert.deepEqual(app.navigation, ['/pages/detail/index?id=sku%20%2F%2042', 'back']);
});

test('single-page navigation retains the same layout without pushing a native page', () => {
  const app = loadApp('router-single');
  assert.deepEqual(app.pages, ['pages/index/index']);
  app.tap('Increment layout count');
  app.tap('Open product');
  assert.equal(app.depth(), 1);
  assert.match(app.text(), /Product sku \/ 42 · Layout count 1/);
  app.tap('Back');
  assert.match(app.text(), /Home · Layout count 1/);
  assert.deepEqual(app.navigation, []);
});

test('compiled Expo module imports dispatch to native clipboard and location callbacks', { timeout: 500 }, async () => {
  const calls = [];
  let allowLocation = true;
  const app = loadApp('expo-module', {
    setClipboardData({ data, success }) {
      calls.push(['clipboard', data]);
      success();
    },
    getLocation({ type, success, fail }) {
      calls.push(['location', type]);
      if (allowLocation) success({ latitude: 1, longitude: 2, altitude: 3, accuracy: 4 });
      else fail({ errMsg: 'denied' });
    },
  });
  assert.deepEqual(app.requiredPrivateInfos, ['getLocation']);
  for (const [label, status] of [
    ['Copy sample text', 'Copied to clipboard'],
    ['Request foreground location', 'Location received'],
    ['Request foreground location', 'Location unavailable or permission denied'],
  ]) {
    allowLocation = status === 'Location received';
    const updated = app.nextUpdate();
    app.tap(label);
    await updated;
    assert.ok(app.text().endsWith(status));
  }
  assert.deepEqual(calls, [['clipboard', 'Expo WeApp PoC'], ['location', 'wgs84'], ['location', 'wgs84']]);
});

test('the layout bundle uses native scrolling and supports both filters', () => {
  const app = loadApp('layout');
  const layout = readFileSync(new URL('../dist-layout/pages/index/index.wxml', import.meta.url), 'utf8');
  assert.match(layout, /<scroll-view [^>]+scroll-y="{{node.scrollY}}"/);
  assert.equal(app.find((node) => node.type === 'scroll-view')?.scrollY, true);
  assert.match(app.text(), /¥2,486.*6 笔订单/);
  app.tap('本周');
  assert.match(app.text(), /¥16,842/);
  app.tap('仅看备餐中');
  assert.match(app.text(), /2 笔订单/);
  assert.match(app.text(), /手冲埃塞俄比亚日晒咖啡/);
  assert.doesNotMatch(app.text(), /冰美式/);
});
