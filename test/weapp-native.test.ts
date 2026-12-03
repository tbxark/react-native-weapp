import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { WeappNative } from '../src/wx.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = promisify(execFile);
const videoUrl = 'https://video-weapp-native.example.invalid/first.mp4';
const nextVideoUrl = 'https://video-weapp-native.example.invalid/second.mp4';
const webUrl = 'https://webview-weapp-native.example.invalid/private';
const nextWebUrl = 'https://webview-weapp-native.example.invalid/updated';
const markerUrl = 'https://map-weapp-native.example.invalid/marker.png';

const appSource = `
  import { useState } from 'react';
  import { View, Text, Pressable } from 'react-native';
  import { WeappNative } from 'react-native-weapp/wx';
  const probe = globalThis.__WEAPP_NATIVE_TEST__;
  const sharedMap = {
    id: 'map-native', longitude: 116.3, latitude: 39.9,
    markers: [{ id: 1, latitude: 39.9, longitude: 116.3, iconPath: ${JSON.stringify(markerUrl)} }],
  };
  export default function App() {
    const [version, setVersion] = useState(0);
    const [visible, setVisible] = useState(true);
    const [kind, setKind] = useState('map');
    const record = (host, name) => (event) => probe.events.push({ host, name, event, version });
    const mapEvents = (host) => ({ markertap: record(host, 'markertap'), regionchange: record(host, 'regionchange'), rendererror: record(host, 'rendererror') });
    const videoEvents = (host) => ({ play: record(host, 'play'), timeupdate: record(host, 'timeupdate'), progress: record(host, 'progress'), rendererror: record(host, 'rendererror') });
    const webEvents = (host) => ({ message: record(host, 'message'), load: record(host, 'load'), error: record(host, 'error') });
    const switchAttributes = kind === 'map' ? { id: 'switch-map', longitude: 1, latitude: 2, markers: [] }
      : kind === 'video' ? { id: 'switch-video', src: ${JSON.stringify(videoUrl)}, controls: true }
      : { src: ${JSON.stringify(webUrl)} };
    const switchEvents = kind === 'map' ? mapEvents('switch') : kind === 'video' ? videoEvents('switch') : webEvents('switch');
    let deep = <WeappNative type="map" testID="deep-map" attributes={{ id: 'deep-native', longitude: 3, latitude: 4, markers: [] }} events={mapEvents('deep')} />;
    for (let i = 0; i < 34; i++) deep = <View>{deep}</View>;
    return <View>
      {visible && <>
        <WeappNative type="map" testID="map-test" nativeID="ignored-native-id" attributes={sharedMap} events={mapEvents('map')}
          pointerEvents="box-only" style={{ width: 120, height: 80 }} onLayout={(event) => probe.layouts.push(event)} />
        <WeappNative type="video" testID="video-test" attributes={{ id: 'video-native', src: version ? ${JSON.stringify(nextVideoUrl)} : ${JSON.stringify(videoUrl)}, controls: !version, 'show-progress': false, 'picture-in-picture-mode': ['push', 'pop'] }} events={videoEvents('video')} />
        <WeappNative type="web-view" testID="web-test" attributes={{ src: version ? ${JSON.stringify(nextWebUrl)} : ${JSON.stringify(webUrl)} }} events={webEvents('web')} />
        <WeappNative type="map" testID="map-fallback" attributes={{ longitude: 0, latitude: 0, markers: [] }} events={{}} />
        <WeappNative type="video" nativeID="video-fallback" attributes={{ controls: false }} events={{}} />
        <WeappNative type={kind} testID="switchable" attributes={switchAttributes} events={switchEvents} />
        {deep}
      </>}
      <Pressable testID="update" onPress={() => {
        sharedMap.longitude = 117.7;
        sharedMap.markers[0].latitude = 40.1;
        sharedMap.markers.push({ id: 2, latitude: 40.2, longitude: 117.7, iconPath: '/second.png' });
        setVersion(1);
      }}><Text>Update</Text></Pressable>
      <Pressable testID="switch" onPress={() => setKind((value) => value === 'map' ? 'video' : 'web-view')}><Text>Switch</Text></Pressable>
      <Pressable testID="remove" onPress={() => setVisible(false)}><Text>Remove</Text></Pressable>
    </View>;
  }
`;

function nodes(tree: any[], instances?: Map<any, any>, entered = new Set<any>()): any[] {
  return tree.flatMap((node) => {
    const instance = node.segment && !entered.has(node.id) ? instances?.get(node.id) : undefined;
    const nested = instance ? nodes(instance.data.tree, instances, new Set([...entered, node.id])) : [];
    return [node, ...nodes(node.children ?? [], instances, entered), ...nested];
  });
}

// This is a data-bridge harness, not a simulation of actual WeChat hosts.
function loadProject(t: TestContext, output: string) {
  const modules = new Map<string, { exports: any }>();
  const probe: any = { events: [], layouts: [] };
  const patches: any[] = [];
  const instances = new Map<any, any>();
  let definition: any;
  let componentDefinition: any;
  let page: any;
  let syncing = false;
  let syncAgain = false;
  const wx = { onWindowResize() {}, offWindowResize() {} };

  function load(path: string): any {
    if (modules.has(path)) return modules.get(path)!.exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (id: string) => load(resolve(dirname(path), id)),
        Page: (value: any) => {
          definition = value;
        },
        Component: (value: any) => {
          componentDefinition = value;
        },
        console,
        wx,
        setTimeout,
        clearTimeout,
        queueMicrotask,
        __WEAPP_NATIVE_TEST__: probe,
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, 'components/rn-segment/index.js'));
  load(join(output, 'pages/index/index.js'));
  assert.ok(definition && componentDefinition, 'CLI output registers Page and segment Component');

  function apply(target: any, change: any) {
    for (const [path, value] of Object.entries(change)) {
      const parts = path.match(/[^.[\]]+/g)!;
      let parent = target.data;
      for (const part of parts.slice(0, -1)) parent = parent[part];
      parent[parts.at(-1)!] = structuredClone(value);
    }
  }
  function selectorQuery() {
    const selectors: string[] = [];
    return {
      select(selector: string) {
        selectors.push(selector);
        return this;
      },
      boundingClientRect() {
        return this;
      },
      exec(callback: any) {
        queueMicrotask(() => callback(selectors.map(() => ({ left: 0, top: 0, width: 120, height: 80 }))));
      },
    };
  }
  function createInstance(id: any) {
    const instance = {
      properties: { segment: id },
      data: { tree: [] },
      patches: [] as any[],
      createSelectorQuery: selectorQuery,
      setData(change: any, callback: any) {
        this.patches.push(structuredClone(change));
        apply(this, change);
        requestSync();
        if (callback) queueMicrotask(() => callback.call(this));
      },
      ...componentDefinition.methods,
    };
    instances.set(id, instance);
    componentDefinition.lifetimes.attached.call(instance);
    return instance;
  }
  function requestSync() {
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    do {
      syncAgain = false;
      const reachable = new Set<any>();
      const entered = new Set<any>();
      const walk = (tree: any[]) => {
        for (const node of tree) {
          walk(node.children ?? []);
          if (!node.segment) continue;
          reachable.add(node.id);
          const instance = instances.get(node.id) ?? createInstance(node.id);
          if (!entered.has(node.id)) {
            entered.add(node.id);
            walk(instance.data.tree);
          }
        }
      };
      walk(page.data.tree);
      for (const [id, instance] of [...instances]) {
        if (!reachable.has(id)) {
          componentDefinition.lifetimes.detached.call(instance);
          instances.delete(id);
        }
      }
    } while (syncAgain);
    syncing = false;
  }
  page = {
    ...definition,
    data: { tree: [] },
    createSelectorQuery: selectorQuery,
    setData(change: any, callback: any) {
      patches.push(structuredClone(change));
      apply(this, change);
      requestSync();
      if (callback) queueMicrotask(() => callback.call(this));
    },
  };
  page.onLoad({});
  t.after(() => {
    if (page.weappRoot) page.onUnload();
  });
  const find = (testID: string) => {
    const node = nodes(page.data.tree, instances).find((entry) => entry.testID === testID);
    assert.ok(node, `Missing ${testID}`);
    return node;
  };
  const ownerOf = (id: any) =>
    [...instances.values()].find((instance) => nodes(instance.data.tree).some((node) => node.id === id)) ?? page;
  let timeStamp = 0;
  const sendId = (owner: any, id: any, type: string, detail: any = {}, extra: any = {}) =>
    owner.onWeappEvent({
      type,
      detail,
      timeStamp: ++timeStamp,
      currentTarget: { dataset: { nodeId: String(id) } },
      ...extra,
    });
  const send = (testID: string, type: string, detail: any = {}, extra: any = {}) => {
    const node = find(testID);
    return sendId(ownerOf(node.id), node.id, type, detail, extra);
  };
  return { page, probe, patches, instances, find, ownerOf, send, sendId };
}

test('WeappNative validates host names, WXML keys and JSON attribute values', () => {
  const native = WeappNative as (props: any) => any;
  const valid = {
    type: 'map',
    attributes: {
      longitude: 116.3,
      latitude: 39.9,
      markers: [{ id: 1, latitude: 39.9, longitude: 116.3, iconPath: '/marker.png' }],
    },
    events: { markertap() {} },
  };
  const original = native(valid);
  assert.equal(original.type, 'map');
  valid.attributes.markers[0].latitude = 40.1;
  const updated = native(valid);
  assert.equal(original.props.attributes.markers[0].latitude, 39.9, 'host attributes are deep snapshots');
  assert.equal(updated.props.attributes.markers[0].latitude, 40.1);
  for (const props of [
    { ...valid, type: 'camera' },
    { ...valid, type: 'webView' },
    { ...valid, attributes: { ...valid.attributes, unknown: true } },
    { ...valid, attributes: { ...valid.attributes, markerTap: 1 } },
    { ...valid, events: { markerTap() {} } },
    { ...valid, events: { play() {} } },
    { type: 'video', attributes: { src: 'x', longitude: 1 }, events: {} },
    { type: 'video', attributes: { src: 'x' }, events: { onPlay() {} } },
    { type: 'video', attributes: { src: 'x' }, events: { markertap() {} } },
    { type: 'web-view', attributes: { src: 'x', source: 'x' }, events: {} },
    { type: 'web-view', attributes: { src: 'x' }, events: { onMessage() {} } },
    { type: 'video', children: 'unsupported' },
    { ...valid, attributes: { ...valid.attributes, [Symbol('hidden')]: 1 } },
    { ...valid, events: { [Symbol('hidden')]: () => {} } },
  ])
    assert.throws(() => native(props));

  const cycle: any = { id: 1 };
  cycle.self = cycle;
  for (const value of [() => {}, 1n, NaN, Infinity, -Infinity, cycle]) {
    assert.throws(() =>
      native({
        ...valid,
        attributes: {
          ...valid.attributes,
          markers: [
            {
              id: 1,
              latitude: 39.9,
              longitude: 116.3,
              iconPath: '/marker.png',
              callout: { content: value },
            },
          ],
        },
      }),
    );
  }
});

test(
  'CLI WeappNative integration covers WXML, bridge dispatch, updates and Web placeholders',
  { timeout: 30000 },
  async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-native-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await writeFile(join(cwd, 'App.tsx'), appSource);
    await writeFile(join(cwd, 'Empty.tsx'), 'export default function Empty() { return null; }');
    const config = join(cwd, 'weapp.config.mjs');
    await writeFile(
      config,
      'export default { pages: { "pages/index/index": "./App.tsx", "pages/empty/index": "./Empty.tsx" }, web: true };',
    );
    await run(process.execPath, [cli, config], { cwd });
    const output = join(cwd, 'dist-weapp');

    await t.test('literal WXML hosts and ID precedence are correct at all 16 depths', async () => {
      const wxml = await readFile(join(output, 'templates/node.wxml'), 'utf8');
      const templates = [...wxml.matchAll(/<template name="node(\d+)">([\s\S]*?)<\/template>/g)];
      assert.equal(templates.length, 16);
      const required = {
        map: { attributes: ['longitude', 'latitude', 'markers'], events: ['markertap', 'regionchange', 'rendererror'] },
        video: {
          attributes: ['src', 'controls', 'show-progress', 'picture-in-picture-mode'],
          events: ['play', 'timeupdate', 'progress', 'rendererror'],
        },
        'web-view': { attributes: ['src'], events: ['message', 'load', 'error'] },
      };
      for (const [depth, match] of templates.entries()) {
        assert.equal(Number(match[1]), depth);
        for (const [host, expected] of Object.entries(required)) {
          const tags = [...match[2].matchAll(new RegExp(`<${host}\\s[^>]*>`, 'g'))];
          assert.equal(tags.length, 1, `${host} at depth ${depth}`);
          const tag = tags[0][0];
          assert.ok(tag.includes(' data-node-id="{{node.id}}"'));
          for (const name of expected.attributes) {
            assert.ok(tag.includes(` ${name}="{{node.attributes['${name}']}}"`), `${host}.${name} at depth ${depth}`);
          }
          for (const name of expected.events)
            assert.ok(tag.includes(` bind${name}="onWeappEvent"`), `${host}.${name} at depth ${depth}`);
          if (host === 'map' || host === 'video') {
            const ids = [...tag.matchAll(/(?:^|\s)id="([^"]*)"/g)];
            assert.equal(ids.length, 1, `${host} must have exactly one id at depth ${depth}`);
            const expression = ids[0][1];
            assert.match(expression, /^\{\{[\s\S]+\}\}$/);
            const evaluate = (attributes: any) =>
              runInNewContext(`(${expression.slice(2, -2)})`, { node: { attributes, testID: 'fallback-id' } });
            assert.equal(evaluate({ id: 'native-id' }), 'native-id');
            assert.equal(evaluate({}), 'fallback-id');
          }
        }
      }
    });

    await t.test('Page and recursive segments forward raw native details and use fresh snapshots', async (t) => {
      const { page, probe, patches, instances, find, ownerOf, send, sendId } = loadProject(t, output);
      assert.ok(instances.size >= 2, 'deep host crosses recursive segment boundaries');
      const map = find('map-test');
      const video = find('video-test');
      const web = find('web-test');
      const deep = find('deep-map');
      const deepOwner = ownerOf(deep.id);
      assert.notEqual(deepOwner, page);
      assert.equal(map.type, 'map');
      assert.equal(video.type, 'video');
      assert.equal(web.type, 'web-view');
      assert.deepEqual(map.attributes, {
        id: 'map-native',
        longitude: 116.3,
        latitude: 39.9,
        markers: [{ id: 1, latitude: 39.9, longitude: 116.3, iconPath: markerUrl }],
      });
      assert.deepEqual(video.attributes, {
        id: 'video-native',
        src: videoUrl,
        controls: true,
        'show-progress': false,
        'picture-in-picture-mode': ['push', 'pop'],
      });
      assert.deepEqual(web.attributes, { src: webUrl });
      assert.equal(find('map-fallback').testID, 'map-fallback');
      assert.equal(find('video-fallback').testID, 'video-fallback');
      assert.match(map.style, /width:120px/);
      assert.match(map.cls, /rnw-box-only/);
      assert.match(map.cls, /rn-l\d+/);
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.ok(probe.layouts.some((event: any) => event.nativeEvent.layout.width === 120));

      for (const [testID, host, type, detail] of [
        ['map-test', 'map', 'markertap', { markerId: 1 }],
        ['map-test', 'map', 'rendererror', { errMsg: 'map renderer error' }],
        ['deep-map', 'deep', 'markertap', { markerId: 2 }],
        ['video-test', 'video', 'play', { currentTime: 0 }],
        ['video-test', 'video', 'timeupdate', { currentTime: 3.5, duration: 10 }],
        ['video-test', 'video', 'progress', { buffered: 50 }],
        ['video-test', 'video', 'rendererror', { errMsg: 'video renderer error' }],
        ['web-test', 'web', 'message', { data: [{ value: 'message' }] }],
        ['web-test', 'web', 'load', { src: webUrl }],
        ['web-test', 'web', 'error', { url: webUrl, fullUrl: `${webUrl}?fixture=1` }],
      ] as const) {
        const id = find(testID).id;
        const before = probe.events.length;
        send(testID, type, detail);
        assert.equal(probe.events.length, before + 1, `${host}.${type}`);
        const received = probe.events.at(-1);
        assert.equal(received.host, host);
        assert.equal(received.name, type);
        assert.equal(received.event.type, type);
        assert.equal(received.event.nativeEvent, detail, 'nativeEvent is the original detail object');
        assert.equal(received.event.target, String(id));
        assert.equal(received.event.currentTarget, String(id));
        assert.equal(typeof received.event.preventDefault, 'function');
        assert.equal(typeof received.event.persist, 'function');
      }
      for (const testID of ['map-test', 'deep-map']) {
        for (const [type, causedBy] of [
          ['begin', 'gesture'],
          ['end', 'update'],
        ] as const) {
          const detail = { centerLocation: { latitude: 39.9, longitude: 116.3 } };
          const before = probe.events.length;
          send(testID, type, detail, { causedBy });
          assert.equal(probe.events.length, before + 1);
          const { name, event } = probe.events.at(-1);
          assert.equal(name, 'regionchange');
          assert.equal(event.type, type);
          assert.equal(event.causedBy, causedBy);
          assert.equal(event.nativeEvent, detail);
        }
      }

      const firstPatch = structuredClone(patches[0]);
      send('update', 'tap');
      assert.deepEqual(patches[0], firstPatch, 'the original bridge snapshot cannot be mutated');
      assert.equal(find('map-test').attributes.longitude, 117.7);
      assert.deepEqual(find('map-test').attributes.markers, [
        { id: 1, latitude: 40.1, longitude: 116.3, iconPath: markerUrl },
        { id: 2, latitude: 40.2, longitude: 117.7, iconPath: '/second.png' },
      ]);
      assert.deepEqual(find('video-test').attributes, {
        id: 'video-native',
        src: nextVideoUrl,
        controls: false,
        'show-progress': false,
        'picture-in-picture-mode': ['push', 'pop'],
      });
      assert.deepEqual(find('web-test').attributes, { src: nextWebUrl });
      const updatedDetail = { markerId: 2 };
      send('map-test', 'markertap', updatedDetail);
      assert.equal(probe.events.at(-1).version, 1, 'event dispatch uses the current callback closure');
      assert.equal(probe.events.at(-1).event.nativeEvent, updatedDetail);

      const oldMap = find('switchable');
      assert.equal(oldMap.type, 'map');
      send('switchable', 'markertap', { markerId: 1 });
      send('switch', 'tap');
      const switchedVideo = find('switchable');
      assert.equal(switchedVideo.type, 'video');
      assert.notEqual(switchedVideo.id, oldMap.id);
      assert.deepEqual(switchedVideo.attributes, { id: 'switch-video', src: videoUrl, controls: true });
      let count = probe.events.length;
      sendId(page, oldMap.id, 'markertap', { markerId: 9 });
      assert.equal(probe.events.length, count, 'removed host IDs cannot reach old callbacks');
      send('switchable', 'play', { playing: true });
      assert.equal(probe.events.at(-1).name, 'play');
      send('switch', 'tap');
      const switchedWeb = find('switchable');
      assert.equal(switchedWeb.type, 'web-view');
      assert.notEqual(switchedWeb.id, switchedVideo.id);
      assert.deepEqual(switchedWeb.attributes, { src: webUrl });
      count = probe.events.length;
      sendId(page, switchedVideo.id, 'play', {});
      assert.equal(probe.events.length, count);
      send('switchable', 'message', { data: ['current'] });
      assert.equal(probe.events.at(-1).name, 'message');

      send('remove', 'tap');
      assert.equal(
        nodes(page.data.tree, instances).some((node) => node.testID === 'map-test'),
        false,
      );
      count = probe.events.length;
      sendId(page, map.id, 'markertap', { markerId: 3 });
      sendId(deepOwner, deep.id, 'markertap', { markerId: 3 });
      sendId(page, switchedWeb.id, 'message', { data: ['stale'] });
      assert.equal(probe.events.length, count, 'removed Page and segment callbacks stay silent');
      page.onUnload();
      sendId(page, video.id, 'play', {});
      sendId(deepOwner, deep.id, 'begin', {}, { causedBy: 'gesture' });
      assert.equal(probe.events.length, count, 'unloaded Page and detached segment callbacks stay silent');
    });

    await t.test('Web placeholders do not load or fabricate native events; video remains HTML media', async (t) => {
      const web = join(cwd, 'dist-web');
      const html = await readFile(join(web, 'index.html'), 'utf8');
      // No resources option: external scripts, frames, images and media are not loaded by JSDOM.
      const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://preview-weapp-native.example.invalid/' });
      const { window } = dom;
      t.after(() => {
        window.__RN_WEAPP__?.navigate('pages/empty/index');
        window.close();
      });
      const probe: any = { events: [], layouts: [] };
      const calls: string[] = [];
      Object.assign(window, {
        __WEAPP_NATIVE_TEST__: probe,
        fetch: () => {
          calls.push('fetch');
          throw new Error('Unexpected fetch');
        },
        open: () => {
          calls.push('open');
          throw new Error('Unexpected window.open');
        },
        WebSocket: function () {
          calls.push('WebSocket');
          throw new Error('Unexpected WebSocket');
        },
        EventSource: function () {
          calls.push('EventSource');
          throw new Error('Unexpected EventSource');
        },
      });
      window.XMLHttpRequest.prototype.open = function () {
        calls.push('XMLHttpRequest');
        throw new Error('Unexpected XMLHttpRequest');
      };
      Object.defineProperty(window.navigator, 'sendBeacon', {
        configurable: true,
        value: () => {
          calls.push('sendBeacon');
          return false;
        },
      });
      window.HTMLMediaElement.prototype.play = function () {
        calls.push('media.play');
        return Promise.reject(new Error('Unexpected play'));
      };
      window.HTMLMediaElement.prototype.load = function () {
        calls.push('media.load');
      };
      window.eval(await readFile(join(web, 'app.js'), 'utf8'));
      const q = (testID: string): any => {
        const element = window.document.querySelector(`[data-testid="${testID}"]`);
        assert.ok(element, `Missing ${testID}`);
        return element;
      };
      const checkPlaceholders = (ids = ['map-test', 'web-test', 'deep-map']) => {
        for (const id of ids) {
          const element = q(id);
          assert.notEqual(element.tagName, 'IFRAME');
          assert.equal(
            element.querySelector('iframe, video, audio, img, source, object, embed, script, link, style'),
            null,
          );
          for (const node of [element, ...element.querySelectorAll('*')]) {
            for (const name of ['src', 'srcset', 'href', 'data', 'poster'])
              assert.equal(node.hasAttribute(name), false, `${id} has no ${name}`);
            assert.doesNotMatch(node.getAttribute('style') ?? '', /url\s*\(/i);
          }
        }
        assert.equal(window.document.querySelector('iframe'), null);
        assert.deepEqual(calls, []);
      };
      checkPlaceholders();
      assert.equal(q('video-test').tagName, 'VIDEO');
      assert.equal(q('video-test').getAttribute('src'), videoUrl);
      assert.equal(q('video-test').controls, true);
      assert.deepEqual(probe.events, [], 'mount does not invent map, web-view or video events');
      for (const id of ['map-test', 'web-test', 'deep-map']) {
        for (const type of ['markertap', 'regionchange', 'begin', 'end', 'rendererror', 'message', 'load', 'error']) {
          q(id).dispatchEvent(new window.CustomEvent(type, { bubbles: true, detail: { forged: true } }));
        }
      }
      window.dispatchEvent(new window.MessageEvent('message', { data: 'forged' }));
      assert.deepEqual(probe.events, [], 'placeholder interaction cannot fabricate native callbacks');
      q('update').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      assert.equal(q('video-test').getAttribute('src'), nextVideoUrl);
      assert.equal(q('video-test').controls, false);
      checkPlaceholders();
      q('switch').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      assert.equal(q('switchable').tagName, 'VIDEO');
      q('switch').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      checkPlaceholders(['map-test', 'web-test', 'deep-map', 'switchable']);
      for (const type of ['message', 'load', 'error']) {
        q('switchable').dispatchEvent(new window.CustomEvent(type, { bubbles: true, detail: { forged: true } }));
      }
      assert.equal(window.document.querySelector('iframe'), null);
      assert.deepEqual(probe.events, []);
      assert.deepEqual(calls, []);
      // Only an explicitly dispatched HTML media event may produce a video callback.
      q('video-test').dispatchEvent(new window.Event('play'));
      assert.equal(probe.events.length, 1);
      assert.equal(probe.events[0].host, 'video');
      assert.equal(probe.events[0].name, 'play');
      const staleVideo = q('video-test');
      const staleWeb = q('web-test');
      q('remove').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      assert.equal(window.document.querySelector('[data-testid="web-test"]'), null);
      staleVideo.dispatchEvent(new window.Event('play', { bubbles: true }));
      staleWeb.dispatchEvent(new window.CustomEvent('message', { bubbles: true, detail: { forged: true } }));
      assert.equal(probe.events.length, 1);
      assert.deepEqual(calls, []);
    });
  },
);
