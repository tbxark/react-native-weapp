import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { Component, createElement, createRef, useState } from 'react';
import { Pressable, Text, View } from '../packages/components/src/components/primitives.js';
import { templateDepth } from '../packages/host-spec/src/host.js';
import { createPage } from '../packages/runtime/src/runtime/page.js';
import { Video, VideoFullscreenUpdate } from '../packages/shims/src/shims/expo-av.js';
import { useEvent, useEventListener } from '../packages/shims/src/shims/expo.js';
import * as ExpoVideo from '../packages/shims/src/shims/expo-video.js';
import { mountDom } from '../packages/web/src/web/web.js';

const h = createElement as any;
const uri = 'https://example.test/first.mp4';
const nextUri = 'https://example.test/second.mp4';
const metadata = { duration: 12.5, width: 640, height: 360 };
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

function allNodes(tree: any[]): any[] {
  return tree.flatMap((node) => [node, ...allNodes(node.children ?? [])]);
}

function fakeVideoWx() {
  const calls: any[][] = [];
  const contexts: any[][] = [];
  const context: any = Object.fromEntries(
    ['play', 'pause', 'seek', 'playbackRate', 'requestFullScreen', 'exitFullScreen'].map((method) => [
      method,
      (...args: any[]) => {
        calls.push([method, ...args]);
        // A synchronous command return is deliberately not an acknowledgment.
        return { errMsg: `${method}:ok` };
      },
    ]),
  );
  const native = {
    calls,
    contexts,
    context,
    platform: 'android',
    version: '2.12.0',
    api: {
      getAppBaseInfo: () => ({ SDKVersion: native.version, language: 'en' }),
      getDeviceInfo: () => ({ platform: native.platform }),
      getWindowInfo: () => ({
        windowWidth: 390,
        windowHeight: 844,
        screenHeight: 844,
        statusBarHeight: 47,
        safeArea: { top: 47, right: 390, bottom: 810, left: 0 },
      }),
      onWindowResize() {},
      offWindowResize() {},
      createVideoContext(...args: any[]) {
        contexts.push(args);
        assert.equal(args.length, 1, 'Page-owned video context receives only its id, never a Page or segment argument');
        return context;
      },
    } as any,
  };
  return native;
}

async function withGlobals(values: Record<string, any>, run: () => any) {
  const previous = new Map(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  try {
    return await run();
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as any)[key];
    }
  }
}

async function withPage(native: ReturnType<typeof fakeVideoWx>, Screen: any, run: (page: any) => any, active = true) {
  let page: any;
  await withGlobals(
    { wx: native.api, __RN_WEAPP_WEB__: false, getCurrentPages: () => (active ? [page] : [{}]) },
    async () => {
      page = {
        ...createPage(Screen),
        data: { tree: [] },
        setData(patch: any, callback?: () => void) {
          for (const [path, value] of Object.entries(patch)) {
            const keys = path.match(/[^.[\]]+/g)!;
            let target = this.data;
            for (const key of keys.slice(0, -1)) target = target[key];
            target[keys.at(-1)!] = structuredClone(value);
          }
          callback?.();
        },
      };
      try {
        page.onLoad({});
        await run(page);
      } finally {
        if (page.weappRoot) page.onUnload();
      }
    },
  );
}

function host(page: any, testID = 'video') {
  const node = allNodes(page.data.tree).find((node) => node.type === 'video' && node.testID === testID);
  assert.ok(node, 'a real video host must be serialized into the Page tree');
  return node;
}
function dispatch(page: any, type: string, detail: any = {}, id = host(page).id) {
  return page.onWeappEvent({ type, detail, currentTarget: { dataset: { nodeId: id } } });
}
function press(page: any, testID: string) {
  const node = allNodes(page.data.tree).find((node) => node.testID === testID);
  assert.ok(node);
  dispatch(page, 'tap', {}, node.id);
}
async function withSDK(
  native: ReturnType<typeof fakeVideoWx>,
  player: ReturnType<typeof ExpoVideo.createVideoPlayer>,
  run: (view: ExpoVideo.VideoView, page: any) => any,
  props: any = {},
) {
  const ref = createRef<ExpoVideo.VideoView>();
  try {
    await withPage(
      native,
      () => h(ExpoVideo.VideoView, { ...props, player, ref, testID: 'video' }),
      async (page) => {
        assert.ok(ref.current, 'imperative SDK methods must use a mounted React ref');
        await run(ref.current!, page);
      },
    );
  } finally {
    player.release();
  }
}
async function withAV(native: ReturnType<typeof fakeVideoWx>, run: (view: Video, page: any) => any, props: any = {}) {
  const ref = createRef<Video>();
  await withPage(
    native,
    () => h(Video, { source: uri, ...props, ref, testID: 'video' }),
    async (page) => {
      assert.ok(ref.current, 'imperative legacy methods must use a mounted React ref');
      await run(ref.current!, page);
    },
  );
}
async function assertPending(promise: Promise<any>) {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await turn();
  assert.equal(settled, false, 'only the matching real media event may acknowledge the operation');
}

class VideoBoundary extends Component<any, { error: any }> {
  state = { error: null as any };
  static getDerivedStateFromError(error: any) {
    return { error };
  }
  componentDidCatch(error: any) {
    this.props.onError(error);
  }
  render() {
    return this.state.error ? h('text', { testID: 'video-error' }, this.state.error.message) : this.props.children;
  }
}
async function expectMountError(
  t: any,
  native: ReturnType<typeof fakeVideoWx>,
  element: any,
  expected: RegExp,
  active = true,
) {
  const errors: any[] = [];
  const logs: any[] = [];
  const logger = t.mock.method(console, 'error', (error: any) => logs.push(error));
  try {
    await withPage(
      native,
      () => h(VideoBoundary, { onError: (error: any) => errors.push(error) }, element),
      () => {
        assert.equal(errors.length, 1);
        assert.match(errors[0].message, expected);
        assert.deepEqual(logs, errors, 'the expected boundary error is the only logged error');
        assert.equal(native.contexts.length, 0);
        assert.deepEqual([...native.calls], []);
      },
      active,
    );
  } finally {
    logger.mock.restore();
  }
}

// Replay obsolete host closures without bypassing normal Page or DOM dispatch.
function callbacks(player: any) {
  return { ...player.binding.node.props.events };
}

function webHarness(dom: JSDOM) {
  const state = {
    currentTime: 0,
    duration: 12.5,
    paused: true,
    rate: 1,
    muted: false,
    playError: undefined as any,
    playResult: undefined as Promise<void> | undefined,
  };
  const calls: any[][] = [];
  const proto = dom.window.HTMLMediaElement.prototype;
  for (const [key, get, set] of [
    ['duration', () => state.duration, undefined],
    [
      'currentTime',
      () => state.currentTime,
      (value: number) => {
        calls.push(['seek', value]);
        state.currentTime = value;
      },
    ],
    ['paused', () => state.paused, undefined],
    [
      'playbackRate',
      () => state.rate,
      (value: number) => {
        calls.push(['playbackRate', value]);
        state.rate = value;
      },
    ],
    [
      'muted',
      () => state.muted,
      (value: boolean) => {
        state.muted = value;
      },
    ],
    ['readyState', () => 1, undefined],
  ] as const)
    Object.defineProperty(proto, key, { configurable: true, get, ...(set && { set }) });
  Object.defineProperties(dom.window.HTMLVideoElement.prototype, {
    videoWidth: { configurable: true, get: () => 640 },
    videoHeight: { configurable: true, get: () => 360 },
  });
  proto.play = function () {
    calls.push(['play']);
    return state.playError ? Promise.reject(state.playError) : (state.playResult ?? Promise.resolve());
  };
  proto.pause = function () {
    calls.push(['pause']);
  };
  proto.load = function () {
    calls.push(['load']);
  };
  const emit = (el: any, type: string) => {
    if (type === 'play') state.paused = false;
    if (type === 'pause' || type === 'ended') state.paused = true;
    el.dispatchEvent(new dom.window.Event(type, { bubbles: false }));
  };
  return { state, calls, emit };
}
async function withWeb(run: (dom: JSDOM, media: ReturnType<typeof webHarness>) => any) {
  const dom = new JSDOM('<main></main>', { url: 'https://example.test/' });
  const media = webHarness(dom);
  const wxCalls: string[] = [];
  const native = fakeVideoWx();
  const wx = Object.fromEntries(
    Object.entries(native.api).map(([name, method]) => [
      name,
      (...args: any[]) => {
        wxCalls.push(name);
        return (method as any)(...args);
      },
    ]),
  );
  try {
    await withGlobals({ __RN_WEAPP_WEB__: true, wx }, async () => {
      await run(dom, media);
      assert.deepEqual(wxCalls, [], 'HTML playback must inject zero wx calls');
    });
  } finally {
    dom.window.close();
  }
}

test('SDK58 creation accepts resolved URIs but fails closed for numeric, DRM, headers and caching sources', async () => {
  const native = fakeVideoWx();
  await withGlobals({ wx: native.api, __RN_WEAPP_WEB__: false }, async () => {
    for (const source of [
      null,
      uri,
      { uri },
      { localUri: 'wxfile://tmp/video.mp4', uri },
      { uri, useCaching: false, contentType: 'auto' },
    ]) {
      const player = ExpoVideo.createVideoPlayer(source);
      assert.equal(player.status, source === null ? 'idle' : 'loading');
      assert.equal(player.playing, false);
      assert.equal(player.currentTime, 0);
      assert.equal(player.bufferedPosition, -1);
      player.release();
      player.release();
      assert.throws(() => player.play(), /released/);
    }
    for (const source of [
      7,
      '',
      {},
      [],
      { uri, headers: {} },
      { uri, drm: {} },
      { uri, useCaching: true },
      { uri, contentType: 'hls' },
      { uri, assetId: 'native-asset' },
    ]) {
      assert.throws(() => ExpoVideo.createVideoPlayer(source), /resolved URI|no equivalent/);
    }
    assert.throws(() => ExpoVideo.createVideoPlayer(uri, { preferredForwardBufferDuration: 5 }), /builder options/);
    assert.deepEqual(native.contexts, []);
    assert.deepEqual([...native.calls], []);
  });
});

test('SDK unsupported native policies, track arrays, volume, rates, cache and PiP never fabricate support', async () => {
  await withGlobals({ __RN_WEAPP_WEB__: false }, async () => {
    const player = ExpoVideo.createVideoPlayer(uri) as any;
    try {
      for (const name of [
        'preservesPitch',
        'audioMixingMode',
        'staysActiveInBackground',
        'showNowPlayingNotification',
        'allowsExternalPlayback',
        'keepScreenOnWhilePlaying',
        'audioTrack',
        'subtitleTrack',
        'videoTrack',
        'availableAudioTracks',
        'availableSubtitleTracks',
        'availableVideoTracks',
        'bufferOptions',
        'seekTolerance',
        'scrubbingModeOptions',
        'isLive',
        'currentLiveTimestamp',
        'currentOffsetFromLive',
        'targetOffsetFromLive',
        'isExternalPlaybackActive',
      ]) {
        assert.throws(() => player[name], /no equivalent/);
        assert.throws(() => {
          player[name] = false;
        }, /no equivalent/);
      }
      for (const name of [
        'sourceLoad',
        'playbackRateChange',
        'audioTrackChange',
        'subtitleTrackChange',
        'videoTrackChange',
      ])
        assert.throws(() => player.addListener(name, () => {}), /unavailable/);
      assert.throws(() => {
        player.volume = 0.5;
      }, /volume/);
      assert.equal(player.volume, 1);
      for (const rate of [0.7, 1.1, 1.75])
        assert.throws(() => {
          player.playbackRate = rate;
        }, /wx supports only/);
      for (const value of [NaN, Infinity, -1, '1']) {
        assert.throws(() => {
          player.currentTime = value;
        }, TypeError);
        assert.throws(() => {
          player.timeUpdateEventInterval = value;
        }, TypeError);
      }
      for (const source of [{ uri, drm: {} }, 1]) {
        assert.throws(() => player.replace(source), /no equivalent|resolved URI/);
        assert.equal(player.source, uri, 'invalid replacements must preserve the current source');
        await assert.rejects(player.replaceAsync(source), /no equivalent|resolved URI/);
      }
      await assert.rejects(player.generateThumbnailsAsync([0]), /unsupported/);
      await assert.rejects(ExpoVideo.clearVideoCacheAsync(), /unsupported/);
      await assert.rejects(ExpoVideo.setVideoCacheSizeAsync(), /unsupported/);
      assert.throws(() => ExpoVideo.getCurrentVideoCacheSize(), /unsupported/);
      assert.throws(() => ExpoVideo.VideoAirPlayButton(), /unsupported/);
      assert.equal(ExpoVideo.isPictureInPictureSupported(), false);
    } finally {
      player.release();
    }
  });
});

test('video SDK 2.12 metadata and seek use actual legacy system info when modern APIs are absent', async () => {
  const native = fakeVideoWx();
  delete native.api.getAppBaseInfo;
  delete native.api.getDeviceInfo;
  native.api.getSystemInfoSync = () => ({ SDKVersion: '2.12.0', platform: 'ios' });
  await withAV(native, async (view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    const seek = view.setPositionAsync(2000);
    dispatch(page, 'seekcomplete', { position: 2.375 });
    assert.equal((await seek).positionMillis, 2375);
  });
});

test('SDK queued setup commands wait for actual metadata; only native play establishes playing and readyToPlay', async () => {
  const native = fakeVideoWx();
  const player = ExpoVideo.createVideoPlayer(uri);
  const statuses: any[] = [];
  const playing: any[] = [];
  const times: any[] = [];
  player.addListener('statusChange', (event) => statuses.push(event));
  player.addListener('playingChange', (event) => playing.push(event));
  player.addListener('timeUpdate', (event) => times.push(event));
  player.loop = true;
  player.muted = true;
  player.playbackRate = 1.5;
  player.currentTime = 2.25;
  player.play();
  await withSDK(native, player, async (_view, page) => {
    const node = host(page);
    assert.equal((player as any).binding.node.root.owners.get(node.id), 0);
    assert.deepEqual(node.attributes, {
      id: node.attributes.id,
      src: uri,
      controls: true,
      autoplay: false,
      loop: true,
      muted: true,
      'object-fit': 'contain',
      'show-fullscreen-btn': true,
      'enable-system-pip': false,
      'show-background-playback-button': false,
      'show-casting-button': false,
    });
    assert.deepEqual([...native.calls], []);
    dispatch(page, 'loadedmetadata', metadata);
    assert.deepEqual(native.contexts, [[node.attributes.id]]);
    assert.deepEqual(native.calls, [['playbackRate', 1.5], ['seek', 2.25], ['play']]);
    assert.equal(player.duration, 12.5, 'SDK duration is in seconds');
    assert.equal(player.playing, false);
    assert.equal(player.status, 'loading', 'metadata is not a decoded-frame or readyToPlay acknowledgment');
    assert.deepEqual(statuses, []);
    assert.deepEqual(playing, []);
    dispatch(page, 'play');
    assert.equal(player.playing, true);
    assert.equal(player.status, 'readyToPlay');
    assert.deepEqual(playing, [{ isPlaying: true, oldIsPlaying: false }]);
    dispatch(page, 'timeupdate', { currentTime: 3.125, duration: 12.5 });
    assert.equal(player.currentTime, 3.125);
    assert.equal(player.timeUpdateEventInterval, 0);
    assert.deepEqual(times, [], 'the default interval disables public timeUpdate, not position updates');
    player.pause();
    assert.equal(player.playing, true, 'pause command return is not a pause event');
    dispatch(page, 'pause');
    assert.equal(player.playing, false);
    dispatch(page, 'waiting');
    assert.equal(player.status, 'loading');
  });
});

test('SDK subscriptions support only observable events and removal does not disable internal host updates', async () => {
  const native = fakeVideoWx();
  const player = ExpoVideo.createVideoPlayer(uri);
  const events: any[] = [];
  const removed: any[] = [];
  const subscription = player.addListener('playingChange', (event) => removed.push(event));
  subscription.remove();
  subscription.remove();
  for (const name of ['statusChange', 'playingChange', 'timeUpdate', 'playToEnd', 'sourceChange', 'mutedChange'])
    player.addListener(name, (event) => events.push([name, event]));
  await withSDK(native, player, async (_view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    dispatch(page, 'play');
    player.timeUpdateEventInterval = 0.25;
    dispatch(page, 'timeupdate', { currentTime: 1.25 });
    assert.ok(
      events.some(
        ([name, value]) =>
          name === 'timeUpdate' &&
          value.currentTime === 1.25 &&
          value.bufferedPosition === -1 &&
          value.currentLiveTimestamp === null &&
          value.currentOffsetFromLive === null,
      ),
    );
    player.muted = true;
    player.muted = true;
    assert.deepEqual(
      events.filter(([name]) => name === 'mutedChange'),
      [['mutedChange', { muted: true, oldMuted: false }]],
    );
    dispatch(page, 'ended');
    assert.equal(player.playing, false);
    assert.equal(events.filter(([name]) => name === 'playToEnd').length, 1);
    player.replace(nextUri);
    await turn();
    assert.deepEqual(
      events.filter(([name]) => name === 'sourceChange'),
      [['sourceChange', { source: nextUri, oldSource: uri }]],
    );
    player.removeAllListeners('timeUpdate');
    player.removeAllListeners();
    const count = events.length;
    dispatch(page, 'loadedmetadata', metadata);
    dispatch(page, 'play');
    dispatch(page, 'timeupdate', { currentTime: 4 });
    player.muted = false;
    assert.equal(player.playing, true);
    assert.equal(player.currentTime, 4);
    assert.equal(events.length, count);
    assert.deepEqual(removed, []);
  });
});

test('useVideoPlayer runs setup once, preserves the player across rerenders and releases it on hook cleanup', async () => {
  const native = fakeVideoWx();
  let player: any;
  let setups = 0;
  function Screen() {
    const [count, setCount] = useState(0);
    const current = ExpoVideo.useVideoPlayer(uri, (value) => {
      setups++;
      player = value;
      value.play();
    });
    assert.equal(current, player);
    return h(
      View,
      null,
      h(ExpoVideo.VideoView, { player: current, testID: 'video' }),
      h(Pressable, { testID: 'rerender', onPress: () => setCount((value) => value + 1) }, h(Text, null, count)),
    );
  }
  await withPage(native, Screen, async (page) => {
    await turn();
    assert.equal(setups, 1);
    assert.deepEqual([...native.calls], []);
    dispatch(page, 'loadedmetadata', metadata);
    assert.deepEqual(native.calls, [['play']]);
    assert.equal(player.playing, false);
    dispatch(page, 'play');
    assert.equal(player.playing, true);
    press(page, 'rerender');
    assert.equal(setups, 1);
    assert.equal(player.source, uri);
    assert.equal(player.playing, true, 'unrelated React rerenders cannot reload or pause the hook player');
    page.onUnload();
    await turn();
    assert.throws(() => player.play(), /released/);
    assert.ok(native.calls.some(([method]) => method === 'pause'));
  });
});

test('useVideoPlayer releases a constructed player when setup throws', async (t) => {
  const native = fakeVideoWx();
  const failure = new Error('setup failure');
  const players: any[] = [];
  function Broken() {
    ExpoVideo.useVideoPlayer(uri, (player) => {
      players.push(player);
      throw failure;
    });
    return null;
  }
  await expectMountError(t, native, h(Broken), /setup failure/);
  assert.ok(players.length > 0);
  for (const player of players) assert.throws(() => player.play(), /released/);
});

test('native SDK seek result uses Android milliseconds and iOS seconds, never the requested position', async () => {
  for (const [platform, position] of [
    ['android', 3375],
    ['ios', 3.375],
  ] as const) {
    const native = fakeVideoWx();
    native.platform = platform;
    const player = ExpoVideo.createVideoPlayer(uri);
    await withSDK(native, player, async (_view, page) => {
      dispatch(page, 'loadedmetadata', metadata);
      player.currentTime = 3;
      assert.deepEqual(native.calls, [['seek', 3]]);
      assert.equal(player.currentTime, 0, 'seek command cannot invent the acknowledged position');
      dispatch(page, 'seekcomplete', { position });
      assert.equal(player.currentTime, 3.375);
      player.seekBy(-1.125);
      assert.deepEqual(native.calls.at(-1), ['seek', 2.25]);
      player.replay();
      assert.deepEqual(native.calls.slice(-2), [['seek', 0], ['play']]);
      assert.equal(player.playing, false);
    });
  }
});

test('SDK fullscreen ref promises wait for matching fullscreen events, and PiP methods reject', async () => {
  const native = fakeVideoWx();
  const player = ExpoVideo.createVideoPlayer(uri);
  const events: string[] = [];
  await withSDK(
    native,
    player,
    async (view, page) => {
      await assert.rejects(view.enterFullscreen(), /metadata/);
      dispatch(page, 'loadedmetadata', metadata);
      const entering = view.enterFullscreen();
      assert.deepEqual(native.calls, [['requestFullScreen', {}]]);
      assert.deepEqual(events, []);
      await assertPending(entering);
      await assert.rejects(view.exitFullscreen(), /pending/);
      dispatch(page, 'fullscreenchange', { fullScreen: false });
      await assertPending(entering);
      dispatch(page, 'fullscreenchange', { fullScreen: true });
      await entering;
      const exiting = view.exitFullscreen();
      await assertPending(exiting);
      dispatch(page, 'fullscreenchange', { fullScreen: false });
      await exiting;
      assert.deepEqual(events, ['exit', 'enter', 'exit']);
      await assert.rejects(view.startPictureInPicture(), /PiP is not equivalent/);
      await assert.rejects(view.stopPictureInPicture(), /PiP is not equivalent/);
    },
    { onFullscreenEnter: () => events.push('enter'), onFullscreenExit: () => events.push('exit') },
  );
});

test('legacy AV status uses milliseconds and play/pause/seek/stop promises wait for real matching events', async () => {
  const native = fakeVideoWx();
  const updates: any[] = [];
  await withAV(
    native,
    async (view, page) => {
      assert.deepEqual(await view.getStatusAsync(), { isLoaded: false });
      await assert.rejects(view.playAsync(), /loaded video/);
      dispatch(page, 'loadedmetadata', metadata);
      const loaded = await view.getStatusAsync();
      assert.equal(loaded.durationMillis, 12500);
      assert.equal(loaded.isPlaying, false);
      assert.equal(loaded.isBuffering, true);
      const playing = view.playAsync();
      await assertPending(playing);
      dispatch(page, 'timeupdate', { currentTime: 1.25, duration: 12.5 });
      await assertPending(playing);
      dispatch(page, 'play');
      assert.equal((await playing).isPlaying, true);
      const paused = view.pauseAsync();
      await assertPending(paused);
      dispatch(page, 'pause');
      assert.equal((await paused).isPlaying, false);
      const seeking = view.setPositionAsync(2250);
      assert.deepEqual(native.calls.at(-1), ['seek', 2.25]);
      await assertPending(seeking);
      dispatch(page, 'seekcomplete', { position: 2375 });
      assert.equal((await seeking).positionMillis, 2375);
      const from = view.playFromPositionAsync(3000);
      await assertPending(from);
      dispatch(page, 'seekcomplete', { position: 3125 });
      await turn();
      assert.deepEqual(native.calls.at(-1), ['play']);
      await assertPending(from);
      dispatch(page, 'play');
      const fromStatus = await from;
      assert.equal(fromStatus.positionMillis, 3125);
      assert.equal(fromStatus.shouldPlay, true);
      const stopped = view.stopAsync();
      assert.deepEqual(native.calls.at(-1), ['seek', 0]);
      await assertPending(stopped);
      dispatch(page, 'seekcomplete', { position: 0 });
      await turn();
      assert.deepEqual(native.calls.at(-1), ['pause']);
      await assertPending(stopped);
      dispatch(page, 'pause');
      assert.equal((await stopped).positionMillis, 0);
      dispatch(page, 'ended');
      assert.ok(updates.some((status) => status.didJustFinish === true));
      assert.equal((await view.getStatusAsync()).didJustFinish, false);
      assert.equal(host(page).attributes.controls, false);
    },
    { onPlaybackStatusUpdate: (status: any) => updates.push(status) },
  );
});

test('legacy async seek converts iOS seconds and rejects unknown platforms or malformed acknowledged positions', async () => {
  for (const [platform, position, expected] of [
    ['ios', 2.375, 2375],
    ['android', 2375, 2375],
    ['devtools', 2375, null],
    ['android', NaN, null],
    ['ios', -1, null],
  ] as const) {
    const native = fakeVideoWx();
    native.platform = platform;
    await withAV(native, async (view, page) => {
      dispatch(page, 'loadedmetadata', metadata);
      const seeking = view.setPositionAsync(2000);
      const rejected = expected === null ? assert.rejects(seeking, /known iOS or Android|valid position/) : undefined;
      await assertPending(seeking);
      dispatch(page, 'seekcomplete', { position });
      if (rejected) await rejected;
      else assert.equal((await seeking).positionMillis, expected);
    });
  }
});

test('legacy setStatus validates every option before mute, loop, rate, seek or play side effects', async () => {
  const native = fakeVideoWx();
  await withAV(native, async (view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    const before = await view.getStatusAsync();
    for (const invalid of [
      { volume: 0.5 },
      { rate: 1.1 },
      { shouldCorrectPitch: true },
      { positionMillis: NaN },
      { progressUpdateIntervalMillis: -1 },
      { shouldPlay: 'yes' },
      { audioPan: 0.5 },
      { mystery: true },
    ]) {
      const count = native.calls.length;
      await assert.rejects(view.setStatusAsync({ isMuted: true, isLooping: true, shouldPlay: true, ...invalid }));
      assert.equal(
        native.calls.length,
        count,
        'invalid trailing options cannot leave earlier operational mutations applied',
      );
      const status = await view.getStatusAsync();
      assert.equal(status.isMuted, before.isMuted);
      assert.equal(status.isLooping, before.isLooping);
      assert.equal(status.shouldPlay, before.shouldPlay);
      assert.equal(host(page).attributes.muted, false);
      assert.equal(host(page).attributes.loop, false);
    }
    for (const operation of [
      () => view.setRateAsync(1, true),
      () => view.setRateAsync(1, false, 'high'),
      () => view.setVolumeAsync(1, 0),
      () => view.setPositionAsync(1000, {}),
      () => view.playFromPositionAsync(1000, {}),
      () => view.replayAsync({ positionMillis: 1000 }),
    ])
      await assert.rejects(operation());
    assert.throws(() => view.setNativeProps(), /unsupported/);
    const updated = await view.setStatusAsync({
      isMuted: true,
      isLooping: true,
      rate: 1.5,
      volume: 1,
      shouldCorrectPitch: false,
      progressUpdateIntervalMillis: 0,
    });
    const deadline = Date.now() + 2000;
    while ((!host(page).attributes.muted || !host(page).attributes.loop) && Date.now() < deadline)
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(updated.isMuted, true);
    assert.equal(updated.isLooping, true);
    assert.equal(updated.rate, 1.5);
    assert.deepEqual(native.calls, [['playbackRate', 1.5]]);
    assert.equal(host(page).attributes.muted, true);
    assert.equal(host(page).attributes.loop, true);
  });
});

test('legacy fullscreen reports DID only and resolves ref promises from actual fullscreen events', async () => {
  const native = fakeVideoWx();
  const events: any[] = [];
  await withAV(
    native,
    async (view, page) => {
      dispatch(page, 'loadedmetadata', metadata);
      const presenting = view.presentFullscreenPlayer();
      await assertPending(presenting);
      assert.deepEqual([...events], [], 'command issuance cannot fabricate PLAYER_WILL_PRESENT');
      dispatch(page, 'fullscreenchange', { fullScreen: true });
      assert.equal((await presenting).isLoaded, true);
      const dismissing = view.dismissFullscreenPlayer();
      await assertPending(dismissing);
      assert.deepEqual(
        events.map((event) => event.fullscreenUpdate),
        [VideoFullscreenUpdate.PLAYER_DID_PRESENT],
      );
      dispatch(page, 'fullscreenchange', { fullScreen: false });
      await dismissing;
      assert.deepEqual(
        events.map((event) => event.fullscreenUpdate),
        [VideoFullscreenUpdate.PLAYER_DID_PRESENT, VideoFullscreenUpdate.PLAYER_DID_DISMISS],
      );
    },
    { onFullscreenUpdate: (event: any) => events.push(event) },
  );
});

test('legacy loadAsync accepts resolved URI defaults and waits for metadata, not a fabricated first frame', async () => {
  const native = fakeVideoWx();
  const lifecycle: any[] = [];
  await withAV(
    native,
    async (view, page) => {
      await assert.rejects(view.loadAsync(uri, {}, 'true' as any), TypeError);
      await assert.rejects(view.loadAsync(null), /nonempty source/);
      await assert.rejects(view.loadAsync({ uri, headers: {} }, {}, false), /no equivalent/);
      await assert.rejects(view.loadAsync(uri, { isMuted: true, rate: 1.1 }, false), /unsupported wx/);
      assert.deepEqual([...native.calls], []);
      const loading = view.loadAsync(uri, { shouldPlay: true, isMuted: true });
      await turn();
      assert.equal(host(page).attributes.src, uri);
      assert.deepEqual([...native.calls], []);
      await assertPending(loading);
      dispatch(page, 'loadedmetadata', metadata);
      const status = await loading;
      assert.equal(status.durationMillis, 12500);
      assert.equal(status.isPlaying, false);
      assert.equal(status.isBuffering, true);
      assert.equal(status.shouldPlay, true);
      assert.deepEqual(native.calls, [['play']]);
      assert.equal(lifecycle.filter(([type]) => type === 'load').length, 1);
      dispatch(page, 'play');
      assert.equal((await view.getStatusAsync()).isPlaying, true);
      await assert.rejects(view.loadAsync(nextUri, {}, false), /unload/);
      assert.deepEqual(await view.unloadAsync(), { isLoaded: false });
    },
    {
      source: null,
      onLoadStart: () => lifecycle.push(['start']),
      onLoad: (status: any) => lifecycle.push(['load', status]),
    },
  );
});

test('native error detail identity rejects pending legacy commands and preserves the honest unloaded error status', async () => {
  const native = fakeVideoWx();
  const errors: any[] = [];
  await withAV(
    native,
    async (view, page) => {
      dispatch(page, 'loadedmetadata', metadata);
      const failure = { errMsg: 'video decoder failed', errno: 1001 };
      const rejected = assert.rejects(view.playAsync(), (error) => error === failure);
      dispatch(page, 'error', failure);
      await rejected;
      assert.deepEqual(await view.getStatusAsync(), { isLoaded: false, error: failure.errMsg });
      assert.deepEqual(errors, [failure.errMsg]);
    },
    { onError: (error: any) => errors.push(error) },
  );
});

test('native thrown commands reject with identity; queued SDK play failures become error, not readyToPlay', async () => {
  const failure = new Error('native play threw');
  const native = fakeVideoWx();
  native.context.play = () => {
    throw failure;
  };
  await withAV(native, async (view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    await assert.rejects(view.playAsync(), (error) => error === failure);
    assert.equal((await view.getStatusAsync()).isPlaying, false);
  });
  const player = ExpoVideo.createVideoPlayer(uri);
  const errors: any[] = [];
  player.addListener('statusChange', (event) => errors.push(event));
  player.play();
  await withSDK(native, player, async (_view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    assert.equal(player.status, 'error');
    assert.equal(player.playing, false);
    assert.deepEqual(errors, [{ status: 'error', oldStatus: 'loading', error: { message: failure.message } }]);
    assert.equal((player as any).error, failure);
  });
});

test('legacy pending load is cancelled by unload, prop source replacement or unmount, not resolved by stale metadata', async () => {
  for (const action of ['unload', 'replace', 'unmount']) {
    const native = fakeVideoWx();
    const ref = createRef<Video>();
    const loads: any[] = [];
    function Screen() {
      const [source, setSource] = useState<any>(null);
      return h(
        View,
        null,
        h(Video, { ref, source, testID: 'video', onLoad: (status: any) => loads.push(status) }),
        h(Pressable, { testID: 'replace', onPress: () => setSource(nextUri) }),
      );
    }
    await withPage(native, Screen, async (page) => {
      const view = ref.current!;
      const loading = view.loadAsync(uri, {}, false);
      const rejected = assert.rejects(loading, /replaced|unmounted|released/);
      await turn();
      const old = host(page);
      const stale = callbacks((view as any).player);
      if (action === 'unload') await view.unloadAsync();
      else if (action === 'replace') press(page, 'replace');
      else page.onUnload();
      await rejected;
      await turn();
      dispatch(page, 'loadedmetadata', metadata, old.id);
      stale.loadedmetadata({ detail: metadata });
      assert.deepEqual(loads, [], 'stale metadata cannot call onLoad for a newer source or a closed view');
      if (action === 'replace') {
        dispatch(page, 'loadedmetadata', { ...metadata, duration: 6 });
        assert.equal((await view.getStatusAsync()).durationMillis, 6000);
      }
    });
  }
});

test('legacy pending native operations reject on unload or Page unmount and ignore old host callbacks', async () => {
  for (const action of ['unload', 'unmount'])
    for (const operation of ['play', 'seek', 'fullscreen']) {
      const native = fakeVideoWx();
      const updates: any[] = [];
      await withAV(
        native,
        async (view, page) => {
          dispatch(page, 'loadedmetadata', metadata);
          const old = host(page);
          const stale = callbacks((view as any).player);
          const pending =
            operation === 'play'
              ? view.playAsync()
              : operation === 'seek'
                ? view.setPositionAsync(2000)
                : view.presentFullscreenPlayer();
          const rejected = assert.rejects(pending, /replaced|unmounted|released/);
          await assertPending(pending);
          if (action === 'unload') await view.unloadAsync();
          else page.onUnload();
          await rejected;
          await turn();
          const count = updates.length;
          dispatch(page, 'play', {}, old.id);
          stale.play({ detail: {} });
          stale.seekcomplete({ detail: { position: 2000 } });
          stale.fullscreenchange({ detail: { fullScreen: true } });
          assert.equal(updates.length, count);
          if (action === 'unload') assert.deepEqual(await view.getStatusAsync(), { isLoaded: false });
          else await assert.rejects(view.getStatusAsync(), /released/);
        },
        { onPlaybackStatusUpdate: (status: any) => updates.push(status) },
      );
    }
});

test('SDK replace/release/unmount cancels pending fullscreen and stale revision callbacks cannot mutate replacement state', async () => {
  for (const action of ['replace', 'release', 'unmount']) {
    const native = fakeVideoWx();
    const player = ExpoVideo.createVideoPlayer(uri);
    const fullscreens: any[] = [];
    await withSDK(
      native,
      player,
      async (view, page) => {
        dispatch(page, 'loadedmetadata', metadata);
        const old = host(page);
        const stale = callbacks(player);
        const rejected = assert.rejects(view.enterFullscreen(), /replaced|unmounted|released/);
        if (action === 'replace') player.replace(nextUri);
        else if (action === 'release') player.release();
        else page.onUnload();
        await rejected;
        await turn();
        dispatch(page, 'play', {}, old.id);
        stale.loadedmetadata({ detail: { ...metadata, duration: 99 } });
        stale.play({ detail: {} });
        stale.timeupdate({ detail: { currentTime: 90 } });
        stale.error({ detail: { errMsg: 'obsolete error' } });
        stale.fullscreenchange({ detail: { fullScreen: true } });
        assert.equal(player.playing, false);
        assert.equal(player.currentTime, 0);
        assert.deepEqual(fullscreens, []);
        if (action === 'replace') {
          assert.notEqual(host(page).id, old.id, 'source revision must replace the native host key');
          assert.equal(player.duration, 0);
          assert.equal(player.status, 'loading');
          dispatch(page, 'loadedmetadata', { ...metadata, duration: 6 });
          assert.equal(player.duration, 6);
        }
      },
      { onFullscreenEnter: () => fullscreens.push('enter') },
    );
  }
});

test('VideoView and legacy Video fail closed for unsupported native view props and first-frame readiness', async (t) => {
  for (const props of [
    { allowsPictureInPicture: true },
    { startsPictureInPictureAutomatically: true },
    { fullscreenOptions: { orientation: 'landscape' } },
    { onFirstFrameRender: () => {} },
    { surfaceType: 'textureView' },
    { contentPosition: { dx: 1 } },
    { children: h(View) },
  ]) {
    const player = ExpoVideo.createVideoPlayer(uri);
    try {
      await expectMountError(
        t,
        fakeVideoWx(),
        h(ExpoVideo.VideoView, { player, ...props }),
        /unsupported|no equivalent/,
      );
    } finally {
      player.release();
    }
  }
  for (const props of [
    { onReadyForDisplay: () => assert.fail('metadata is not first-frame readiness') },
    { usePoster: true },
    { posterSource: { uri: 'poster.jpg' } },
    { videoStyle: {} },
  ])
    await expectMountError(t, fakeVideoWx(), h(Video, { source: uri, ...props }), /no equivalent|not equivalent/);
});

test('native bridge requires SDK 2.12+, known capability, Page owner zero and the active Page', async (t) => {
  for (const version of ['2.11.9', '1.99.99', '2.12', 'unknown', undefined]) {
    const native = fakeVideoWx();
    native.api.getAppBaseInfo = () => ({ SDKVersion: version });
    const player = ExpoVideo.createVideoPlayer(uri);
    try {
      await expectMountError(t, native, h(ExpoVideo.VideoView, { player }), /2.12.0\+/);
    } finally {
      player.release();
    }
  }
  for (const method of ['createVideoContext', 'getAppBaseInfo']) {
    const native = fakeVideoWx();
    delete native.api[method];
    const player = ExpoVideo.createVideoPlayer(uri);
    try {
      await expectMountError(t, native, h(ExpoVideo.VideoView, { player }), /required/);
    } finally {
      player.release();
    }
  }
  for (const kind of ['inactive', 'segment', 'two-surfaces']) {
    const native = fakeVideoWx();
    const player = ExpoVideo.createVideoPlayer(uri);
    let element = h(ExpoVideo.VideoView, { player });
    if (kind === 'segment') for (let depth = 0; depth < templateDepth; depth++) element = h(View, null, element);
    if (kind === 'two-surfaces') element = h(View, null, element, h(ExpoVideo.VideoView, { player }));
    try {
      await expectMountError(
        t,
        native,
        element,
        /inactive|outside rn-segment|only one visible view/,
        kind !== 'inactive',
      );
    } finally {
      player.release();
    }
  }
  const native = fakeVideoWx();
  await withSDK(native, ExpoVideo.createVideoPlayer(uri), async (_view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    globalThis.getCurrentPages = () => [{}];
    const player = (_view.props as any).player;
    assert.throws(() => player.play(), /inactive/);
    await assert.rejects(_view.enterFullscreen(), /inactive/);
    assert.deepEqual([...native.calls], []);
  });
});

test('missing native context methods reject without interpreting command return values as completion', async () => {
  for (const [method, invoke] of [
    ['play', (view: Video) => view.playAsync()],
    ['seek', (view: Video) => view.setPositionAsync(1000)],
    ['requestFullScreen', (view: Video) => view.presentFullscreenPlayer()],
  ] as const) {
    const native = fakeVideoWx();
    delete native.context[method];
    await withAV(native, async (view, page) => {
      dispatch(page, 'loadedmetadata', metadata);
      await assert.rejects(invoke(view), new RegExp(`VideoContext.${method}.*unavailable`));
      assert.deepEqual([...native.calls], []);
    });
  }
});

test('invalid native metadata cannot mark a SDK player loaded or ready', async () => {
  for (const duration of [NaN, Infinity, -1, undefined]) {
    const native = fakeVideoWx();
    const player = ExpoVideo.createVideoPlayer(uri);
    player.play();
    await withSDK(native, player, async (_view, page) => {
      dispatch(page, 'loadedmetadata', { ...metadata, duration });
      assert.equal(player.status, 'error');
      assert.equal(player.playing, false);
      assert.deepEqual([...native.calls], []);
    });
  }
});

test('Expo useEvent and useEventListener observe real video events, refresh callback closures and remove subscriptions', async (t) => {
  let now = 1000;
  const clock = t.mock.method(Date, 'now', () => now);
  const native = fakeVideoWx();
  const player = ExpoVideo.createVideoPlayer(uri);
  const original = player.addListener;
  const removed: string[] = [];
  const registration = t.mock.method(player, 'addListener', function (this: any, name: string, listener: any) {
    const subscription = original.call(this, name, listener);
    return {
      remove() {
        removed.push(name);
        subscription.remove();
      },
    };
  });
  const updates: any[] = [];
  function Probe() {
    const [count, setCount] = useState(0);
    const playing = useEvent(player, 'playingChange', { isPlaying: false });
    useEventListener(player, 'timeUpdate', (event) => updates.push([count, event.currentTime]));
    return h(
      View,
      null,
      h(Text, { testID: 'playing' }, String(playing.isPlaying)),
      h(Pressable, { testID: 'fresh', onPress: () => setCount((value) => value + 1) }),
    );
  }
  function Screen() {
    const [visible, setVisible] = useState(true);
    return h(
      View,
      null,
      h(ExpoVideo.VideoView, { player, testID: 'video' }),
      visible && h(Probe),
      h(Pressable, { testID: 'remove', onPress: () => setVisible(false) }),
    );
  }
  try {
    await withPage(native, Screen, async (page) => {
      await turn();
      assert.equal(registration.mock.callCount(), 2);
      dispatch(page, 'loadedmetadata', metadata);
      dispatch(page, 'play');
      const playing = allNodes(page.data.tree).find((node) => node.testID === 'playing');
      assert.equal(playing.children[0].text, 'true');
      player.timeUpdateEventInterval = 0.001;
      dispatch(page, 'timeupdate', { currentTime: 1 });
      press(page, 'fresh');
      await turn();
      now++;
      dispatch(page, 'timeupdate', { currentTime: 2 });
      assert.deepEqual(
        updates,
        [
          [0, 1],
          [1, 2],
        ],
        'listener uses the latest React closure without resubscribing',
      );
      assert.equal(registration.mock.callCount(), 2);
      press(page, 'remove');
      await turn();
      assert.deepEqual(removed.sort(), ['playingChange', 'timeUpdate']);
      dispatch(page, 'pause');
      now++;
      dispatch(page, 'timeupdate', { currentTime: 3 });
      assert.equal(player.currentTime, 3);
      assert.equal(player.playing, false);
      assert.deepEqual(updates, [
        [0, 1],
        [1, 2],
      ]);
    });
  } finally {
    registration.mock.restore();
    clock.mock.restore();
    player.release();
  }
});

test('SDK timeUpdate intervals throttle event emission without dropping seconds-based native position updates', async (t) => {
  let now = 1000;
  const clock = t.mock.method(Date, 'now', () => now);
  const native = fakeVideoWx();
  const player = ExpoVideo.createVideoPlayer(uri);
  const times: any[] = [];
  player.addListener('timeUpdate', (event) => times.push(event.currentTime));
  try {
    await withSDK(native, player, async (_view, page) => {
      dispatch(page, 'loadedmetadata', metadata);
      player.timeUpdateEventInterval = 0.5;
      dispatch(page, 'timeupdate', { currentTime: 1.125 });
      now += 499;
      dispatch(page, 'timeupdate', { currentTime: 1.625 });
      assert.equal(player.currentTime, 1.625);
      assert.deepEqual(times, [1.125]);
      now += 1;
      dispatch(page, 'timeupdate', { currentTime: 1.75 });
      assert.deepEqual(times, [1.125, 1.75]);
      player.timeUpdateEventInterval = 0;
      now += 1000;
      dispatch(page, 'timeupdate', { currentTime: 2.5 });
      assert.equal(player.currentTime, 2.5);
      assert.deepEqual(times, [1.125, 1.75]);
    });
  } finally {
    clock.mock.restore();
  }
});

test('legacy progress callbacks use millisecond intervals while native position keeps updating', async (t) => {
  let now = 1000;
  const clock = t.mock.method(Date, 'now', () => now);
  const native = fakeVideoWx();
  const updates: any[] = [];
  try {
    await withAV(
      native,
      async (view, page) => {
        dispatch(page, 'loadedmetadata', metadata);
        updates.length = 0;
        dispatch(page, 'timeupdate', { currentTime: 1.125 });
        now += 499;
        dispatch(page, 'timeupdate', { currentTime: 1.625 });
        assert.deepEqual(
          updates.map((status) => status.positionMillis),
          [1125],
        );
        now += 1;
        dispatch(page, 'timeupdate', { currentTime: 1.75 });
        assert.deepEqual(
          updates.map((status) => status.positionMillis),
          [1125, 1750],
        );
        assert.equal((await view.getStatusAsync()).positionMillis, 1750);
        const callbacks: any[] = [];
        view.setOnPlaybackStatusUpdate((status: any) => callbacks.push(status.positionMillis));
        assert.deepEqual(callbacks, [1750]);
        view.setOnPlaybackStatusUpdate(null);
        now += 500;
        dispatch(page, 'timeupdate', { currentTime: 2.5 });
        assert.deepEqual(callbacks, [1750]);
      },
      { onPlaybackStatusUpdate: (status: any) => updates.push(status) },
    );
  } finally {
    clock.mock.restore();
  }
});

test('legacy prop source replacement cancels native play/seek/fullscreen operations and isolates old callbacks', async () => {
  for (const operation of ['play', 'seek', 'fullscreen']) {
    const native = fakeVideoWx();
    const ref = createRef<Video>();
    const fullscreen: any[] = [];
    function Screen() {
      const [source, setSource] = useState(uri);
      return h(
        View,
        null,
        h(Video, { ref, source, testID: 'video', onFullscreenUpdate: (event: any) => fullscreen.push(event) }),
        h(Pressable, { testID: 'replace', onPress: () => setSource(nextUri) }),
      );
    }
    await withPage(native, Screen, async (page) => {
      const view = ref.current!;
      dispatch(page, 'loadedmetadata', metadata);
      const old = host(page);
      const stale = callbacks((view as any).player);
      const pending =
        operation === 'play'
          ? view.playAsync()
          : operation === 'seek'
            ? view.setPositionAsync(1000)
            : view.presentFullscreenPlayer();
      const rejected = assert.rejects(pending, /replaced/);
      press(page, 'replace');
      await rejected;
      await turn();
      assert.notEqual(host(page).id, old.id);
      dispatch(page, 'play', {}, old.id);
      stale.loadedmetadata({ detail: { ...metadata, duration: 99 } });
      stale.play({ detail: {} });
      stale.seekcomplete({ detail: { position: 90000 } });
      stale.fullscreenchange({ detail: { fullScreen: true } });
      assert.deepEqual(await view.getStatusAsync(), { isLoaded: false });
      assert.deepEqual(fullscreen, []);
      dispatch(page, 'loadedmetadata', { ...metadata, duration: 4 });
      const status = await view.getStatusAsync();
      assert.equal(status.uri, nextUri);
      assert.equal(status.durationMillis, 4000);
      assert.equal(status.positionMillis, 0);
      assert.equal(status.isPlaying, false);
    });
  }
});

test('legacy loadAsync rejects native error with original detail identity and can load again after unloading', async () => {
  const native = fakeVideoWx();
  await withAV(
    native,
    async (view, page) => {
      const loading = view.loadAsync(uri, {}, false);
      const failure = { errMsg: 'native metadata fetch failed', errno: 51 };
      const rejected = assert.rejects(loading, (error) => error === failure);
      await turn();
      dispatch(page, 'error', failure);
      await rejected;
      assert.deepEqual(await view.getStatusAsync(), { isLoaded: false, error: failure.errMsg });
      await view.unloadAsync();
      const retry = view.loadAsync(nextUri, {}, false);
      await turn();
      await assertPending(retry);
      dispatch(page, 'loadedmetadata', metadata);
      assert.equal((await retry).uri, nextUri);
    },
    { source: null },
  );
});

test('all supported wx playback rates queue until metadata and are applied without inventing a rate-change event', async () => {
  for (const rate of [0.5, 0.8, 1, 1.25, 1.5, 2]) {
    const native = fakeVideoWx();
    const player = ExpoVideo.createVideoPlayer(uri);
    player.playbackRate = rate;
    await withSDK(native, player, async (_view, page) => {
      assert.deepEqual([...native.calls], []);
      dispatch(page, 'loadedmetadata', metadata);
      assert.deepEqual(native.calls, rate === 1 ? [] : [['playbackRate', rate]]);
      player.playbackRate = 1;
      assert.deepEqual(native.calls.at(-1), ['playbackRate', 1]);
      assert.equal(player.playbackRate, 1);
      assert.throws(() => player.addListener('playbackRateChange', () => {}), /unavailable/);
    });
  }
});

test('Web SDK uses real DOM media events, seconds, native-disable attributes and an ordinary React counter', async () => {
  await withWeb(async (dom, media) => {
    const player = ExpoVideo.createVideoPlayer(uri);
    player.loop = true;
    player.muted = true;
    player.playbackRate = 1.25;
    player.currentTime = 2.25;
    player.play();
    const timeEvents: any[] = [];
    player.addListener('timeUpdate', (event) => timeEvents.push(event));
    function Screen() {
      const [count, setCount] = useState(0);
      return h(
        View,
        null,
        h(ExpoVideo.VideoView, { player, testID: 'video', contentFit: 'cover' }),
        h(Pressable, { testID: 'counter', onPress: () => setCount((value) => value + 1) }, h(Text, null, count)),
      );
    }
    const root = mountDom(h(Screen), dom.window.document.querySelector('main'), { document: dom.window.document });
    try {
      const el = dom.window.document.querySelector('video')!;
      assert.equal(el.getAttribute('src'), uri);
      assert.equal(el.style.objectFit, 'cover');
      assert.equal(el.controls, true);
      assert.equal(el.autoplay, false);
      assert.equal(el.loop, true);
      assert.equal(el.muted, true, 'mute must be applied as a live media property, not just a cosmetic attribute');
      assert.equal(el.hasAttribute('disablepictureinpicture'), true);
      assert.equal(el.getAttribute('controlslist'), 'nodownload noremoteplayback');
      assert.deepEqual(media.calls, []);
      media.emit(el, 'loadedmetadata');
      assert.deepEqual(media.calls, [['playbackRate', 1.25], ['seek', 2.25], ['play']]);
      await turn();
      assert.equal(player.playing, false, 'HTML play promise fulfillment is not a DOM play event');
      assert.equal(player.status, 'loading');
      media.emit(el, 'play');
      assert.equal(player.status, 'readyToPlay');
      media.state.currentTime = 3.375;
      media.emit(el, 'timeupdate');
      assert.equal(player.currentTime, 3.375);
      assert.deepEqual([...timeEvents], []);
      player.timeUpdateEventInterval = 0.1;
      media.state.currentTime = 4.125;
      media.emit(el, 'timeupdate');
      assert.equal(timeEvents[0].currentTime, 4.125);
      player.currentTime = 5;
      assert.equal(player.currentTime, 4.125);
      media.state.currentTime = 5.25;
      media.emit(el, 'seeked');
      assert.equal(player.currentTime, 5.25, 'Web seeked uses seconds, never Android conversion');
      player.pause();
      assert.equal(player.playing, true);
      media.emit(el, 'pause');
      assert.equal(player.playing, false);
      const counter = dom.window.document.querySelector('[data-testid="counter"]') as HTMLElement;
      counter.click();
      counter.click();
      assert.equal(counter.textContent, '2');
      assert.equal(
        dom.window.document.querySelector('video'),
        el,
        'unrelated React updates must preserve the video element',
      );
      player.muted = false;
      await turn();
      assert.equal(el.muted, false);
    } finally {
      root.unmount();
      player.release();
    }
  });
});

test('Web legacy promises wait for DOM play/pause/seeked; metadata status is in milliseconds', async () => {
  await withWeb(async (dom, media) => {
    const ref = createRef<Video>();
    const root = mountDom(h(Video, { ref, source: uri, testID: 'video' }), dom.window.document.querySelector('main'), {
      document: dom.window.document,
    });
    try {
      const view = ref.current!;
      const el = dom.window.document.querySelector('video')!;
      media.emit(el, 'loadedmetadata');
      assert.equal((await view.getStatusAsync()).durationMillis, 12500);
      const playing = view.playAsync();
      await assertPending(playing);
      media.emit(el, 'play');
      assert.equal((await playing).isPlaying, true);
      const seeking = view.setPositionAsync(2500);
      assert.deepEqual(media.calls.at(-1), ['seek', 2.5]);
      await assertPending(seeking);
      media.state.currentTime = 2.625;
      media.emit(el, 'seeked');
      assert.equal((await seeking).positionMillis, 2625);
      const pausing = view.pauseAsync();
      await assertPending(pausing);
      media.emit(el, 'pause');
      assert.equal((await pausing).isPlaying, false);
    } finally {
      root.unmount();
    }
  });
});

test('HTML play rejection preserves identity for legacy async operations and marks queued SDK playback as error', async () => {
  await withWeb(async (dom, media) => {
    const failure = new Error('NotAllowedError: autoplay rejected');
    media.state.playError = failure;
    const ref = createRef<Video>();
    let root = mountDom(h(Video, { ref, source: uri, testID: 'video' }), dom.window.document.querySelector('main'), {
      document: dom.window.document,
    });
    try {
      media.emit(dom.window.document.querySelector('video'), 'loadedmetadata');
      await assert.rejects(ref.current!.playAsync(), (error) => error === failure);
      assert.equal((await ref.current!.getStatusAsync()).isPlaying, false);
    } finally {
      root.unmount();
    }
    const player = ExpoVideo.createVideoPlayer(uri);
    const events: any[] = [];
    player.addListener('statusChange', (event) => events.push(event));
    player.play();
    root = mountDom(h(ExpoVideo.VideoView, { player, testID: 'video' }), dom.window.document.querySelector('main'), {
      document: dom.window.document,
    });
    try {
      media.emit(dom.window.document.querySelector('video'), 'loadedmetadata');
      await turn();
      assert.equal(player.playing, false);
      assert.equal(player.status, 'error');
      assert.equal((player as any).error, failure);
      assert.deepEqual(events, [{ status: 'error', oldStatus: 'loading', error: { message: failure.message } }]);
    } finally {
      root.unmount();
      player.release();
    }
  });
});

test('Web source replacement isolates old DOM events and removes media listeners on unmount', async () => {
  await withWeb(async (dom, media) => {
    const player = ExpoVideo.createVideoPlayer(uri);
    const root = mountDom(
      h(ExpoVideo.VideoView, { player, testID: 'video' }),
      dom.window.document.querySelector('main'),
      { document: dom.window.document },
    );
    try {
      const old = dom.window.document.querySelector('video')!;
      media.emit(old, 'loadedmetadata');
      media.emit(old, 'play');
      const stale = callbacks(player);
      player.replace(nextUri);
      await turn();
      const current = dom.window.document.querySelector('video')!;
      assert.notEqual(current, old);
      media.emit(old, 'play');
      media.emit(old, 'loadedmetadata');
      stale.timeupdate({ detail: { currentTime: 99 } });
      assert.equal(player.playing, false);
      assert.equal(player.currentTime, 0);
      assert.equal(player.duration, 0);
      media.emit(current, 'loadedmetadata');
      media.emit(current, 'play');
      assert.equal(player.playing, true);
      root.unmount();
      media.emit(current, 'timeupdate');
      media.emit(current, 'play');
      assert.equal(player.playing, false);
      assert.equal(player.currentTime, 0);
    } finally {
      if (dom.window.document.querySelector('video')) root.unmount();
      player.release();
    }
  });
});

test('late HTML play rejection from an obsolete source cannot poison the replacement player', async () => {
  await withWeb(async (dom, media) => {
    const player = ExpoVideo.createVideoPlayer(uri);
    let rejectPlay!: (error: any) => void;
    media.state.playResult = new Promise<void>((_resolve, reject) => {
      rejectPlay = reject;
    });
    player.play();
    const root = mountDom(
      h(ExpoVideo.VideoView, { player, testID: 'video' }),
      dom.window.document.querySelector('main'),
      { document: dom.window.document },
    );
    try {
      const old = dom.window.document.querySelector('video')!;
      media.emit(old, 'loadedmetadata');
      player.replace(nextUri);
      await turn();
      media.state.playResult = undefined;
      const current = dom.window.document.querySelector('video')!;
      media.emit(current, 'loadedmetadata');
      media.emit(current, 'play');
      rejectPlay(new Error('obsolete autoplay failure'));
      await turn();
      assert.equal(player.status, 'readyToPlay');
      assert.equal(player.playing, true);
      assert.equal((player as any).error, undefined);
    } finally {
      root.unmount();
      player.release();
    }
  });
});

test('SDK view remount resets observed timing and isolates old surface callbacks with the same source', async () => {
  const native = fakeVideoWx();
  const player = ExpoVideo.createVideoPlayer(uri);
  function Screen() {
    const [shown, setShown] = useState(true);
    return h(
      View,
      null,
      shown && h(ExpoVideo.VideoView, { player, testID: 'video' }),
      h(Pressable, { testID: 'toggle', onPress: () => setShown((value) => !value) }),
    );
  }
  try {
    await withPage(native, Screen, async (page) => {
      dispatch(page, 'loadedmetadata', metadata);
      dispatch(page, 'timeupdate', { currentTime: 4 });
      const stale = callbacks(player);
      press(page, 'toggle');
      await turn();
      assert.equal(player.currentTime, 0);
      assert.equal(player.duration, 0);
      press(page, 'toggle');
      await turn();
      stale.loadedmetadata({ detail: metadata });
      stale.play({ detail: {} });
      stale.timeupdate({ detail: { currentTime: 99 } });
      assert.equal(player.loaded, false);
      assert.equal(player.playing, false);
      assert.equal(player.currentTime, 0);
      dispatch(page, 'loadedmetadata', { ...metadata, duration: 6 });
      dispatch(page, 'play');
      assert.equal(player.duration, 6);
      assert.equal(player.playing, true);
    });
  } finally {
    player.release();
  }
});

test('fullscreen repeated requests return an already observed state without waiting for duplicate events', async () => {
  const native = fakeVideoWx();
  await withSDK(native, ExpoVideo.createVideoPlayer(uri), async (view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    const enter = view.enterFullscreen();
    dispatch(page, 'fullscreenchange', { fullScreen: true });
    await enter;
    await view.enterFullscreen();
    assert.equal(native.calls.length, 1);
    const exit = view.exitFullscreen();
    dispatch(page, 'fullscreenchange', { fullScreen: false });
    await exit;
    await view.exitFullscreen();
    assert.equal(native.calls.length, 2);
  });
});

test('native errors between acknowledgment and async continuation still reject legacy operations', async () => {
  const failure = { errMsg: 'decode failed immediately after acknowledgment' };
  await withAV(fakeVideoWx(), async (view, page) => {
    dispatch(page, 'loadedmetadata', metadata);
    const rejected = assert.rejects(view.playAsync(), (error) => error === failure);
    dispatch(page, 'play');
    dispatch(page, 'error', failure);
    await rejected;
  });
});

test('throwing video consumer callbacks cannot strand native async acknowledgments', async (t) => {
  const failure = new Error('consumer threw');
  const logger = t.mock.method(console, 'error', () => {});
  try {
    await withAV(
      fakeVideoWx(),
      async (view, page) => {
        dispatch(page, 'loadedmetadata', metadata);
        const playing = view.playAsync();
        dispatch(page, 'play');
        assert.equal((await playing).isPlaying, true);
        assert.ok(logger.mock.callCount() > 0);
      },
      {
        onPlaybackStatusUpdate: () => {
          throw failure;
        },
      },
    );
  } finally {
    logger.mock.restore();
  }
});

test('HTML play rejection after pause cannot poison a later play request on the same surface', async () => {
  await withWeb(async (dom, media) => {
    const player = ExpoVideo.createVideoPlayer(uri);
    let rejectOld!: (error: Error) => void;
    media.state.playResult = new Promise<void>((_resolve, reject) => {
      rejectOld = reject;
    });
    const root = mountDom(h(ExpoVideo.VideoView, { player }), dom.window.document.querySelector('main'), {
      document: dom.window.document,
    });
    try {
      const el = dom.window.document.querySelector('video')!;
      media.emit(el, 'loadedmetadata');
      player.play();
      player.pause();
      media.state.playResult = undefined;
      player.play();
      media.emit(el, 'play');
      rejectOld(new Error('AbortError: earlier play was interrupted by pause'));
      await turn();
      assert.equal(player.loaded, true);
      assert.equal(player.status, 'readyToPlay');
      assert.equal((player as any).error, undefined);
    } finally {
      root.unmount();
      player.release();
    }
  });
});

test('useVideoPlayer rejects unsupported builder options introduced by a later render', async (t) => {
  const native = fakeVideoWx();
  const logger = t.mock.method(console, 'error', () => {});
  const errors: Error[] = [];
  function Screen() {
    const [changed, setChanged] = useState(false);
    const player = ExpoVideo.useVideoPlayer(uri, undefined, changed ? { nativeBuffer: true } : {});
    return h(
      View,
      null,
      h(ExpoVideo.VideoView, { player, testID: 'video' }),
      h(Pressable, { testID: 'options', onPress: () => setChanged(true) }),
    );
  }
  try {
    await withPage(
      native,
      () => h(VideoBoundary, { onError: (error: Error) => errors.push(error) }, h(Screen)),
      async (page) => {
        press(page, 'options');
        await turn();
        assert.ok(errors.length > 0);
        assert.match(errors[0].message, /builder options/);
      },
    );
  } finally {
    logger.mock.restore();
  }
});
