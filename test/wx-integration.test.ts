import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import {
  WeappButton,
  login,
  checkSession,
  useShareMessage,
  useShareTimeline,
  requestSubscribeMessage,
  requestPayment,
  getLaunchOptionsSync,
  getUpdateManager,
  LaunchScene,
} from 'react-native-weapp/wx';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = promisify(execFile);
const nativeCallbacks = {
  getphonenumber: 'onGetPhoneNumber',
  getrealtimephonenumber: 'onGetRealtimePhoneNumber',
  getuserinfo: 'onGetUserInfo',
  chooseavatar: 'onChooseAvatar',
  agreeprivacyauthorization: 'onAgreePrivacyAuthorization',
  contact: 'onContact',
  launchapp: 'onLaunchApp',
  opensetting: 'onOpenSetting',
  error: 'onError',
};
const buttonAttributes = {
  disabled: false,
  'hover-class': 'custom-hover',
  'open-type': 'getPhoneNumber|agreePrivacyAuthorization',
  lang: 'zh_CN',
  'session-from': 'private-session-sentinel',
  'send-message-title': 'Message title',
  'send-message-path': '/pages/index/index',
  'send-message-img': '/assets/message.png',
  'show-message-card': true,
  'app-parameter': 'private-app-parameter-sentinel',
  'phone-number-no-quota-toast': false,
};

const appSource = `
  import { useState } from 'react';
  import { View, Text, Pressable } from 'react-native';
  import { WeappButton, login, checkSession } from 'react-native-weapp/wx';
  import { marker } from './marker';
  const probe = globalThis.__WX_INTEGRATION__;
  Object.assign(probe, { login, checkSession });
  export default function App() {
    const [presses, setPresses] = useState(0);
    const [nativeCount, setNativeCount] = useState(0);
    const [open, setOpen] = useState(true);
    const [disabled, setDisabled] = useState(false);
    const record = (name) => (event) => {
      probe.nativeEvents.push({ name, event });
      setNativeCount((count) => count + 1);
    };
    const callbacks = { ${Object.entries(nativeCallbacks)
      .map(([name, prop]) => `${prop}: record('${name}')`)
      .join(', ')} };
    const press = (event) => { probe.presses.push(event); setPresses((count) => count + 1); };
    return <View>
      <Text testID="marker">{marker}</Text>
      <Text testID="press-count">{presses}</Text><Text testID="native-count">{nativeCount}</Text>
      <WeappButton testID="auth" nativeID="ignored-id" title="Ignored title"
        pointerEvents="box-only" style={[{ width: 120, padding: 4 }, { backgroundColor: '#123456' }]}
        disabled={disabled} hoverClass="custom-hover" openType={open ? 'getPhoneNumber|agreePrivacyAuthorization' : undefined}
        lang="zh_CN" sessionFrom="private-session-sentinel" sendMessageTitle="Message title"
        sendMessagePath="/pages/index/index" sendMessageImg="/assets/message.png" showMessageCard
        appParameter="private-app-parameter-sentinel" phoneNumberNoQuotaToast={false} onPress={press} {...callbacks}>
        <Text>Authorize child</Text>
      </WeappButton>
      <WeappButton testID="disabled" title="Disabled" disabled openType="getPhoneNumber" onPress={press} {...callbacks} />
      <WeappButton nativeID="title-only" title="Title fallback" />
      <Pressable testID="toggle-open" onPress={() => setOpen((value) => !value)}><Text>Toggle openType</Text></Pressable>
      <Pressable testID="toggle-disabled" onPress={() => setDisabled((value) => !value)}><Text>Toggle disabled</Text></Pressable>
    </View>;
  }
`;

function allNodes(tree: any[]): any[] {
  return tree.flatMap((node) => [node, ...allNodes(node.children ?? [])]);
}

function nodeFor(page: any, testID: string): any {
  const node = allNodes(page.data.tree).find((entry) => entry.testID === testID);
  assert.ok(node, `Missing ${testID}`);
  return node;
}

function textOf(node: any): string {
  return node.type === '#text' ? node.text : (node.children ?? []).map(textOf).join('');
}

function executePage(t: TestContext, output: string, wx?: any) {
  const modules = new Map<string, { exports: any }>();
  const probe: any = { nativeEvents: [], presses: [] };
  const patches: any[] = [];
  let definition: any;
  function load(path: string): any {
    if (modules.has(path)) return modules.get(path)!.exports;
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
        setTimeout,
        clearTimeout,
        queueMicrotask,
        __WX_INTEGRATION__: probe,
        ...(wx === undefined ? {} : { wx }),
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, 'pages/index/index.js'));
  assert.ok(definition, 'compiled CLI output registered a Page');
  const page = {
    ...definition,
    data: { tree: [] },
    setData(change, callback) {
      const patch = structuredClone(change);
      patches.push(patch);
      // Clone bridge values and apply indexed paths, not literal object keys.
      for (const [path, value] of Object.entries(patch)) {
        const parts = path.match(/[^.[\]]+/g)!;
        let parent: any = this.data;
        for (let index = 0; index < parts.length - 1; index++) {
          parent = parent[parts[index]] ??= /^\d+$/.test(parts[index + 1]) ? [] : {};
        }
        parent[parts.at(-1)!] = value;
      }
      callback?.();
    },
  };
  t.after(() => page.onUnload());
  page.onLoad({});
  let timeStamp = 0;
  const send = (testID: string, type: string, detail: any = {}, extra: any = {}) =>
    page.onWeappEvent({
      type,
      detail,
      timeStamp: ++timeStamp,
      currentTarget: { dataset: { nodeId: String(nodeFor(page, testID).id) } },
      ...extra,
    });
  return { page, probe, patches, send };
}

test('wx public subpath resolves built code and a published declaration', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(pkg.exports['./wx'], { types: './types/wx.d.ts', default: './dist/wx.js' });
  assert.equal(import.meta.resolve('react-native-weapp/wx'), new URL('../dist/wx.js', import.meta.url).href);
  await access(new URL(`../${pkg.exports['./wx'].types}`, import.meta.url));
  assert.ok(pkg.files.includes('dist') && pkg.files.includes('types'));
  const declaration = await readFile(new URL(`../${pkg.exports['./wx'].types}`, import.meta.url), 'utf8');
  for (const [name, exported] of Object.entries({
    WeappButton,
    login,
    checkSession,
    useShareMessage,
    useShareTimeline,
    requestSubscribeMessage,
    requestPayment,
    getLaunchOptionsSync,
    getUpdateManager,
  })) {
    assert.equal(typeof exported, 'function');
    assert.match(declaration, new RegExp(`export function ${name}\\b`));
  }
  assert.equal(LaunchScene.CHAT, 1007);
  assert.match(declaration, /export const LaunchScene:/);
});

test('external CLI wx fixture preserves native behavior and fails closed on Web', { timeout: 20000 }, async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-wx-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await Promise.all(
    Object.entries({
      'App.tsx': appSource,
      'Empty.tsx': 'export default function Empty() { return null; }',
      'marker.weapp.ts': "export const marker = 'weapp-extension';",
      'marker.native.ts': "throw new Error('wrong native extension'); export const marker = 'native';",
      'marker.ts': "throw new Error('wrong generic extension'); export const marker = 'generic';",
      'weapp.config.mjs':
        'export default { pages: { "pages/index/index": "./App.tsx", "pages/empty/index": "./Empty.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false } };',
    }).map(([name, source]) => writeFile(join(cwd, name), source)),
  );
  // Both the fixture and CLI process live outside the package; no fixture dependency installation.
  await run(process.execPath, [cli, join(cwd, 'weapp.config.mjs')], { cwd });
  const output = join(cwd, 'dist-weapp');

  await t.test('compiled Page forwards all seven raw native callbacks and RN presses', async (t) => {
    const { page, probe, patches, send } = executePage(t, output, {});
    assert.equal(textOf(nodeFor(page, 'marker')), 'weapp-extension');
    const button = nodeFor(page, 'auth');
    assert.equal(button.type, 'button');
    assert.deepEqual(button.attributes, buttonAttributes);
    assert.match(button.cls, /rnw-box-only/);
    assert.match(button.style, /width:120px/);
    for (const side of ['top', 'right', 'bottom', 'left']) assert.ok(button.style.includes(`padding-${side}:4px`));
    assert.match(button.style, /background-color:#123456/);
    assert.equal(textOf(button), 'Authorize child');
    assert.equal(textOf(nodeFor(page, 'title-only')), 'Title fallback');
    assert.equal(
      allNodes(page.data.tree).some((node) => node.testID === 'ignored-id'),
      false,
    );

    const template = await readFile(join(output, 'templates/node.wxml'), 'utf8');
    const tag = template.match(/<button\s[^>]+>/)?.[0];
    assert.ok(tag);
    assert.deepEqual(
      [...tag.matchAll(/ ([\w-]+)="\{\{node\.attributes\['([^']+)'\]\}\}"/g)].map((match) => [match[1], match[2]]),
      Object.keys(buttonAttributes).map((name) => [name, name]),
    );
    assert.deepEqual(
      [...tag.matchAll(/ bind(\w+)="onWeappEvent"/g)].map((match) => match[1]),
      ['tap', ...Object.keys(nativeCallbacks)],
    );
    assert.ok(tag.includes('id="{{node.testID}}" class="{{node.cls}}" style="{{node.style}}"'));
    assert.ok(tag.includes('data-node-id="{{node.id}}"'));

    const details = {
      getphonenumber: {
        errMsg: 'getPhoneNumber:ok',
        code: 'phone-credential',
        encryptedData: 'cipher',
        iv: 'iv',
        cloudID: 'cloud',
      },
      getrealtimephonenumber: {
        errMsg: 'getRealtimePhoneNumber:ok',
        code: 'realtime-phone-credential',
      },
      getuserinfo: {
        errMsg: 'getUserInfo:ok',
        userInfo: { nickName: 'Fixture' },
        rawData: '{}',
        signature: 'signature',
        encryptedData: 'cipher',
        iv: 'iv',
      },
      chooseavatar: { avatarUrl: 'wxfile://tmp/avatar.png' },
      agreeprivacyauthorization: { referrer: 'privacy' },
      contact: { path: 'pages/index/index', query: { from: 'contact' } },
      launchapp: { errMsg: 'launchApp:ok', extraData: { retained: true } },
      opensetting: { authSetting: { 'scope.userInfo': false } },
      error: { errMsg: 'native operation denied', errCode: 123 },
    };
    for (const [name, detail] of Object.entries(details)) {
      send('auth', name, detail);
      const received = probe.nativeEvents.at(-1);
      assert.equal(received.name, name);
      assert.equal(received.event.nativeEvent, detail, `${name} retains the raw detail object`);
      assert.equal(received.event.type, name);
      assert.equal(received.event.target, String(button.id));
      assert.equal(received.event.currentTarget, String(button.id));
      assert.equal(typeof received.event.preventDefault, 'function');
      assert.equal(typeof received.event.persist, 'function');
    }
    assert.equal(probe.nativeEvents.length, 9);
    const decline = { errMsg: 'getPhoneNumber:fail user deny' };
    send('auth', 'getphonenumber', decline);
    assert.equal(probe.nativeEvents.length, 10);
    assert.equal(probe.nativeEvents.at(-1).event.nativeEvent, decline);
    assert.deepEqual(Object.keys(probe.nativeEvents.at(-1).event.nativeEvent), ['errMsg']);
    assert.equal(textOf(nodeFor(page, 'native-count')), '10');

    send('auth', 'tap', { x: 10, y: 20 });
    send('auth', 'tap', { x: 1, y: 2 }, { changedTouches: [{ pageX: 30, pageY: 40 }] });
    assert.deepEqual(
      probe.presses.map((event) => ({ ...event.nativeEvent })),
      [
        { pageX: 10, pageY: 20 },
        { pageX: 30, pageY: 40 },
      ],
    );
    assert.equal(textOf(nodeFor(page, 'press-count')), '2');
    assert.ok(
      patches
        .slice(1)
        .some((patch) => Object.keys(patch).some((path) => /tree\[\d+\]\.children\[\d+\].*\.text$/.test(path))),
    );

    send('toggle-disabled', 'tap');
    assert.equal(nodeFor(page, 'auth').attributes.disabled, true);
    const before = patches.length;
    for (const testID of ['auth', 'disabled']) {
      for (const event of ['tap', ...Object.keys(nativeCallbacks)]) send(testID, event, { code: 'must-not-forward' });
    }
    assert.equal(probe.nativeEvents.length, 10);
    assert.equal(probe.presses.length, 2);
    assert.equal(patches.length, before);
    send('toggle-disabled', 'tap');
    send('auth', 'tap');
    assert.equal(textOf(nodeFor(page, 'press-count')), '3');
  });

  await t.test('compiled login and session APIs retain native results, options and failures', async (t) => {
    const requests: any[] = [];
    const sessions: any[] = [];
    const wx = { login: (options) => requests.push(options), checkSession: (options) => sessions.push(options) };
    const { probe } = executePage(t, output, wx);
    const code = probe.login({ timeout: 4321 });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].timeout, 4321);
    requests[0].success({ code: 'native-login-code' });
    assert.equal(await code, 'native-login-code');
    const defaultCode = probe.login();
    assert.equal(Object.hasOwn(requests.at(-1), 'timeout'), false);
    requests.at(-1).success({ code: 'default-code' });
    assert.equal(await defaultCode, 'default-code');
    for (const result of [{}, { code: '' }, { code: 123 }]) {
      const missing = probe.login();
      requests.at(-1).success(result);
      await assert.rejects(missing, /no login code/);
    }
    const loginFailure = { errMsg: 'login:fail', errCode: 42 };
    const failedLogin = probe.login();
    requests.at(-1).fail(loginFailure);
    await assert.rejects(failedLogin, (error) => error === loginFailure);
    const session = probe.checkSession();
    assert.equal(sessions.length, 1);
    sessions[0].success({ ignored: true });
    assert.equal(await session, undefined);
    const sessionFailure = { errMsg: 'checkSession:fail session expired', errCode: 43 };
    const failedSession = probe.checkSession();
    sessions.at(-1).fail(sessionFailure);
    await assert.rejects(failedSession, (error) => error === sessionFailure);

    for (const api of [undefined, {}, { login: wx.login }, { checkSession: wx.checkSession }]) {
      const missing = executePage(t, output, api).probe;
      if (!api?.login) await assert.rejects(missing.login(), /wx\.login is unavailable/);
      if (!api?.checkSession) await assert.rejects(missing.checkSession(), /wx\.checkSession is unavailable/);
    }
  });

  await t.test('built Web warns without leaking native attributes or simulating authorization', async (t) => {
    const web = join(cwd, 'dist-web');
    const html = await readFile(join(web, 'index.html'), 'utf8');
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
    const { window } = dom;
    t.after(() => {
      window.__RN_WEAPP__?.navigate('pages/empty/index');
      window.close();
    });
    const probe: any = { nativeEvents: [], presses: [] };
    let sdkCalls = 0;
    Object.assign(window, {
      __WX_INTEGRATION__: probe,
      wx: {
        login(options) {
          sdkCalls++;
          options.success({ code: 'spoofed-browser-code' });
        },
        checkSession(options) {
          sdkCalls++;
          options.success({});
        },
      },
    });
    window.eval(await readFile(join(web, 'app.js'), 'utf8'));
    const q = (testID: string) => {
      const found = window.document.querySelector(`[data-testid="${testID}"]`);
      assert.ok(found, `Missing ${testID}`);
      return found;
    };
    const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 10, clientY: 20 }));
    assert.equal(q('marker').textContent, 'weapp-extension');
    const button = q('auth');
    assert.equal(button.tagName, 'BUTTON');
    assert.equal(button.textContent, 'Authorize child');
    assert.equal(q('title-only').textContent, 'Title fallback');
    assert.ok(button.classList.contains('rnw-box-only'));
    assert.equal(button.style.width, '120px');
    assert.equal(button.getAttribute('data-weapp-open-type'), buttonAttributes['open-type']);
    assert.match(button.title, /Web 预览不可用.*普通点击不代表授权成功/);
    assert.equal(button.getAttribute('aria-description'), button.title);
    const rule = [...window.document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .find((rule) => rule.selectorText === 'button[data-weapp-open-type]::after');
    assert.ok(rule, 'visible warning pseudo-element is installed');
    assert.equal(rule.style.display, 'block');
    assert.match(rule.style.content, /微信能力仅在小程序中可用/);
    for (const name of Object.keys(buttonAttributes).filter((name) => name !== 'disabled')) {
      assert.equal(button.hasAttribute(name), false, `${name} is not forwarded to the DOM`);
    }
    for (const markup of [html, window.document.body.innerHTML]) {
      assert.doesNotMatch(
        markup,
        /private-session-sentinel|private-app-parameter-sentinel|session-from=|app-parameter=/,
      );
    }

    click(button);
    assert.equal(q('press-count').textContent, '1');
    assert.deepEqual({ ...probe.presses[0].nativeEvent }, { pageX: 10, pageY: 20 });
    for (const name of Object.keys(nativeCallbacks)) {
      button.dispatchEvent(
        new window.CustomEvent(name, { bubbles: true, detail: { errMsg: `${name}:ok`, code: 'fake-credential' } }),
      );
    }
    button.dispatchEvent(
      new window.CustomEvent('getphonenumber', { bubbles: true, detail: { errMsg: 'getPhoneNumber:fail user deny' } }),
    );
    button.dispatchEvent(new window.Event('error', { bubbles: true }));
    assert.equal(q('native-count').textContent, '0');
    assert.equal(probe.nativeEvents.length, 0);
    assert.equal(q('disabled').disabled, true);
    click(q('disabled')); // Synthetic dispatch bypasses the browser's disabled-button click suppression.
    assert.equal(q('press-count').textContent, '1');
    assert.equal(probe.presses.length, 1);
    await assert.rejects(probe.login({ timeout: 1 }), /wx\.login is unavailable/);
    await assert.rejects(probe.checkSession(), /wx\.checkSession is unavailable/);
    assert.equal(sdkCalls, 0, 'config.define false cannot override the platform guard');

    click(q('toggle-open'));
    assert.equal(q('auth'), button, 'openType update reuses the button');
    for (const name of ['data-weapp-open-type', 'title', 'aria-description'])
      assert.equal(button.hasAttribute(name), false);
    click(button);
    assert.equal(q('press-count').textContent, '2');
    assert.equal(probe.nativeEvents.length, 0);
    assert.equal(sdkCalls, 0);
  });
});
