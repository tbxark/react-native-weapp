import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';
import { createElement, createRef, Suspense, useState } from 'react';
import { Pressable, Switch, TextInput, View } from '../packages/components/src/components/primitives.js';
import DateTimePicker from '../packages/shims/src/shims/datetimepicker.js';
import { mountDom, renderToHTML } from '../packages/web/src/web/web.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const dashboard = fileURLToPath(new URL('./fixtures/dashboard.tsx', import.meta.url));
const components = fileURLToPath(new URL('../examples/Components.tsx', import.meta.url));
const run = promisify(execFile);

test('Web camera host displays an unavailable notice without native lifecycle events', (t) => {
  const dom = new JSDOM('<div id="root"></div>');
  t.after(() => dom.window.close());
  let events = 0;
  const host = createElement('camera', {
    testID: 'camera',
    attributes: { 'device-position': 'front', flash: 'torch' },
    events: { initdone: () => events++, error: () => events++, stop: () => events++ },
  });
  const root = mountDom(host, dom.window.document.querySelector('#root'), { document: dom.window.document });
  t.after(() => root.unmount());
  const element = dom.window.document.querySelector('[data-testid="camera"]');
  assert.equal(element.textContent, '微信相机在 Web 预览不可用');
  assert.equal(element.getAttribute('role'), 'note');
  assert.equal(element.hasAttribute('data-weapp-camera'), true);
  for (const type of ['initdone', 'error', 'stop'])
    element.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
  assert.equal(events, 0);
  assert.match(renderToHTML([{ type: 'camera', attributes: {}, children: [] }]), /微信相机在 Web 预览不可用/);
});

test('web preview receives the same Expo configuration as the WeChat build', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-expo-web-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'app.json'),
    JSON.stringify({ expo: { name: 'Expo example', version: '1.2.3', extra: { label: 'shared' } } }),
  );
  await writeFile(
    join(cwd, 'App.tsx'),
    `
    import { Text } from 'react-native';
    import Constants from 'expo-constants';
    export default function App() {
      return <Text testID="config">{Constants.expoConfig.name}:{Constants.nativeAppVersion}:{Constants.expoConfig.extra.label}</Text>;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    'export default { pages: { "pages/index/index": "./App.tsx" }, expoConfig: "app.json", web: true };',
  );
  await run(process.execPath, [cli, configFile]);
  const html = await readFile(join(cwd, 'dist-web/index.html'), 'utf8');
  const app = await readFile(join(cwd, 'dist-web/app.js'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  dom.window.eval(app);
  assert.equal(dom.window.document.querySelector('[data-testid="config"]').textContent, 'Expo example:1.2.3:shared');
});

test('compiled web window dimensions and safe-area frame follow resize events', { timeout: 15000 }, async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-web-resize-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'App.tsx'),
    `
    import { Dimensions, Text, useWindowDimensions } from 'react-native';
    import { SafeAreaProvider, useSafeAreaFrame } from 'react-native-safe-area-context';
    function Probe() {
      const { width, height, scale } = useWindowDimensions();
      const frame = useSafeAreaFrame();
      const screen = Dimensions.get('screen');
      return <Text testID="metrics">{[width, height, scale, frame.width, frame.height, screen.width].join(',')}</Text>;
    }
    export default function App() { return <SafeAreaProvider><Probe /></SafeAreaProvider>; }
  `,
  );
  const config = join(cwd, 'weapp.config.mjs');
  await writeFile(
    config,
    'export default { pages: { "pages/index/index": "./App.tsx", "pages/other/index": "./Other.tsx" }, web: true };',
  );
  await writeFile(join(cwd, 'Other.tsx'), 'export default function Other() { return null; }');
  await run(process.execPath, [cli, config]);

  const dom = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const resize = new Set<any>();
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  window.addEventListener = (type, listener, options) => {
    if (type === 'resize') resize.add(listener);
    add(type, listener, options);
  };
  window.removeEventListener = (type, listener, options) => {
    if (type === 'resize') resize.delete(listener);
    remove(type, listener, options);
  };
  Object.defineProperty(window.screen, 'width', { value: 1440 });
  Object.assign(window, { innerWidth: 390, innerHeight: 700, devicePixelRatio: 2 });
  window.eval(await readFile(join(cwd, 'dist-web/app.js'), 'utf8'));
  const metrics = window.document.querySelector('[data-testid="metrics"]');
  assert.equal(metrics.textContent, '390,700,2,390,700,1440');
  const updated = new Promise<void>((resolve) => {
    const observer = new window.MutationObserver(() => {
      if (metrics.textContent !== '800,400,3,800,400,1440') return;
      observer.disconnect();
      resolve();
    });
    observer.observe(metrics, { childList: true, characterData: true, subtree: true });
  });
  Object.assign(window, { innerWidth: 800, innerHeight: 400, devicePixelRatio: 3 });
  window.dispatchEvent(new window.Event('resize'));
  await updated;
  window.__RN_WEAPP__.navigate('pages/other/index');
  // Pushed previous page stays mounted in the Keep-Alive stack (3 listeners on index + 1 on other).
  assert.equal(resize.size, 4);
  window.__RN_WEAPP__.navigate('pages/index/index');
  // Navigating back pops and unmounts the top page, leaving only index's 3 listeners.
  assert.equal(resize.size, 3);
  window.__RN_WEAPP__.navigate('pages/other/index', { mode: 'replace' });
  // Replacing unmounts index; the other page owns only its renderer's layout resize listener.
  assert.equal(resize.size, 1);
});

test('renderToHTML maps host nodes and escapes output', () => {
  const text = (id, value) => ({ id, type: '#text', testID: '', text: value, style: '', hidden: false, children: [] });
  const html = renderToHTML(
    [
      {
        id: 1,
        type: 'view',
        testID: 'root',
        text: '',
        style: 'display:flex',
        hidden: false,
        children: [
          text(2, 'A<&"'),
          {
            id: 3,
            type: 'image',
            testID: 'img',
            text: '',
            style: 'width:10px',
            hidden: false,
            attributes: { src: '/assets/a.png', mode: 'aspectFit', 'lazy-load': true },
            children: [],
          },
          {
            id: 4,
            type: 'input',
            testID: 'in',
            text: '',
            style: '',
            hidden: false,
            attributes: { value: 'a"b', placeholder: 'x<', type: 'digit', maxlength: -1, 'confirm-type': 'search' },
            children: [],
          },
          {
            id: 5,
            type: 'textarea',
            testID: 'ta',
            text: '',
            style: '',
            hidden: false,
            attributes: { value: 'many < lines', placeholder: 'p' },
            children: [],
          },
          {
            id: 6,
            type: 'switch',
            testID: 'sw',
            text: '',
            style: '',
            hidden: false,
            attributes: { checked: true, color: 'red', disabled: true },
            children: [],
          },
          {
            id: 7,
            type: 'progress',
            testID: 'p',
            text: '',
            style: '',
            hidden: false,
            attributes: { percent: 65 },
            children: [],
          },
          {
            id: 8,
            type: 'scroll-view',
            testID: 'sc',
            text: '',
            style: 'height:10px',
            hidden: false,
            attributes: { 'scroll-y': true },
            children: [text(9, 'inside')],
          },
          { id: 10, type: 'view', testID: 'hidden', text: '', style: '', hidden: true, children: [] },
        ],
      },
    ],
    { assetBase: '/cdn' },
  );
  assert.equal(
    html,
    '<div style="display:flex" data-testid="root">A&lt;&amp;"' +
      '<img src="/cdn/assets/a.png" loading="lazy" style="width:10px;object-fit:contain" data-testid="img">' +
      '<input value="a&quot;b" placeholder="x&lt;" type="number" enterkeyhint="search" data-testid="in">' +
      '<textarea placeholder="p" data-testid="ta">many &lt; lines</textarea>' +
      '<input type="checkbox" role="switch" checked disabled style="accent-color:red" data-testid="sw">' +
      '<progress max="100" value="65" data-testid="p"></progress>' +
      '<div style="height:10px;overflow-x:hidden;overflow-y:auto" data-testid="sc">inside</div></div>',
  );
  const segmented = renderToHTML(
    [{ id: 20, type: 'view', testID: 'segmented', text: '', style: '', hidden: false, segment: true, children: [] }],
    {
      segments: new Map([[20, [text(21, 'segment child')]]]),
    },
  );
  assert.equal(segmented, '<div data-testid="segmented">segment child</div>');
  const pointer = renderToHTML([
    {
      id: 30,
      type: 'view',
      testID: 'overlay',
      text: '',
      style: 'pointer-events:none',
      cls: 'rnw-box-none',
      hidden: false,
      children: [],
    },
  ]);
  assert.equal(pointer, '<div style="pointer-events:none" class="rnw-box-none" data-testid="overlay"></div>');
});

test('web DateTimePicker uses bounded native inputs and restores controlled values', (t) => {
  const dom = new JSDOM('<main></main>');
  t.after(() => dom.window.close());
  const { document, Event } = dom.window;
  const selections: any[] = [];
  function Probe(): any {
    const [value, setValue] = useState(() => new Date(2025, 4, 10, 9, 8));
    return (createElement as any)(
      View,
      null,
      (createElement as any)(DateTimePicker, {
        value,
        minimumDate: new Date(2025, 0, 1),
        maximumDate: new Date(2025, 11, 31),
        onValueChange: (event, next) => {
          selections.push([event.nativeEvent.timestamp, next]);
          setValue(next);
        },
        onChange: () => assert.fail('onValueChange takes precedence over onChange'),
      }),
      (createElement as any)(DateTimePicker, { mode: 'time', value }),
      (createElement as any)(DateTimePicker, { value, disabled: true }),
    );
  }
  const screen = mountDom((createElement as any)(Probe), document.querySelector('main'), { document });
  t.after(() => screen.unmount());
  const [date, time, disabled] = document.querySelectorAll('input');
  assert.equal(date.type, 'date');
  assert.equal(date.value, '2025-05-10');
  assert.equal(date.min, '2025-01-01');
  assert.equal(date.max, '2025-12-31');
  assert.equal(time.type, 'time');
  assert.equal(time.value, '09:08');
  assert.equal(disabled.disabled, true);
  const choose = (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  choose(date, '2025-07-21');
  const next = new Date(2025, 6, 21, 9, 8);
  assert.deepEqual(selections, [[next.getTime(), next]]);
  assert.equal(date.value, '2025-07-21');
  choose(date, '2026-01-01');
  assert.equal(date.value, '2025-07-21');
  assert.equal(selections.length, 1);
  choose(time, '23:45');
  assert.equal(time.value, '09:08');
});

test('Web text inputs apply autofocus and imperative focus after the DOM commit', async (t) => {
  const dom = new JSDOM('<main></main>');
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const container = document.querySelector('main');
  for (const multiline of [false, true]) {
    const ref = createRef();
    const events: any[] = [];
    const screen = mountDom(
      (createElement as any)(
        View,
        null,
        (createElement as any)(TextInput, {
          ref,
          multiline,
          autoFocus: true,
          defaultValue: 'sample',
          onFocus: ({ nativeEvent }) => events.push(['focus', nativeEvent.text]),
          onBlur: ({ nativeEvent }) => events.push(['blur', nativeEvent.text]),
        }),
        (createElement as any)(Pressable, { testID: 'blur', onPress: () => (ref.current as any).blur() }),
        (createElement as any)(Pressable, { testID: 'focus', onPress: () => (ref.current as any).focus() }),
      ),
      container,
      { document },
    );

    const input = container.querySelector('input, textarea');
    await Promise.resolve();
    assert.equal(document.activeElement, input);
    container.querySelector('[data-testid="blur"]').click();
    await Promise.resolve();
    assert.equal(document.activeElement, document.body);
    container.querySelector('[data-testid="focus"]').click();
    await Promise.resolve();
    assert.equal(document.activeElement, input);
    assert.deepEqual(events, [
      ['focus', 'sample'],
      ['blur', 'sample'],
      ['focus', 'sample'],
    ]);
    screen.unmount();
  }
});

test('Web switches restore the controlled value unless the app updates it', (t) => {
  const dom = new JSDOM('<main></main>');
  const { document } = dom.window;
  const container = document.querySelector('main');
  const requests: any[] = [];
  function Probe(): any {
    const [accepted, setAccepted] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Switch, {
        testID: 'rejected',
        value: false,
        onValueChange: (value) => requests.push(value),
      }),
      (createElement as any)(Switch, { testID: 'accepted', value: accepted, onValueChange: setAccepted }),
    );
  }
  const screen = mountDom((createElement as any)(Probe), container, { document });
  t.after(() => {
    screen.unmount();
    dom.window.close();
  });
  const [rejected, accepted] = container.querySelectorAll('input');
  rejected.click();
  assert.deepEqual(requests, [true]);
  assert.equal(rejected.checked, false);
  accepted.click();
  assert.equal(accepted.checked, true);
  accepted.click();
  assert.equal(accepted.checked, false);
});

test('web build runs pages in jsdom with DOM reuse, events, and hash routes', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-web-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'Probe.tsx'),
    `
    import { useState } from 'react';
    import { View, Text, Pressable } from 'react-native';
    export default function Probe({ query }) {
      const [hits, setHits] = useState([]);
      const record = (id) => setHits((current) => [...current, id]);
      return <View>
        <Text testID="query">{query.name}</Text><Text testID="hits">{hits.join(',')}</Text><Text testID="stable">stable</Text>
        <Pressable testID="update" onPress={() => record('update')}><Text>update</Text></Pressable>
        <Pressable testID="outer" onPress={() => record('outer')} onPressIn={() => record('outer-start')}>
          <Pressable testID="inner" onPress={() => record('inner')} onPressIn={() => record('inner-start')}><Text>inner</Text></Pressable>
          <Text testID="plain">plain</Text>
        </Pressable>
      </View>;
    }
  `,
  );
  await writeFile(
    join(cwd, 'Deep.tsx'),
    `
    import { View, Text, Pressable } from 'react-native';
    import { useState } from 'react';
    export default function Deep() {
      const [count, setCount] = useState(0);
      let content = <View testID="deep-core">
        <Pressable testID="deep-press" onPress={() => setCount((value) => value + 1)}><Text>press</Text></Pressable>
        <Text testID="deep-counter">{count}</Text>
      </View>;
      for (let index = 0; index < 34; index++) content = <View>{content}</View>;
      return <><View testID="deep-stable"><Text>stable</Text></View>{content}</>;
    }
  `,
  );
  const config = {
    pages: {
      'pages/home/index': dashboard,
      'pages/components/index': components,
      'pages/probe/index': './Probe.tsx',
      'pages/deep/index': './Deep.tsx',
    },
    web: true,
  };
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default ${JSON.stringify(config)};`);
  await run(process.execPath, [cli, configFile]);
  const rebuilt = await run(process.execPath, [cli, configFile]);
  assert.match(rebuilt.stdout, /Web build at /);

  const output = join(cwd, 'dist-web');
  const html = await readFile(join(output, 'index.html'), 'utf8');
  const appJs = await readFile(join(output, 'app.js'), 'utf8');
  assert.match(html, /<title>react-native-weapp<\/title>/);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  dom.window.eval(appJs);
  const { document, MouseEvent, Event } = dom.window;
  const q = (testID) => {
    const found = document.querySelector(`[data-testid="${testID}"]`);
    assert.ok(found, `Missing ${testID}`);
    return found;
  };
  const click = (el) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 }));
  const spanWith = (value) => [...document.querySelectorAll('span')].find((el) => el.textContent === value);

  assert.match(document.body.textContent, /¥2,486/);
  const store = spanWith('北岛咖啡');
  assert.ok(store);
  click(q('period-本周'));
  assert.match(document.body.textContent, /¥16,842/);
  assert.equal(spanWith('北岛咖啡'), store);
  click(q('filter-orders'));
  assert.match(document.body.textContent, /2 笔订单/);
  assert.doesNotMatch(document.body.textContent, /冰美式/);

  dom.window.__RN_WEAPP__.navigate('pages/components/index');
  assert.match(q('local-image').getAttribute('src'), /^assets\/[\da-f]+-swatch\.png$/);
  const search = q('search-input');
  search.value = '手冲';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  assert.equal(search.value, '手冲');
  assert.match(q('products').textContent, /手冲/);
  assert.doesNotMatch(q('products').textContent, /燕麦/);
  q('availability').click();
  assert.equal(q('availability-label').textContent, '营业中');
  click(q('open-modal'));
  assert.match(document.body.textContent, /弹层内容/);
  click(q('close-modal'));
  assert.doesNotMatch(document.body.textContent, /弹层内容/);

  dom.window.__RN_WEAPP__.navigate('pages/probe/index?name=Alice?source=email&other=ignored');
  assert.equal(q('query').textContent, 'Alice?source=email');
  const innerText = q('inner').querySelector('span');
  click(innerText);
  assert.equal(q('hits').textContent, 'inner');
  await new Promise<void>((resolve) => setTimeout(resolve, 2));
  click(q('plain'));
  assert.equal(q('hits').textContent, 'inner,outer');
  const pointer = (type) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
  innerText.dispatchEvent(pointer('pointerdown'));
  innerText.dispatchEvent(pointer('pointerup'));
  assert.equal(q('hits').textContent, 'inner,outer,inner-start');
  await new Promise<void>((resolve) => setTimeout(resolve, 2));
  q('plain').dispatchEvent(pointer('pointerdown'));
  q('plain').dispatchEvent(pointer('pointerup'));
  assert.equal(q('hits').textContent, 'inner,outer,inner-start,outer-start');
  const stable = q('stable');
  click(q('update'));
  assert.equal(q('stable'), stable);
  assert.match(q('hits').textContent, /update$/);

  dom.window.__RN_WEAPP__.navigate('pages/deep/index');
  let hostDepth = 0;
  for (let el = q('deep-press'); el.parentElement; el = el.parentElement) {
    if (el.parentElement.dataset.nodeId) hostDepth++;
  }
  assert.ok(hostDepth >= 34);
  assert.equal(q('deep-counter').textContent, '0');
  const deepStable = q('deep-stable');
  click(q('deep-press'));
  assert.equal(q('deep-counter').textContent, '1');
  assert.equal(q('deep-stable'), deepStable);

  await rm(output, { recursive: true, force: true });
  await mkdir(output);
  await writeFile(join(output, 'keep.txt'), 'not generated');
  await assert.rejects(run(process.execPath, [cli, configFile]));
});

test('web mountDom reports onLayout with offset metrics ResizeObserver and resize', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' });
  t.after(() => dom.window.close());
  const sizes = { box: { left: 7, top: 9, width: 100, height: 50 } };
  for (const [property, key] of [
    ['offsetLeft', 'left'],
    ['offsetTop', 'top'],
    ['offsetWidth', 'width'],
    ['offsetHeight', 'height'],
  ]) {
    Object.defineProperty(dom.window.HTMLElement.prototype, property, {
      configurable: true,
      get() {
        return sizes[this.getAttribute('data-testid')]?.[key] ?? 0;
      },
    });
  }
  const calls: any[] = [];
  const observers: any[] = [];
  const previousObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    callback: any;
    elements: any;
    constructor(callback?: any) {
      this.callback = callback;
      this.elements = new Set<any>();
      observers.push(this);
    }
    observe(element) {
      this.elements.add(element);
    }
    unobserve(element) {
      this.elements.delete(element);
    }
    disconnect() {
      this.elements.clear();
    }
  };
  t.after(() => {
    globalThis.ResizeObserver = previousObserver;
  });

  const mounted = mountDom(
    (createElement as any)(View, { testID: 'box', onLayout: (event) => calls.push(event.nativeEvent.layout) }),
    dom.window.document.getElementById('root'),
    { document: dom.window.document },
  );
  await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
  assert.deepEqual(calls, [{ x: 7, y: 9, width: 100, height: 50 }]);
  observers[0].callback([{ target: dom.window.document.querySelector('[data-testid="box"]') }]);
  assert.equal(calls.length, 1);
  sizes.box.width = 120;
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.deepEqual(calls.at(-1), { x: 7, y: 9, width: 120, height: 50 });
  mounted.unmount();
  assert.equal(observers[0].elements.size, 0);
});

test('web remeasures a layout descendant after a Suspense ancestor is restored', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
  t.after(() => dom.window.close());
  const { document } = dom.window;
  let width = 10;
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return width;
    },
  });
  const observers: any[] = [];
  const previousObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    callback: any;
    elements: any;
    constructor(callback?: any) {
      this.callback = callback;
      this.elements = new Set<any>();
      observers.push(this);
    }
    observe(element) {
      this.elements.add(element);
    }
    unobserve(element) {
      this.elements.delete(element);
    }
    disconnect() {
      this.elements.clear();
    }
  };
  t.after(() => {
    globalThis.ResizeObserver = previousObserver;
  });
  const layouts: any[] = [];
  const pending = new Promise(() => {});
  function Content({ suspend }): any {
    if (suspend) throw pending;
    return (createElement as any)(
      View,
      null,
      (createElement as any)(View, {
        testID: 'child',
        onLayout: (event) => layouts.push(event.nativeEvent.layout.width),
      }),
    );
  }
  function App(): any {
    const [suspend, setSuspend] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'hide', onPress: () => setSuspend(true) }),
      (createElement as any)(Pressable, { testID: 'restore', onPress: () => setSuspend(false) }),
      (createElement as any)(
        Suspense,
        { fallback: (createElement as any)(View, null) },
        (createElement as any)(Content, { suspend }),
      ),
    );
  }
  const mounted = mountDom((createElement as any)(App), document.getElementById('root'), { document });
  t.after(() => mounted.unmount());
  await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
  const child = document.querySelector('[data-testid="child"]');
  assert.deepEqual(layouts, [10]);
  document.querySelector('[data-testid="hide"]').click();
  assert.equal(document.querySelector('[data-testid="child"]'), null);
  width = 20;
  observers[0].callback([{ target: child }]);
  assert.deepEqual(layouts, [10]);
  document.querySelector('[data-testid="restore"]').click();
  await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
  assert.ok(document.querySelector('[data-testid="child"]'));
  assert.deepEqual(layouts, [10, 20]);
});

test('web releases the original press on the document and tracks each pointer', (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div><div id="outside"></div></body></html>');
  t.after(() => dom.window.close());
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { document, MouseEvent } = dom.window;
  const hits: any[] = [];
  const mounted = mountDom(
    (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, {
        testID: 'a',
        onLongPress: () => hits.push('a long'),
        onPress: () => hits.push('a tap'),
        onPressOut: () => hits.push('a out'),
      }),
      (createElement as any)(Pressable, {
        testID: 'b',
        onLongPress: () => hits.push('b long'),
        onPressOut: () => hits.push('b out'),
      }),
    ),
    document.getElementById('root'),
    { document },
  );
  t.after(() => mounted.unmount());
  const a = document.querySelector('[data-testid="a"]');
  const b = document.querySelector('[data-testid="b"]');
  const outside = document.getElementById('outside');
  function pointer(target?, type?, id?): any {
    const event = new MouseEvent(type, { bubbles: true, clientX: 3, clientY: 4 });
    Object.defineProperty(event, 'pointerId', { value: id });
    target.dispatchEvent(event);
  }

  b.addEventListener('pointerup', (event) => event.stopPropagation());
  pointer(a, 'pointerdown', 1);
  pointer(b, 'pointerup', 1);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a out'], 'releasing on B ends A, not B');
  pointer(a, 'pointerdown', 2);
  pointer(outside, 'pointercancel', 2);
  pointer(a, 'pointerdown', 3);
  pointer(outside, 'lostpointercapture', 3);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a out', 'a out', 'a out']);

  pointer(a, 'pointerdown', 4);
  pointer(a, 'pointerdown', 5);
  pointer(outside, 'pointerup', 4);
  pointer(a, 'click', 4);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a out', 'a out', 'a out', 'a out', 'a tap', 'a long']);
  pointer(outside, 'pointerup', 5);
  pointer(a, 'click', 5);
  assert.deepEqual(hits, ['a out', 'a out', 'a out', 'a out', 'a tap', 'a long', 'a out']);
});

test('web releases pointers in a detached mount container', (t) => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  t.after(() => dom.window.close());
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { document, MouseEvent } = dom.window;
  const container = document.createElement('div');
  const hits: any[] = [];
  const mounted = mountDom(
    (createElement as any)(Pressable, {
      testID: 'a',
      onPressOut: () => hits.push('out'),
      onLongPress: () => hits.push('long'),
    }),
    container,
    { document },
  );
  t.after(() => mounted.unmount());
  const a = container.querySelector('[data-testid="a"]');
  for (const type of ['pointerdown', 'pointerup']) {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    a.dispatchEvent(event);
  }
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['out']);
});

test('web releases a press after pointerEvents changes and cleans up on unmount', (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div><div id="outside"></div></body></html>');
  t.after(() => dom.window.close());
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const clear = t.mock.method(globalThis, 'clearTimeout');
  const { document, MouseEvent } = dom.window;
  const add = t.mock.method(document, 'addEventListener');
  const remove = t.mock.method(document, 'removeEventListener');
  const hits: any[] = [];
  function App(): any {
    const [blocked, setBlocked] = useState(false);
    return (createElement as any)(Pressable, {
      testID: 'a',
      pointerEvents: blocked ? 'none' : 'auto',
      onPressIn: () => setBlocked(true),
      onPressOut: () => hits.push('out'),
      onLongPress: () => hits.push('long'),
    });
  }
  const mounted = mountDom((createElement as any)(App), document.getElementById('root'), { document });
  const a = document.querySelector('[data-testid="a"]');
  const outside = document.getElementById('outside');
  function pointer(target?, type?, id?): any {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: id });
    target.dispatchEvent(event);
  }
  pointer(a, 'pointerdown', 1);
  assert.ok(a.classList.contains('rnw-pe-none'));
  pointer(outside, 'pointerup', 1);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['out']);
  pointer(a, 'pointerdown', 2); // Synthetic events bypass CSS hit testing in jsdom.
  const beforeUnmount = clear.mock.callCount();
  mounted.unmount();
  assert.ok(clear.mock.callCount() > beforeUnmount, 'unmount cancels the active timer');
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    const registration = add.mock.calls.find(({ arguments: args }) => args[0] === type && args[2] === true);
    assert.ok(registration);
    assert.ok(
      remove.mock.calls.some(
        ({ arguments: args }) => args[0] === type && args[1] === registration.arguments[1] && args[2] === true,
      ),
    );
  }
  pointer(outside, 'pointerup', 2);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['out'], 'unmount removes document listeners and clears pending timers');
});

test('web releases the surviving ancestor when the original target is removed on pointerdown', (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div><div id="outside"></div></body></html>');
  t.after(() => dom.window.close());
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { document, MouseEvent } = dom.window;
  const hits: any[] = [];
  function App(): any {
    const [shown, setShown] = useState(true);
    return (createElement as any)(
      Pressable,
      { testID: 'outer', onLongPress: () => hits.push('long'), onPressOut: () => hits.push('out') },
      shown && (createElement as any)(Pressable, { testID: 'inner', onPressIn: () => setShown(false) }),
    );
  }
  const mounted = mountDom((createElement as any)(App), document.getElementById('root'), { document });
  t.after(() => mounted.unmount());
  function pointer(target?, type?): any {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    target.dispatchEvent(event);
  }
  pointer(document.querySelector('[data-testid="inner"]'), 'pointerdown');
  assert.equal(document.querySelector('[data-testid="inner"]'), null);
  pointer(document.getElementById('outside'), 'pointerup');
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['out']);
});

test('rpx unit applies only to the WeChat bundle', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-unit-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'Unit.tsx'),
    `
    import { View } from 'react-native';
    export default function Unit() {
      return <View testID="unit-box" style={{ width: 100, height: 20 }} />;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    'export default { pages: { "pages/unit/index": "./Unit.tsx" }, unit: "rpx", web: true };',
  );
  await run(process.execPath, [cli, configFile]);

  const modules = new Map<any, any>();
  let definition;
  const load = (path) => {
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
        Component: () => {},
        console,
        setTimeout,
        clearTimeout,
      },
      { filename: path },
    );
    return module.exports;
  };
  load(join(cwd, 'dist-weapp/pages/unit/index.js'));
  const page = {
    ...definition,
    data: { tree: [] },
    setData(change) {
      this.first = change;
    },
  };
  page.onLoad({});
  assert.match(page.first.tree[0].style, /width:200rpx/);
  assert.match(page.first.tree[0].style, /height:40rpx/);

  const html = await readFile(join(cwd, 'dist-web/index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  dom.window.eval(await readFile(join(cwd, 'dist-web/app.js'), 'utf8'));
  const box = dom.window.document.querySelector('[data-testid="unit-box"]');
  assert.equal(box.style.width, '100px');
  assert.equal(box.style.height, '20px');
});

test('web FlatList windows DOM cells and reuses nodes while scrolling', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-web-list-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'ListPage.tsx'),
    `
    import { FlatList, Text, View } from 'react-native';
    export default function ListPage() {
      const data = Array.from({ length: 500 }, (_, index) => index);
      return <FlatList
        testID="list"
        data={data}
        initialNumToRender={10}
        windowSize={5}
        getItemLayout={(_, index) => ({ length: 100, offset: index * 120, index })}
        renderItem={({ item }) => <View testID={'cell-' + item} style={{ height: 100 }}><Text>{item}</Text></View>}
      />;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, 'export default { pages: { "pages/list/index": "./ListPage.tsx" }, web: true };');
  await run(process.execPath, [cli, configFile]);

  const dom = new JSDOM(await readFile(join(cwd, 'dist-web/index.html'), 'utf8'), {
    runScripts: 'outside-only',
    url: 'http://localhost/',
  });
  t.after(() => dom.window.close());
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return this.getAttribute('data-testid') === 'list' ? 300 : 100;
    },
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return 300;
    },
  });
  dom.window.eval(await readFile(join(cwd, 'dist-web/app.js'), 'utf8'));
  await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
  const { document, Event } = dom.window;
  const cells = () => document.querySelectorAll('[data-testid^="cell-"]').length;
  const q = (testID) => document.querySelector(`[data-testid="${testID}"]`);
  assert.ok(cells() <= 12, `expected a small window, got ${cells()}`);
  assert.equal(q('cell-499'), null);

  const list = q('list');
  const reused = q('cell-5');
  assert.equal(reused.parentElement.style.height, '120px');
  list.scrollTop = 500;
  Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 59980 });
  Object.defineProperty(list, 'clientHeight', { configurable: true, value: 300 });
  list.dispatchEvent(new Event('scroll', { bubbles: true }));
  assert.equal(q('cell-5'), reused);

  list.scrollTop = 24000;
  list.dispatchEvent(new Event('scroll', { bubbles: true }));
  assert.equal(q('cell-0'), null);
  assert.ok(q('cell-200'));
  assert.ok(cells() < 100, `expected windowing after scroll, got ${cells()}`);
});

test('web keep-alive pushes fresh frames and reuses cached frames on hashchange back', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-web-stack-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'ScreenA.tsx'),
    `import { View, Text, Pressable } from 'react-native';
     import { useState } from 'react';
     export default function ScreenA() {
       const [n, setN] = useState(0);
       return <View><Pressable testID="inc-a" onPress={() => setN((v) => v + 1)}><Text>{n}</Text></Pressable></View>;
     }`,
  );
  await writeFile(
    join(cwd, 'ScreenB.tsx'),
    `import { View, Text } from 'react-native';
     export default function ScreenB() {
       return <View testID="screen-b"><Text>B</Text></View>;
     }`,
  );
  const cfg = join(cwd, 'weapp.config.mjs');
  await writeFile(
    cfg,
    `export default { pages: { 'pages/a/index': './ScreenA.tsx', 'pages/b/index': './ScreenB.tsx' }, web: true };`,
  );
  await run(process.execPath, [cli, cfg]);

  const dom = new JSDOM(await readFile(join(cwd, 'dist-web/index.html'), 'utf8'), {
    runScripts: 'outside-only',
    url: 'http://localhost/',
  });
  t.after(() => dom.window.close());
  dom.window.eval(await readFile(join(cwd, 'dist-web/app.js'), 'utf8'));
  const { document, MouseEvent, HashChangeEvent } = dom.window;
  const click = (id: string) =>
    document.querySelector(`[data-testid="${id}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  click('inc-a');
  assert.equal(document.querySelector('[data-testid="inc-a"] span')!.textContent, '1');

  dom.window.__RN_WEAPP__.navigate('pages/b/index');
  assert.ok(document.querySelector('[data-testid="screen-b"]'));

  // Explicit push of ScreenA pushes a fresh stack frame (starts at 0), matching wx.navigateTo.
  dom.window.__RN_WEAPP__.navigate('pages/a/index', { mode: 'push' });
  assert.equal(document.querySelector('[data-testid="inc-a"] span')!.textContent, '0');

  // Navigating back to pages/b/index via hashchange reuses the kept-alive ScreenB frame.
  dom.window.location.hash = '#/pages/b/index';
  dom.window.dispatchEvent(new HashChangeEvent('hashchange'));
  assert.ok(document.querySelector('[data-testid="screen-b"]'));

  // Going further back to original ScreenA restores state 1 from the cached DOM frame.
  dom.window.location.hash = '#/pages/a/index';
  dom.window.dispatchEvent(new HashChangeEvent('hashchange'));
  assert.equal(document.querySelector('[data-testid="inc-a"] span')!.textContent, '1');
});

test('renderToHTML aligns text, cursor-color, nickname input, and root-portal parity', () => {
  const html = renderToHTML([
    {
      id: 1,
      type: 'root-portal',
      attributes: { enable: true },
      children: [
        {
          id: 2,
          type: 'text',
          attributes: { 'user-select': true, 'max-lines': 2 },
          children: [{ id: 3, type: '#text', text: 'hello' }],
        },
        {
          id: 4,
          type: 'input',
          attributes: { type: 'nickname', 'cursor-color': '#123456' },
          children: [],
        },
      ],
    },
  ]);
  assert.match(html, /^<div[^>]*style="display:contents"/);
  assert.match(html, /user-select:text/);
  assert.match(html, /-webkit-line-clamp:2/);
  assert.match(html, /caret-color:#123456/);
  assert.match(html, /type="text"/);
});
