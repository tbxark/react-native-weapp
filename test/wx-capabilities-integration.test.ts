import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createContext, runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = promisify(execFile);
const route = 'pages/index/index';
const paymentParameters = {
  timeStamp: '1700000000',
  nonceStr: 'fixture-only-nonce',
  package: 'prepay_id=fixture-only',
  paySign: 'fixture-only-server-signature',
};

const appSource = `
  import { useLayoutEffect, useState } from 'react';
  import { View, Text, Pressable } from 'react-native';
  import {
    WeappButton, useShareMessage, useShareTimeline, requestSubscribeMessage,
    requestPayment, getLaunchOptionsSync, LaunchScene, getUpdateManager,
  } from 'react-native-weapp/wx';
  const probe = globalThis.__WX_CAPABILITIES__;
  Object.assign(probe, { requestSubscribeMessage, requestPayment, getLaunchOptionsSync, LaunchScene, getUpdateManager });
  function BaseShares({ count }) {
    const message = {
      title: 'base-message-' + count, path: '/pages/index/index?count=' + count,
      imageUrl: '/assets/fixture-message.png', promise: probe.messagePromise,
    };
    const timeline = {
      title: 'base-timeline-' + count, query: 'count=' + count,
      imageUrl: '/assets/fixture-timeline.png', promise: probe.timelinePromise,
    };
    useShareMessage((event) => { probe.events.push(event); return message; });
    useShareTimeline(() => { probe.timelineCalls.push(count); return timeline; });
    useLayoutEffect(() => { probe.baseMessage = message; probe.baseTimeline = timeline; });
    return null;
  }
  function OverrideShares({ name, count }) {
    const message = { title: name + '-message-' + count, path: '/pages/index/index?owner=' + name, promise: probe.messagePromise };
    const timeline = { title: name + '-timeline-' + count, query: 'owner=' + name + '&count=' + count, promise: probe.timelinePromise };
    useShareMessage(message);
    useShareTimeline(timeline);
    useLayoutEffect(() => { probe[name + 'Message'] = message; probe[name + 'Timeline'] = timeline; });
    return null;
  }
  export default function App() {
    const [count, setCount] = useState(0);
    const [base, setBase] = useState(true);
    const [a, setA] = useState(false);
    const [b, setB] = useState(false);
    return <View>
      {base && <BaseShares count={count} />}
      {a && <OverrideShares name="a" count={count} />}
      {b && <OverrideShares name="b" count={count} />}
      <Text testID="count">{count}</Text>
      <Text testID="state">{[count, base, a, b].join(':')}</Text>
      <WeappButton testID="share-button" openType="share" title="Share" onPress={() => setCount((value) => value + 1)} />
      <Pressable testID="counter" onPress={() => setCount((value) => value + 1)}><Text>Counter</Text></Pressable>
      <Pressable testID="toggle-base" onPress={() => setBase((value) => !value)}><Text>Base</Text></Pressable>
      <Pressable testID="toggle-a" onPress={() => setA((value) => !value)}><Text>A</Text></Pressable>
      <Pressable testID="toggle-b" onPress={() => setB((value) => !value)}><Text>B</Text></Pressable>
    </View>;
  }
`;

const layoutSource = `
  import { useLayoutEffect, useState } from 'react';
  import { Text, Pressable } from 'react-native';
  import { Slot } from 'expo-router';
  import { useShareMessage, useShareTimeline } from 'react-native-weapp/wx';
  const probe = globalThis.__WX_CAPABILITIES__;
  function LayoutShares({ count }) {
    const message = { title: 'layout-message-' + count, path: '/pages/index/index?layout=' + count };
    const timeline = { title: 'layout-timeline-' + count, query: 'layout=' + count };
    useShareMessage(message);
    useShareTimeline(() => timeline);
    useLayoutEffect(() => { probe.layoutMessage = message; probe.layoutTimeline = timeline; });
    return null;
  }
  export default function Layout() {
    const [count, setCount] = useState(0);
    return <>
      <LayoutShares count={count} />
      <Text testID="layout-count">{count}</Text>
      <Pressable testID="layout-counter" onPress={() => setCount((value) => value + 1)}><Text>Layout counter</Text></Pressable>
      <Slot />
    </>;
  }
`;

function allNodes(tree: any[]): any[] {
  return tree.flatMap((node) => [node, ...allNodes(node.children ?? [])]);
}

function nodeFor(page: any, testID: string): any {
  const node = allNodes(page.data.tree).find((node) => node.testID === testID);
  assert.ok(node, `Missing ${testID}`);
  return node;
}

function textOf(node: any): string {
  return node.type === '#text' ? node.text : (node.children ?? []).map(textOf).join('');
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function fixture(t: TestContext, files: Record<string, string>) {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-wx-capabilities-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    await mkdir(dirname(join(cwd, name)), { recursive: true });
    await writeFile(join(cwd, name), source);
  }
  const build = async (name: string, config: Record<string, unknown>) => {
    const configFile = join(cwd, `${name}.config.mjs`);
    const outDir = `native-${name}`;
    const output = join(cwd, outDir);
    await writeFile(configFile, `export default ${JSON.stringify({ ...config, outDir })};`);
    // This exercises the already-built CLI; all inputs and generated outputs stay outside the repository.
    await run(process.execPath, [cli, configFile], { cwd });
    return output;
  };
  return { cwd, build };
}

function project(t: TestContext, output: string, wx?: any, suppliedProbe: any = {}) {
  const modules = new Map<string, { exports: any }>();
  const definitions = new Map<string, any>();
  const pages: any[] = [];
  const probe: any = {
    events: [],
    timelineCalls: [],
    messagePromise: Promise.resolve({ title: 'later-message' }),
    timelinePromise: Promise.resolve({ title: 'later-timeline' }),
    ...suppliedProbe,
  };
  let registered: any;
  const context = createContext({
    Page: (definition: any) => {
      registered = definition;
    },
    Component() {},
    getCurrentPages: () => pages,
    getApp: () => ({}),
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    __WX_CAPABILITIES__: probe,
    ...(wx === undefined ? {} : { wx }),
  });
  function load(path: string): any {
    if (modules.has(path)) return modules.get(path)!.exports;
    const module = { exports: {} };
    modules.set(path, module);
    const evaluate = runInContext(`(function(module, exports, require) {\n${readFileSync(path, 'utf8')}\n})`, context, {
      filename: path,
    });
    evaluate(module, module.exports, (id: string) => load(resolve(dirname(path), id)));
    return module.exports;
  }
  const open = (pageRoute = route) => {
    const path = join(output, `${pageRoute}.js`);
    if (!definitions.has(path)) {
      registered = undefined;
      load(path);
      assert.ok(registered, 'compiled CLI entry registered a Page definition');
      definitions.set(path, registered);
    }
    const definition = definitions.get(path);
    const patches: Record<string, any>[] = [];
    const commits = new Set<() => void>();
    let revision = 0;
    let mounted = false;
    let timeStamp = 0;
    const page: any = {
      ...definition,
      data: structuredClone(definition.data),
      setData(change: Record<string, any>, callback?: () => void) {
        const patch = structuredClone(change);
        patches.push(patch);
        // WeChat applies bracket-indexed paths, including array replacements on shrink.
        for (const [path, value] of Object.entries(patch)) {
          const parts = path.match(/[^.[\]]+/g)!;
          let parent: any = this.data;
          for (let index = 0; index < parts.length - 1; index++) {
            parent = parent[parts[index]] ??= /^\d+$/.test(parts[index + 1]) ? [] : {};
          }
          parent[parts.at(-1)!] = value;
        }
        callback?.();
        revision++;
        for (const check of [...commits]) check();
      },
    };
    const unload = () => {
      if (!mounted) return;
      page.onUnload();
      mounted = false;
      pages.splice(pages.indexOf(page), 1);
    };
    t.after(unload);
    const waitFor = (predicate: () => boolean, afterRevision = -1) =>
      new Promise<void>((done) => {
        const check = () => {
          if (revision > afterRevision && predicate()) {
            commits.delete(check);
            done();
          }
        };
        commits.add(check);
        check();
      });
    const mount = async (query: Record<string, string> = {}) => {
      assert.equal(mounted, false);
      const committed = waitFor(() => page.data.tree.length > 0, revision);
      mounted = true;
      pages.push(page);
      page.onLoad(query);
      await committed;
    };
    const send = (testID: string) =>
      page.onWeappEvent({
        type: 'tap',
        detail: {},
        timeStamp: ++timeStamp,
        changedTouches: [],
        currentTarget: { dataset: { nodeId: String(nodeFor(page, testID).id) } },
      });
    const clickAndWait = async (testID: string, state: string, stateID = 'state') => {
      const committed = waitFor(() => textOf(nodeFor(page, stateID)) === state, revision);
      send(testID);
      await committed;
      assert.equal(textOf(nodeFor(page, stateID)), state);
    };
    return { definition, page, probe, patches, mount, unload, clickAndWait };
  };
  return { open, probe };
}

function assertShareDefinition(definition: any, message: boolean, timeline: boolean) {
  assert.equal(Object.hasOwn(definition, 'onShareAppMessage'), message);
  assert.equal(Object.hasOwn(definition, 'onShareTimeline'), timeline);
  if (message) assert.equal(typeof definition.onShareAppMessage, 'function');
  if (timeline) assert.equal(typeof definition.onShareTimeline, 'function');
}

function assertEmptyShareResult(result: any) {
  assert.deepEqual(Object.keys(result), []);
  assert.equal(typeof result.then, 'undefined');
}

function assertShareOwner(page: any, probe: any, owner: string, event: any) {
  const message = page.onShareAppMessage(event);
  const timeline = page.onShareTimeline();
  assert.strictEqual(message, probe[`${owner}Message`], 'message returns the original hook result object');
  assert.strictEqual(timeline, probe[`${owner}Timeline`], 'timeline returns the original hook result object');
  assert.equal(typeof message.then, 'undefined', 'the result is not a bare promise');
  assert.equal(typeof timeline.then, 'undefined');
  return { message, timeline };
}

function nativeManager() {
  const check: Array<(result: any) => void> = [];
  const ready: Array<() => void> = [];
  const failed: Array<() => void> = [];
  let applications = 0;
  const native = {
    onCheckForUpdate(callback) {
      check.push(callback);
    },
    onUpdateReady(callback) {
      ready.push(callback);
    },
    onUpdateFailed(callback) {
      failed.push(callback);
    },
    applyUpdate() {
      applications++;
    },
  };
  return { native, check, ready, failed, applications: () => applications };
}

function waitForDOM(window: any, predicate: () => boolean, action: () => void) {
  return new Promise<void>((done, reject) => {
    const observer = new window.MutationObserver(check);
    function check() {
      try {
        if (predicate()) {
          observer.disconnect();
          done();
        }
      } catch (error) {
        observer.disconnect();
        reject(error);
      }
    }
    observer.observe(window.document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    try {
      action();
      check();
    } catch (error) {
      observer.disconnect();
      reject(error);
    }
  });
}

test(
  'compiled wx capabilities preserve native contracts and fail closed in the actual Web bundle',
  { timeout: 60000 },
  async (t) => {
    const { cwd, build } = await fixture(t, {
      'App.tsx': appSource,
      'Empty.tsx':
        'import { Text } from "react-native"; export default function Empty() { return <Text testID="empty">Empty</Text>; }',
    });

    await t.test('plain Page callbacks are opt-in at definition time, not installed by onLoad', async (t) => {
      for (const [name, config, message, timeline] of [
        ['default', {}, false, false],
        ['disabled', { share: { message: false, timeline: false } }, false, false],
        ['message', { share: { message: true } }, true, false],
        ['both', { share: { message: true, timeline: true } }, true, true],
      ] as const) {
        const output = await build(name, { pages: { [route]: './Empty.tsx' }, ...config });
        const { page, definition, mount } = project(t, output, {}).open();
        assertShareDefinition(definition, message, timeline);
        assert.equal(page.weappShareHandlers, undefined, 'onLoad has not run');
        if (message) assertEmptyShareResult(page.onShareAppMessage({ from: 'menu' }));
        if (timeline) assertEmptyShareResult(page.onShareTimeline());
        await mount();
        assertShareDefinition(page, message, timeline);
        if (message) assertEmptyShareResult(page.onShareAppMessage({ from: 'menu' }));
        if (timeline) assertEmptyShareResult(page.onShareTimeline());
      }
    });

    const webOutput = join(cwd, 'web-enabled');
    const output = await build('enabled', {
      pages: { [route]: './App.tsx', 'pages/empty/index': './Empty.tsx' },
      share: { message: true, timeline: true },
      web: { outDir: 'web-enabled' },
      define: { __RN_WEAPP_WEB__: false },
    });

    await t.test(
      'share hooks retain live closures, event identity, promise fields and stable mount precedence',
      async (t) => {
        const messageLater = deferred<any>();
        const timelineLater = deferred<any>();
        const forbiddenCalls: string[] = [];
        const forbidden = (name: string) => () => {
          forbiddenCalls.push(name);
          assert.fail(`Unexpected native ${name}`);
        };
        const { page, definition, probe, patches, mount, unload, clickAndWait } = project(
          t,
          output,
          {
            showShareMenu: forbidden('showShareMenu'),
            updateShareMenu: forbidden('updateShareMenu'),
            hideShareMenu: forbidden('hideShareMenu'),
            shareAppMessage: forbidden('shareAppMessage'),
            shareTimeline: forbidden('shareTimeline'),
          },
          { messagePromise: messageLater.promise, timelinePromise: timelineLater.promise },
        ).open();
        assertShareDefinition(definition, true, true);
        assertEmptyShareResult(page.onShareAppMessage({ from: 'menu' }));
        assertEmptyShareResult(page.onShareTimeline());
        await mount();
        const button = nodeFor(page, 'share-button');
        assert.equal(button.type, 'button');
        assert.equal(button.attributes['open-type'], 'share');
        const event = {
          from: 'button',
          target: { id: 'share-button', dataset: { item: 'opaque-item', nested: { retained: true } } },
          webViewUrl: 'https://example.invalid/fixture',
        };
        const initial = assertShareOwner(page, probe, 'base', event);
        assert.strictEqual(probe.events.at(-1), event, 'the full native button event is forwarded unchanged');
        assert.strictEqual(initial.message.promise, messageLater.promise);
        assert.strictEqual(initial.timeline.promise, timelineLater.promise);
        assert.equal(initial.message.path, '/pages/index/index?count=0');
        assert.equal(initial.timeline.query, 'count=0');
        assert.equal(initial.message.imageUrl, '/assets/fixture-message.png');
        assert.equal(initial.timeline.imageUrl, '/assets/fixture-timeline.png');
        const messageContent = { title: 'native async message', path: '/pages/index/index?async=1' };
        const timelineContent = { title: 'native async timeline', query: 'async=1' };
        messageLater.resolve(messageContent);
        timelineLater.resolve(timelineContent);
        assert.strictEqual(await initial.message.promise, messageContent);
        assert.strictEqual(await initial.timeline.promise, timelineContent);

        const originalMessageTokens = [...page.weappShareHandlers.message.keys()];
        const originalTimelineTokens = [...page.weappShareHandlers.timeline.keys()];
        await clickAndWait('counter', '1:true:false:false');
        const updated = assertShareOwner(page, probe, 'base', event);
        assert.notStrictEqual(updated.message, initial.message);
        assert.equal(updated.message.title, 'base-message-1');
        assert.equal(updated.timeline.query, 'count=1');
        assert.deepEqual([...page.weappShareHandlers.message.keys()], originalMessageTokens);
        assert.deepEqual([...page.weappShareHandlers.timeline.keys()], originalTimelineTokens);
        assert.ok(
          patches
            .slice(1)
            .some((patch) => Object.keys(patch).some((path) => /tree\[\d+\]\.children\[\d+\].*\.text$/.test(path))),
          'real indexed text patches were applied',
        );

        await clickAndWait('toggle-a', '1:true:true:false');
        assertShareOwner(page, probe, 'a', event);
        await clickAndWait('toggle-b', '1:true:true:true');
        assertShareOwner(page, probe, 'b', event);
        const messageTokens = [...page.weappShareHandlers.message.keys()];
        const timelineTokens = [...page.weappShareHandlers.timeline.keys()];
        assert.equal(messageTokens.length, 3);
        assert.equal(timelineTokens.length, 3);
        assert.ok(messageTokens.every((token) => typeof token === 'symbol'));
        await clickAndWait('counter', '2:true:true:true');
        assert.equal(assertShareOwner(page, probe, 'b', event).message.title, 'b-message-2');
        assert.deepEqual(
          [...page.weappShareHandlers.message.keys()],
          messageTokens,
          'rerenders do not reorder registrations',
        );
        assert.deepEqual([...page.weappShareHandlers.timeline.keys()], timelineTokens);
        await clickAndWait('toggle-a', '2:true:false:true');
        assertShareOwner(page, probe, 'b', event);
        assert.deepEqual(
          [...page.weappShareHandlers.message.keys()],
          [messageTokens[0], messageTokens[2]],
          'non-winning cleanup removes only its token',
        );
        assert.deepEqual([...page.weappShareHandlers.timeline.keys()], [timelineTokens[0], timelineTokens[2]]);
        await clickAndWait('toggle-a', '2:true:true:true');
        assertShareOwner(page, probe, 'a', event); // A remounted after B despite appearing before B in JSX.
        await clickAndWait('toggle-a', '2:true:false:true');
        assertShareOwner(page, probe, 'b', event);
        await clickAndWait('toggle-b', '2:true:false:false');
        assertShareOwner(page, probe, 'base', event);
        const menu = { from: 'menu' };
        assertShareOwner(page, probe, 'base', menu);
        assert.strictEqual(probe.events.at(-1), menu);
        const callsBeforeTap = probe.events.length;
        await clickAndWait('share-button', '3:true:false:false');
        assert.equal(
          probe.events.length,
          callsBeforeTap,
          'a normal button tap does not fabricate a native share event',
        );
        assert.equal(assertShareOwner(page, probe, 'base', event).message.title, 'base-message-3');
        await clickAndWait('toggle-base', '3:false:false:false');
        assert.equal(page.weappShareHandlers.message.size, 0);
        assert.equal(page.weappShareHandlers.timeline.size, 0);
        assertEmptyShareResult(page.onShareAppMessage(event));
        assertEmptyShareResult(page.onShareTimeline());
        await clickAndWait('toggle-base', '3:true:false:false');
        await clickAndWait('toggle-b', '3:true:false:true');
        const handlers = page.weappShareHandlers;
        const eventCount = probe.events.length;
        const timelineCount = probe.timelineCalls.length;
        unload();
        assert.equal(page.weappHolder.closed, true);
        assert.equal(page.weappRoot, undefined);
        assert.equal(handlers.message.size, 0);
        assert.equal(handlers.timeline.size, 0);
        assertEmptyShareResult(page.onShareAppMessage(event));
        assertEmptyShareResult(page.onShareTimeline());
        assert.equal(probe.events.length, eventCount);
        assert.equal(probe.timelineCalls.length, timelineCount);
        assert.deepEqual(forbiddenCalls, []);
      },
    );

    await t.test('concurrent Pages keep share registrations and state isolated through unload', async (t) => {
      const compiled = project(t, output, {});
      const first = compiled.open();
      const second = compiled.open();
      assert.strictEqual(first.definition, second.definition, 'both Pages use the same loaded definition');
      assertShareDefinition(first.definition, true, true);
      const share = first.definition.onShareAppMessage;
      assert.strictEqual(first.page.onShareAppMessage, share);
      assert.strictEqual(second.page.onShareAppMessage, share);
      const firstEvent = { from: 'button', target: { id: 'first' } };
      const secondEvent = { from: 'button', target: { id: 'second' } };
      assertEmptyShareResult(share.call(first.page, firstEvent));
      assertEmptyShareResult(share.call(second.page, secondEvent));

      await first.mount();
      await second.mount();
      const firstHandlers = first.page.weappShareHandlers;
      const secondHandlers = second.page.weappShareHandlers;
      assert.notStrictEqual(firstHandlers.message, secondHandlers.message);
      assert.equal(firstHandlers.message.size, 1);
      assert.equal(secondHandlers.message.size, 1);
      assert.notStrictEqual([...firstHandlers.message.keys()][0], [...secondHandlers.message.keys()][0]);
      const firstInitial = share.call(first.page, firstEvent);
      assert.equal(firstInitial.title, 'base-message-0');
      assert.strictEqual(compiled.probe.events.at(-1), firstEvent);
      const secondInitial = share.call(second.page, secondEvent);
      assert.equal(secondInitial.title, 'base-message-0');
      assert.strictEqual(compiled.probe.events.at(-1), secondEvent);
      assert.notStrictEqual(firstInitial, secondInitial);

      await first.clickAndWait('toggle-a', '0:true:true:false');
      await first.clickAndWait('counter', '1:true:true:false');
      assert.equal(share.call(first.page, firstEvent).title, 'a-message-1');
      assert.equal(firstHandlers.message.size, 2);
      assert.equal(secondHandlers.message.size, 1);
      assert.equal(textOf(nodeFor(second.page, 'state')), '0:true:false:false');
      assert.strictEqual(share.call(second.page, secondEvent), secondInitial);

      first.unload();
      assert.equal(first.page.weappHolder.closed, true);
      assert.equal(firstHandlers.message.size, 0);
      assert.equal(firstHandlers.timeline.size, 0);
      const eventCount = compiled.probe.events.length;
      assertEmptyShareResult(share.call(first.page, firstEvent));
      assert.equal(compiled.probe.events.length, eventCount, 'unloaded handlers are not called');
      assert.equal(secondHandlers.message.size, 1);
      assert.strictEqual(share.call(second.page, secondEvent), secondInitial);
      await second.clickAndWait('counter', '1:true:false:false');
      assert.equal(share.call(second.page, secondEvent).title, 'base-message-1');
      assertEmptyShareResult(share.call(first.page, firstEvent));
    });

    await t.test(
      'subscription and payment promises settle from original native callbacks without invented parameters',
      async (t) => {
        const subscriptions: any[] = [];
        const payments: any[] = [];
        const { probe, mount } = project(t, output, {
          requestSubscribeMessage(options) {
            subscriptions.push(options);
          },
          requestPayment(options) {
            payments.push(options);
          },
        }).open();
        await mount();
        const tmplIds = ['fixture-template'];
        const statuses = [
          'accept',
          'reject',
          'ban',
          'filter',
          'acceptWithAudio',
          'acceptWithAlert',
          'unknown-native-status',
        ];
        for (const status of statuses) {
          const subscribed = probe.requestSubscribeMessage({
            tmplIds,
            success: 'must-not-forward',
            fail: 'must-not-forward',
          });
          const native = subscriptions.at(-1);
          assert.strictEqual(native.tmplIds, tmplIds);
          assert.deepEqual(Object.keys(native).sort(), ['fail', 'success', 'tmplIds']);
          const result = { errMsg: 'requestSubscribeMessage:ok', 'fixture-template': status };
          native.success(result);
          assert.strictEqual(await subscribed, result);
          assert.equal(result['fixture-template'], status);
        }
        for (const failure of [
          {
            errMsg: 'requestSubscribeMessage:fail global subscription switch off',
            errCode: 20004,
            extra: { retained: true },
          },
          { errMsg: 'requestSubscribeMessage:fail invalid template', errCode: 20001 },
        ]) {
          const pending = probe.requestSubscribeMessage({ tmplIds });
          const rejected = assert.rejects(pending, (error) => error === failure);
          subscriptions.at(-1).fail(failure);
          await rejected;
        }

        for (const signType of [undefined, 'MD5', 'HMAC-SHA256', 'RSA']) {
          const parameters = { ...paymentParameters, ...(signType === undefined ? {} : { signType }) };
          const paid = probe.requestPayment({
            ...parameters,
            totalFee: 1,
            orderInfo: 'not-a-native-shortcut',
            success: 'must-not-forward',
          });
          const native = payments.at(-1);
          assert.deepEqual(Object.keys(native).sort(), [...Object.keys(parameters), 'success', 'fail'].sort());
          assert.deepEqual(
            Object.fromEntries(Object.entries(native).filter(([key]) => key !== 'success' && key !== 'fail')),
            parameters,
          );
          let settled = false;
          const observed = paid.then((value) => {
            settled = true;
            return value;
          });
          // A promise checkpoint checks settlement, not a renderer timing assumption.
          await Promise.resolve();
          assert.equal(settled, false, 'payment is not completed before the native callback');
          const success = { errMsg: 'requestPayment:ok', nativeExtra: { retained: true } };
          native.success(success);
          assert.strictEqual(await observed, success);
          assert.equal(Object.hasOwn(native, 'signType'), signType !== undefined);
        }
        for (const failure of [
          { errMsg: 'requestPayment:fail cancel', errCode: -2 },
          { errMsg: 'requestPayment:fail invalid signature', errCode: -1, nativeExtra: 'retained' },
        ]) {
          const pending = probe.requestPayment(paymentParameters);
          const rejected = assert.rejects(pending, (error) => error === failure);
          payments.at(-1).fail(failure);
          await rejected;
        }
        assert.equal(subscriptions.length, statuses.length + 2);
        assert.equal(payments.length, 6);
      },
    );

    await t.test('launch options remain synchronous, sparse and unmodified, including an unknown scene', async (t) => {
      const options = {
        path: 'pages/index/index',
        query: { encoded: 'a%2Fb', source: 'fixture' },
        scene: 987654,
        shareTicket: 'opaque-fixture-ticket',
        referrerInfo: { appId: 'fixture-only', extraData: { retained: true } },
        nativeExtra: { future: true },
      };
      let calls = 0;
      const { probe, mount } = project(t, output, {
        getLaunchOptionsSync() {
          calls++;
          return options;
        },
      }).open();
      assert.strictEqual(probe.getLaunchOptionsSync(), options, 'launch lookup works before a Page mounts');
      await mount();
      assert.strictEqual(probe.getLaunchOptionsSync(), options);
      assert.equal(calls, 2);
      assert.equal(options.scene, 987654);
      assert.equal(options.query.encoded, 'a%2Fb');
      assert.deepEqual(
        { ...probe.LaunchScene },
        {
          OTHER: 1000,
          CHAT: 1007,
          GROUP_CHAT: 1008,
          QR_CODE: 1011,
          MINI_PROGRAM_CODE: 1047,
          TIMELINE_SINGLE_PAGE: 1154,
        },
      );
      assert.equal(Object.values(probe.LaunchScene).includes(options.scene), false);
    });

    await t.test(
      'update managers are cached across Pages per native manager with removable local observers and explicit apply only',
      async (t) => {
        const first = nativeManager();
        const second = nativeManager();
        let current = first.native;
        const compiled = project(t, output, { getUpdateManager: () => current });
        const one = compiled.open();
        const manager = one.probe.getUpdateManager();
        assert.strictEqual(one.probe.getUpdateManager(), manager);
        await one.mount();
        const two = compiled.open();
        await two.mount();
        assert.strictEqual(two.probe.getUpdateManager(), manager, 'the cache is not Page-local');
        assert.deepEqual([first.check.length, first.ready.length, first.failed.length], [1, 1, 1]);
        assert.equal(Object.hasOwn(first.native, 'offCheckForUpdate'), false);
        assert.equal(Object.hasOwn(first.native, 'offUpdateReady'), false);
        assert.equal(Object.hasOwn(first.native, 'offUpdateFailed'), false);
        const checks: any[] = [];
        const duplicate = (result: any) => checks.push(result);
        const checkA = manager.onCheckForUpdate(duplicate);
        const checkB = manager.onCheckForUpdate(duplicate);
        assert.deepEqual(Object.keys(checkA), ['remove']);
        assert.equal(typeof checkA.remove, 'function');
        const checkResult = { hasUpdate: true, nativeExtra: 'retained' };
        first.check[0](checkResult);
        assert.equal(checks.length, 2);
        assert.ok(checks.every((result) => result === checkResult));
        checkA.remove();
        checkA.remove();
        one.unload();
        assert.strictEqual(
          two.probe.getUpdateManager(),
          manager,
          'a Page unload does not invalidate the global adapter',
        );
        const noUpdate = { hasUpdate: false, nativeExtra: 'also retained' };
        first.check[0](noUpdate);
        assert.equal(checks.length, 3, 'removing one duplicate subscription leaves the other, even after Page unload');
        assert.strictEqual(checks.at(-1), noUpdate);
        checkB.remove();
        first.check[0](checkResult);
        assert.equal(checks.length, 3);

        const readyEvents: string[] = [];
        let readyB: any;
        const readyA = manager.onUpdateReady(() => {
          readyEvents.push('a');
          readyB.remove();
        });
        readyB = manager.onUpdateReady(() => readyEvents.push('b'));
        first.ready[0]();
        assert.deepEqual(readyEvents, ['a'], 'a listener removed during dispatch is not invoked');
        readyA.remove();
        readyB.remove();
        first.ready[0]();
        assert.deepEqual(readyEvents, ['a']);
        let failures = 0;
        const failed = manager.onUpdateFailed(() => {
          failures++;
        });
        first.failed[0]();
        failed.remove();
        failed.remove();
        first.failed[0]();
        assert.equal(failures, 1);
        assert.equal(first.applications(), 0, 'check/ready/failed events never automatically apply an update');
        assert.deepEqual(
          [first.check.length, first.ready.length, first.failed.length],
          [1, 1, 1],
          'local removal cannot unregister nonexistent native off APIs',
        );

        current = second.native;
        const other = two.probe.getUpdateManager();
        assert.notStrictEqual(other, manager);
        assert.strictEqual(two.probe.getUpdateManager(), other);
        assert.deepEqual([second.check.length, second.ready.length, second.failed.length], [1, 1, 1]);
        let otherReady = 0;
        const otherSubscription = other.onUpdateReady(() => {
          otherReady++;
        });
        first.ready[0]();
        assert.equal(otherReady, 0, 'different native managers do not share observers');
        second.ready[0]();
        assert.equal(otherReady, 1);
        assert.equal(second.applications(), 0);
        otherSubscription.remove();
        current = first.native;
        assert.strictEqual(one.probe.getUpdateManager(), manager, 'returning to a native singleton reuses its adapter');
        manager.applyUpdate();
        assert.equal(first.applications(), 1);
        assert.equal(second.applications(), 0);
        other.applyUpdate();
        assert.equal(second.applications(), 1);
      },
    );

    await t.test('compiled operations reject or throw when native methods are missing', async (t) => {
      for (const wx of [
        undefined,
        {},
        { requestSubscribeMessage: true, requestPayment: true, getLaunchOptionsSync: true, getUpdateManager: true },
      ]) {
        const { probe, mount } = project(t, output, wx).open();
        await mount();
        await assert.rejects(
          probe.requestSubscribeMessage({ tmplIds: ['fixture'] }),
          /wx\.requestSubscribeMessage is unavailable/,
        );
        await assert.rejects(probe.requestPayment(paymentParameters), /wx\.requestPayment is unavailable/);
        assert.throws(() => probe.getLaunchOptionsSync(), /wx\.getLaunchOptionsSync is unavailable/);
        assert.throws(() => probe.getUpdateManager(), /wx\.getUpdateManager is unavailable/);
      }
      for (const missing of ['onCheckForUpdate', 'onUpdateReady', 'onUpdateFailed', 'applyUpdate']) {
        const incomplete = nativeManager();
        const native: any = { ...incomplete.native };
        delete native[missing];
        const { probe } = project(t, output, { getUpdateManager: () => native }).open();
        assert.throws(() => probe.getUpdateManager(), /required native methods/);
        assert.deepEqual([incomplete.check.length, incomplete.ready.length, incomplete.failed.length], [0, 0, 0]);
      }
      const { probe } = project(t, output, { getUpdateManager: () => null }).open();
      assert.throws(() => probe.getUpdateManager(), /required native methods/);
    });

    await t.test(
      'JSDOM renders the real app.js, survives share warnings, and never uses injected native or browser forwarding',
      async (t) => {
        const html = await readFile(join(webOutput, 'index.html'), 'utf8');
        const bundle = await readFile(join(webOutput, 'app.js'), 'utf8');
        const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
        const window: any = dom.window;
        t.after(() => {
          window.__RN_WEAPP__?.navigate('pages/empty/index');
          window.close();
        });
        const warnings: string[] = [];
        const errors: any[] = [];
        const nativeCalls: string[] = [];
        const browserCalls: string[] = [];
        const forbidden = (calls: string[], name: string) => () => {
          calls.push(name);
          throw new Error(`Unexpected Web ${name}`);
        };
        const probe: any = {
          events: [],
          timelineCalls: [],
          messagePromise: Promise.resolve({ title: 'later' }),
          timelinePromise: Promise.resolve({ query: 'later=1' }),
        };
        window.console.warn = (...args) => warnings.push(args.map(String).join(' '));
        window.console.error = (...args) => errors.push(args);
        window.addEventListener('error', (event) => errors.push(event.error ?? event.message));
        window.addEventListener('unhandledrejection', (event) => errors.push(event.reason));
        window.__WX_CAPABILITIES__ = probe;
        window.wx = Object.fromEntries(
          [
            'requestSubscribeMessage',
            'requestPayment',
            'getLaunchOptionsSync',
            'getUpdateManager',
            'showShareMenu',
            'updateShareMenu',
            'hideShareMenu',
            'shareAppMessage',
            'shareTimeline',
            'authorize',
            'openSetting',
            'downloadFile',
            'request',
          ].map((name) => [name, forbidden(nativeCalls, name)]),
        );
        window.open = forbidden(browserCalls, 'window.open');
        window.fetch = forbidden(browserCalls, 'fetch');
        Object.defineProperty(window.navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: forbidden(browserCalls, 'clipboard.writeText'),
            readText: forbidden(browserCalls, 'clipboard.readText'),
          },
        });
        Object.defineProperty(window.navigator, 'share', {
          configurable: true,
          value: forbidden(browserCalls, 'navigator.share'),
        });
        const q = (testID: string): any => {
          const node = window.document.querySelector(`[data-testid="${testID}"]`);
          assert.ok(node, `Missing Web ${testID}`);
          return node;
        };
        const clickAndWait = (testID: string, state: string) =>
          waitForDOM(
            window,
            () => q('state').textContent === state,
            () => q(testID).dispatchEvent(new window.MouseEvent('click', { bubbles: true })),
          );
        await waitForDOM(
          window,
          () => window.document.querySelector('[data-testid="state"]')?.textContent === '0:true:false:false',
          () => window.eval(bundle),
        );
        assert.ok(
          warnings.some((warning) =>
            /useShareMessage.*ignored.*Web preview.*no WeChat share menu or native forwarding/.test(warning),
          ),
        );
        assert.ok(warnings.some((warning) => /useShareTimeline.*ignored.*Web preview/.test(warning)));
        const initialWarnings = warnings.length;
        await clickAndWait('counter', '1:true:false:false');
        assert.equal(q('count').textContent, '1');
        assert.equal(warnings.length, initialWarnings, 'rerenders do not reinstall share effects');
        const button = q('share-button');
        assert.equal(button.tagName, 'BUTTON');
        assert.equal(button.getAttribute('data-weapp-open-type'), 'share');
        assert.equal(button.hasAttribute('open-type'), false);
        assert.match(button.title, /Web 预览不可用/);
        await clickAndWait('share-button', '2:true:false:false');
        button.dispatchEvent(new window.CustomEvent('share', { bubbles: true, detail: { from: 'button' } }));
        assert.equal(q('count').textContent, '2');
        await clickAndWait('toggle-a', '2:true:true:false');
        assert.ok(warnings.length > initialWarnings);
        await clickAndWait('toggle-a', '2:true:false:false');
        await clickAndWait('toggle-base', '2:false:false:false');
        await clickAndWait('toggle-base', '2:true:false:false');
        await assert.rejects(
          probe.requestSubscribeMessage({ tmplIds: ['fixture-only'] }),
          /wx\.requestSubscribeMessage is unavailable/,
        );
        await assert.rejects(
          probe.requestPayment({ ...paymentParameters, signType: 'RSA' }),
          /wx\.requestPayment is unavailable/,
        );
        assert.throws(() => probe.getLaunchOptionsSync(), /wx\.getLaunchOptionsSync is unavailable/);
        assert.throws(() => probe.getUpdateManager(), /wx\.getUpdateManager is unavailable/);
        await clickAndWait('counter', '3:true:false:false');
        assert.equal(q('count').textContent, '3', 'the app still renders after unsupported operations');
        assert.equal(Object.hasOwn(window.__RN_WEAPP__, 'onShareAppMessage'), false);
        assert.equal(Object.hasOwn(window.__RN_WEAPP__, 'onShareTimeline'), false);
        assert.deepEqual(probe.events, []);
        assert.deepEqual(probe.timelineCalls, []);
        assert.deepEqual(nativeCalls, [], 'even a complete injected wx cannot bypass the Web platform guard');
        assert.deepEqual(browserCalls, [], 'no popup, clipboard, fetch or OS forwarding substitutes');
        assert.deepEqual(errors, []);
      },
    );
  },
);

test(
  'compiled Expo Router propagates share configuration and PageContext through layouts and screens',
  { timeout: 30000 },
  async (t) => {
    const { build } = await fixture(t, {
      'App.tsx': appSource,
      'app/_layout.tsx': layoutSource,
      'app/index.tsx': "export { default } from '../App';",
    });
    const output = await build('router', { router: { appDir: './app' }, share: { message: true, timeline: true } });
    const { definition, page, probe, mount, unload, clickAndWait } = project(t, output, {}).open();
    assertShareDefinition(definition, true, true);
    assert.equal(page.weappShareHandlers, undefined);
    assertEmptyShareResult(page.onShareAppMessage({ from: 'menu' }));
    assertEmptyShareResult(page.onShareTimeline());
    await mount({ source: 'router-fixture' });
    const event = { from: 'button', target: { id: 'share-button', dataset: { route: 'index' } } };
    assertShareOwner(page, probe, 'base', event);
    assert.strictEqual(probe.events.at(-1), event);
    assert.equal(page.weappShareHandlers.message.size, 2, 'layout and screen hooks share the same owning Page');
    assert.equal(page.weappShareHandlers.timeline.size, 2);
    await clickAndWait('toggle-base', '0:false:false:false');
    assertShareOwner(page, probe, 'layout', event);
    await clickAndWait('layout-counter', '1', 'layout-count');
    assert.equal(assertShareOwner(page, probe, 'layout', event).timeline.query, 'layout=1');
    await clickAndWait('toggle-base', '0:true:false:false');
    assertShareOwner(page, probe, 'base', event);
    const tokens = [...page.weappShareHandlers.message.keys()];
    await clickAndWait('layout-counter', '2', 'layout-count');
    assertShareOwner(page, probe, 'base', event);
    assert.deepEqual(
      [...page.weappShareHandlers.message.keys()],
      tokens,
      'a layout rerender does not steal screen precedence',
    );
    await clickAndWait('counter', '1:true:false:false');
    assert.equal(assertShareOwner(page, probe, 'base', event).message.title, 'base-message-1');
    await clickAndWait('toggle-base', '1:false:false:false');
    assert.equal(assertShareOwner(page, probe, 'layout', event).message.title, 'layout-message-2');
    unload();
    assert.equal(page.weappShareHandlers.message.size, 0);
    assert.equal(page.weappShareHandlers.timeline.size, 0);
    assertEmptyShareResult(page.onShareAppMessage(event));
    assertEmptyShareResult(page.onShareTimeline());
  },
);
