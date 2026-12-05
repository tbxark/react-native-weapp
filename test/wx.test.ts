import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, useState } from 'react';
import { createPage } from '../packages/runtime/src/runtime/page.js';
import { Alert } from '../packages/components/src/apis/apis.js';
import {
  WeappButton,
  login,
  checkSession,
  useShareMessage,
  useShareTimeline,
  requestSubscribeMessage,
  requestPayment,
  getLaunchOptionsSync,
  LaunchScene,
  getUpdateManager,
} from '../src/wx.js';

function provideWx(t, api, web = false) {
  for (const [name, value] of Object.entries({ wx: api, __RN_WEAPP_WEB__: web })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
}

test('login returns only the native code and forwards an explicit timeout without a default', async (t) => {
  const calls: any[] = [];
  provideWx(t, {
    login(options) {
      calls.push(options);
      options.success({ code: 'one-use-code', openid: 'not-public', session_key: 'not-public' });
    },
  });
  assert.equal(await login(), 'one-use-code');
  assert.deepEqual(Object.keys(calls[0]).sort(), ['fail', 'success']);
  assert.equal(await login({ timeout: 5000 }), 'one-use-code');
  assert.equal(calls[1].timeout, 5000);
});

test('login rejects empty or invalid native codes and preserves native failures', async (t) => {
  let result: any = {};
  let failure: any;
  provideWx(t, {
    login(options) {
      if (failure) options.fail(failure);
      else options.success(result);
    },
  });
  for (result of [{}, { code: '' }, { code: 123 }]) {
    await assert.rejects(login(), /no login code/);
  }
  failure = { errMsg: 'login:fail network', errno: 100 };
  await assert.rejects(login(), (error) => error === failure);
});

test('login rejects null or undefined results delivered after the promise is created', async (t) => {
  let success!: (result: null | undefined) => void;
  provideWx(t, {
    login(options) {
      success = options.success;
    },
  });
  for (const result of [null, undefined]) {
    const request = login();
    const rejected = assert.rejects(request, { name: 'Error', message: 'wx.login returned no login code.' });
    await Promise.resolve();
    assert.doesNotThrow(() => success(result));
    await rejected;
  }
});

test('checkSession resolves only native success and preserves expired-session failure', async (t) => {
  let failure: any;
  let received: any;
  provideWx(t, {
    checkSession(options) {
      received = options;
      if (failure) options.fail(failure);
      else options.success({ errMsg: 'checkSession:ok' });
    },
  });
  assert.equal(await checkSession(), undefined);
  assert.deepEqual(Object.keys(received).sort(), ['fail', 'success']);
  failure = { errMsg: 'checkSession:fail session expired' };
  await assert.rejects(checkSession(), (error) => error === failure);
});

test('missing wx, missing methods and Web reject instead of fabricating credentials or valid sessions', async (t) => {
  for (const api of [undefined, {}]) {
    await t.test(`native API ${api ? 'missing methods' : 'missing wx'}`, async (t) => {
      provideWx(t, api);
      await assert.rejects(login(), /unavailable/);
      await assert.rejects(checkSession(), /unavailable/);
    });
  }
  await t.test('Web with an injected SDK', async (t) => {
    provideWx(
      t,
      {
        login() {
          assert.fail('Web must not call wx.login');
        },
        checkSession() {
          assert.fail('Web must not call wx.checkSession');
        },
      },
      true,
    );
    await assert.rejects(login(), /unavailable/);
    await assert.rejects(checkSession(), /unavailable/);
  });
});

test('subscriptions preserve every native per-template status, unknown values and global errors', async (t) => {
  let pending: any;
  provideWx(t, {
    requestSubscribeMessage(options) {
      pending = options;
    },
  });
  const tmplIds = ['first', 'second'];
  const request = requestSubscribeMessage({ tmplIds });
  assert.strictEqual(pending.tmplIds, tmplIds);
  const success = {
    errMsg: 'requestSubscribeMessage:ok',
    first: 'accept',
    second: 'reject',
    third: 'ban',
    fourth: 'filter',
    audio: 'acceptWithAudio',
    alert: 'acceptWithAlert',
    future: 'future-native-status',
  };
  pending.success(success);
  assert.strictEqual(await request, success);
  for (const failure of [
    { errMsg: 'requestSubscribeMessage:fail global subscription switch off', errCode: 20004 },
    { errMsg: 'requestSubscribeMessage:fail invalid template', errCode: 20001 },
  ]) {
    const request = requestSubscribeMessage({ tmplIds });
    pending.fail(failure);
    await assert.rejects(request, (error) => error === failure);
  }
});

test('payment forwards only server-provided native parameters and settles only from native callbacks', async (t) => {
  let pending: any;
  provideWx(t, {
    requestPayment(options) {
      pending = options;
    },
  });
  const parameters = {
    timeStamp: '1',
    nonceStr: 'fixture-nonce',
    package: 'prepay_id=fixture-only',
    paySign: 'fixture-signature',
    signType: 'RSA' as const,
  };
  const paid = requestPayment(parameters);
  assert.deepEqual(
    Object.fromEntries(Object.entries(pending).filter(([key]) => key !== 'success' && key !== 'fail')),
    parameters,
  );
  const nativeResult = { errMsg: 'requestPayment:ok' };
  pending.success(nativeResult);
  assert.strictEqual(await paid, nativeResult);
  for (const failure of [
    { errMsg: 'requestPayment:fail cancel' },
    { errMsg: 'requestPayment:fail invalid signature' },
  ]) {
    const payment = requestPayment(parameters);
    pending.fail(failure);
    await assert.rejects(payment, (error) => error === failure);
  }
  const legacy = requestPayment({
    timeStamp: '1',
    nonceStr: 'fixture-nonce',
    package: 'prepay_id=fixture-only',
    paySign: 'fixture-signature',
  });
  assert.equal('signType' in pending, false, 'do not invent a signing algorithm or generate client signatures');
  pending.success(nativeResult);
  await legacy;
});

test('subscription and payment fail closed without wx or with a Web-injected SDK', async (t) => {
  for (const [api, web] of [
    [undefined, false],
    [{}, false],
    [
      {
        requestSubscribeMessage() {
          assert.fail('Web subscription');
        },
        requestPayment() {
          assert.fail('Web payment');
        },
      },
      true,
    ],
  ] as const) {
    await t.test(`web=${web} sdk=${!!api}`, async (t) => {
      provideWx(t, api, web);
      await assert.rejects(requestSubscribeMessage({ tmplIds: ['fixture'] }), /unavailable/);
      await assert.rejects(
        requestPayment({ timeStamp: '1', nonceStr: 'fixture', package: 'prepay_id=fixture', paySign: 'fixture' }),
        /unavailable/,
      );
    });
  }
});

test('launch options retain native object identity, extra fields and unknown numeric scenes', (t) => {
  const result = {
    path: 'pages/index/index',
    query: { item: 'first' },
    scene: 9999,
    shareTicket: 'ticket',
    referrerInfo: { appId: 'referrer' },
    extraNativeField: true,
  };
  provideWx(t, { getLaunchOptionsSync: () => result });
  assert.strictEqual(getLaunchOptionsSync(), result);
  assert.equal(getLaunchOptionsSync().scene, 9999);
  assert.deepEqual(LaunchScene, {
    OTHER: 1000,
    CHAT: 1007,
    GROUP_CHAT: 1008,
    QR_CODE: 1011,
    MINI_PROGRAM_CODE: 1047,
    TIMELINE_SINGLE_PAGE: 1154,
  });
});

test('update prompt applies only after explicit confirmation', (t) => {
  let ready!: () => void;
  let applied = 0;
  const dialogs: any[] = [];
  const native = {
    onCheckForUpdate() {},
    onUpdateReady(callback) {
      ready = callback;
    },
    onUpdateFailed() {},
    applyUpdate() {
      applied++;
    },
  };
  provideWx(t, { getUpdateManager: () => native, showModal: (options) => dialogs.push(options) });
  const manager = getUpdateManager();
  const subscription = manager.onUpdateReady(() =>
    Alert.alert('更新已就绪', '是否重启并使用新版本？', [
      { text: '稍后', style: 'cancel' },
      { text: '重启', onPress: () => manager.applyUpdate() },
    ]),
  );
  ready();
  assert.equal(dialogs.length, 1);
  assert.equal(applied, 0);
  dialogs[0].success({ cancel: true });
  assert.equal(applied, 0);
  ready();
  dialogs[1].success({ confirm: true });
  assert.equal(applied, 1);
  subscription.remove();
  ready();
  assert.equal(dialogs.length, 2);
});

test('global update manager registers native listeners once, cleans up local subscriptions and never applies automatically', (t) => {
  const events: any = {};
  const registrations: string[] = [];
  let applies = 0;
  const native = {
    onCheckForUpdate(callback) {
      registrations.push('check');
      events.check = callback;
    },
    onUpdateReady(callback) {
      registrations.push('ready');
      events.ready = callback;
    },
    onUpdateFailed(callback) {
      registrations.push('failed');
      events.failed = callback;
    },
    applyUpdate() {
      assert.strictEqual(this, native);
      applies++;
    },
  };
  provideWx(t, { getUpdateManager: () => native });
  const manager = getUpdateManager();
  assert.strictEqual(getUpdateManager(), manager);
  assert.deepEqual(registrations, ['check', 'ready', 'failed']);
  const results: any[] = [];
  const callback = (result) => results.push(result);
  const first = manager.onCheckForUpdate(callback);
  const second = manager.onCheckForUpdate(callback);
  const result = { hasUpdate: false };
  events.check(result);
  assert.deepEqual(results, [result, result]);
  first.remove();
  first.remove();
  const update = { hasUpdate: true };
  events.check(update);
  assert.strictEqual(results.at(-1), update);
  assert.equal(results.length, 3);
  second.remove();
  events.check(update);
  assert.equal(results.length, 3);
  let ready = 0;
  let failed = 0;
  const readySubscription = manager.onUpdateReady(() => ready++);
  const failedSubscription = manager.onUpdateFailed(() => failed++);
  events.ready();
  events.failed();
  assert.equal(ready, 1);
  assert.equal(failed, 1);
  assert.equal(applies, 0);
  readySubscription.remove();
  failedSubscription.remove();
  events.ready();
  events.failed();
  assert.equal(ready, 1);
  assert.equal(failed, 1);
  manager.applyUpdate();
  assert.equal(applies, 1);
  assert.equal('offUpdateReady' in manager, false);
  assert.equal('destroy' in manager, false);
  assert.deepEqual(registrations, ['check', 'ready', 'failed']);
});

test('launch and update APIs fail closed on Web, missing SDK and incomplete native managers', async (t) => {
  for (const [api, web] of [
    [undefined, false],
    [{}, false],
    [
      {
        getLaunchOptionsSync() {
          assert.fail('Web launch');
        },
        getUpdateManager() {
          assert.fail('Web update');
        },
      },
      true,
    ],
  ] as const) {
    await t.test(`web=${web} sdk=${!!api}`, (t) => {
      provideWx(t, api, web);
      assert.throws(getLaunchOptionsSync, /unavailable/);
      assert.throws(getUpdateManager, /unavailable/);
    });
  }
  await t.test('incomplete native manager', (t) => {
    provideWx(t, {
      getUpdateManager: () => ({
        onUpdateReady() {
          assert.fail('do not partially register native observers');
        },
      }),
    });
    assert.throws(getUpdateManager, /required native methods/);
  });
});

test('share callbacks exist at Page definition time only when configured and keep live hook state, promises and cleanup', (t) => {
  provideWx(t, {});
  const empty = () => null;
  const disabled = createPage(empty);
  assert.equal('onShareAppMessage' in disabled, false);
  assert.equal('onShareTimeline' in disabled, false);
  assert.equal('onShareTimeline' in createPage(empty, { share: { message: true } }), false);
  let received: any;
  const promise = Promise.resolve({ title: 'async title' });
  function Override() {
    useShareMessage({ title: 'override' });
    return null;
  }
  function App() {
    const [count, setCount] = useState(0);
    const [override, setOverride] = useState(false);
    useShareMessage((event) => {
      received = event;
      return { title: `message-${count}`, path: '/pages/index/index', promise };
    });
    useShareTimeline(() => ({ title: `timeline-${count}`, query: `count=${count}`, promise }));
    return createElement(
      'view',
      {},
      createElement(WeappButton, { title: 'increment', testID: 'increment', onPress: () => setCount(count + 1) }),
      createElement(WeappButton, { title: 'toggle', testID: 'toggle', onPress: () => setOverride(!override) }),
      override && createElement(Override),
    );
  }
  const page = {
    ...createPage(App, { share: { message: true, timeline: true } }),
    setData(change, callback) {
      Object.assign(this.data, change);
      callback?.();
    },
  };
  assert.equal(typeof page.onShareAppMessage, 'function');
  assert.equal(typeof page.onShareTimeline, 'function');
  assert.deepEqual(page.onShareAppMessage({ from: 'menu' }), {});
  page.onLoad({});
  t.after(() => page.onUnload());
  const event = { from: 'button', target: { dataset: { item: 'first' } }, webViewUrl: 'https://example.invalid' };
  assert.equal(page.onShareAppMessage(event).title, 'message-0');
  assert.strictEqual(received, event);
  assert.strictEqual(page.onShareAppMessage(event).promise, promise);
  assert.strictEqual(page.onShareTimeline().promise, promise);
  const click = (testID: string) => {
    const node = page.data.tree[0].children.find((node) => node.testID === testID);
    page.onWeappEvent({ type: 'tap', currentTarget: { dataset: { nodeId: node.id } }, detail: {}, changedTouches: [] });
  };
  click('increment');
  assert.equal(page.onShareAppMessage(event).title, 'message-1');
  assert.equal(page.onShareTimeline().query, 'count=1');
  click('toggle');
  assert.equal(page.onShareAppMessage(event).title, 'override');
  click('toggle');
  assert.equal(page.onShareAppMessage(event).title, 'message-1');
  page.onUnload();
  assert.equal(page.weappShareHandlers.message.size, 0);
  assert.equal(page.weappShareHandlers.timeline.size, 0);
  assert.deepEqual(page.onShareAppMessage(event), {});
  assert.deepEqual(page.onShareTimeline(), {});
});

test('WeappButton maps exact native attributes and preserves RN children, style and identity', () => {
  const element = WeappButton({
    children: 'Authorize',
    title: 'unused title',
    style: { padding: 8 },
    nativeID: 'native-button',
    pointerEvents: 'box-only',
    openType: 'getPhoneNumber|agreePrivacyAuthorization',
    lang: 'zh_CN',
    sessionFrom: 'opaque-session',
    sendMessageTitle: 'Support',
    sendMessagePath: '/pages/home/index',
    sendMessageImg: '/assets/card.png',
    showMessageCard: false,
    appParameter: 'opaque-parameter',
    hoverClass: 'custom-hover',
  });
  const props = element.props as any;
  assert.equal(element.type, 'button');
  assert.equal(props.children, 'Authorize');
  assert.equal(props.testID, 'native-button');
  assert.equal(props.pointerEvents, 'box-only');
  assert.equal(props.style, 'padding-top:8px;padding-right:8px;padding-bottom:8px;padding-left:8px');
  assert.deepEqual(props.attributes, {
    disabled: undefined,
    'hover-class': 'custom-hover',
    'open-type': 'getPhoneNumber|agreePrivacyAuthorization',
    lang: 'zh_CN',
    'session-from': 'opaque-session',
    'send-message-title': 'Support',
    'send-message-path': '/pages/home/index',
    'send-message-img': '/assets/card.png',
    'show-message-card': false,
    'app-parameter': 'opaque-parameter',
  });
  assert.equal(
    (WeappButton({ title: 'Title', testID: 'explicit', nativeID: 'native' }).props as any).children,
    'Title',
  );
  assert.equal((WeappButton({ testID: 'explicit', nativeID: 'native' }).props as any).testID, 'explicit');
});

test('WeappButton forwards native details, including refusal, without treating tap as authorization', () => {
  const received: any[] = [];
  const callback = (event) => received.push(event);
  const props = WeappButton({
    onPress: callback,
    onGetPhoneNumber: callback,
    onGetUserInfo: callback,
    onChooseAvatar: callback,
    onContact: callback,
    onLaunchApp: callback,
    onOpenSetting: callback,
    onError: callback,
  }).props as any;
  const details = {
    getphonenumber: { errMsg: 'getPhoneNumber:fail user deny' },
    getuserinfo: { errMsg: 'getUserInfo:ok', userInfo: { nickName: 'anonymous' } },
    chooseavatar: { avatarUrl: 'wxfile://temporary-avatar' },
    contact: { path: 'pages/home/index', query: { from: 'contact' } },
    launchapp: { errMsg: 'launchApp:ok' },
    opensetting: { authSetting: { 'scope.userLocation': false } },
    error: { errMsg: 'launchApp:fail invalid scene' },
  };
  for (const [type, detail] of Object.entries(details)) {
    props.events[type]({ type, timeStamp: 10, detail, currentTarget: { dataset: { nodeId: '42' } } });
    const event = received.at(-1);
    assert.equal(event.type, type);
    assert.equal(event.timeStamp, 10);
    assert.strictEqual(event.nativeEvent, detail);
    assert.equal(event.target, '42');
  }
  props.events.tap({ type: 'tap', detail: { x: 3, y: 4 }, changedTouches: [{ pageX: 9, pageY: 10 }] });
  assert.deepEqual(received.at(-1).nativeEvent, { pageX: 9, pageY: 10 });
  assert.equal(received.length, 8);
  assert.equal(
    (WeappButton({ disabled: true, onPress: callback, onGetPhoneNumber: callback }).props as any).events,
    undefined,
  );
});

test('WeappButton forwards realtime phone number and privacy authorization attributes and events', () => {
  const received: any[] = [];
  const props = WeappButton({
    openType: 'getRealtimePhoneNumber|agreePrivacyAuthorization',
    phoneNumberNoQuotaToast: false,
    onGetRealtimePhoneNumber: (event) => received.push(event),
    onAgreePrivacyAuthorization: (event) => received.push(event),
  }).props as any;
  assert.equal(props.attributes['open-type'], 'getRealtimePhoneNumber|agreePrivacyAuthorization');
  assert.equal(props.attributes['phone-number-no-quota-toast'], false);
  props.events.getrealtimephonenumber({
    type: 'getrealtimephonenumber',
    timeStamp: 1,
    detail: { code: 'rt-code', errMsg: 'getRealtimePhoneNumber:ok' },
  });
  props.events.agreeprivacyauthorization({
    type: 'agreeprivacyauthorization',
    timeStamp: 2,
    detail: { referrer: 'privacy' },
  });
  assert.equal(received[0].nativeEvent.code, 'rt-code');
  assert.equal(received[1].nativeEvent.referrer, 'privacy');
});
