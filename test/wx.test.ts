import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WeappButton, login, checkSession } from '../src/wx.js';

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
    login(options) { calls.push(options); options.success({ code: 'one-use-code', openid: 'not-public', session_key: 'not-public' }); },
  });
  assert.equal(await login(), 'one-use-code');
  assert.deepEqual(Object.keys(calls[0]).sort(), ['fail', 'success']);
  assert.equal(await login({ timeout: 5000 }), 'one-use-code');
  assert.equal(calls[1].timeout, 5000);
});

test('login rejects empty or invalid native codes and preserves native failures', async (t) => {
  let result: any = {};
  let failure: any;
  provideWx(t, { login(options) { failure ? options.fail(failure) : options.success(result); } });
  for (result of [{}, { code: '' }, { code: 123 }]) {
    await assert.rejects(login(), /no login code/);
  }
  failure = { errMsg: 'login:fail network', errno: 100 };
  await assert.rejects(login(), (error) => error === failure);
});

test('checkSession resolves only native success and preserves expired-session failure', async (t) => {
  let failure: any;
  let received: any;
  provideWx(t, {
    checkSession(options) { received = options; failure ? options.fail(failure) : options.success({ errMsg: 'checkSession:ok' }); },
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
    provideWx(t, {
      login() { assert.fail('Web must not call wx.login'); },
      checkSession() { assert.fail('Web must not call wx.checkSession'); },
    }, true);
    await assert.rejects(login(), /unavailable/);
    await assert.rejects(checkSession(), /unavailable/);
  });
});

test('WeappButton maps exact native attributes and preserves RN children, style and identity', () => {
  const element = WeappButton({
    children: 'Authorize', title: 'unused title', style: { padding: 8 }, nativeID: 'native-button',
    pointerEvents: 'box-only', openType: 'getPhoneNumber|agreePrivacyAuthorization', lang: 'zh_CN',
    sessionFrom: 'opaque-session', sendMessageTitle: 'Support', sendMessagePath: '/pages/home/index',
    sendMessageImg: '/assets/card.png', showMessageCard: false, appParameter: 'opaque-parameter', hoverClass: 'custom-hover',
  });
  const props = element.props as any;
  assert.equal(element.type, 'button');
  assert.equal(props.children, 'Authorize');
  assert.equal(props.testID, 'native-button');
  assert.equal(props.pointerEvents, 'box-only');
  assert.equal(props.style, 'padding-top:8px;padding-right:8px;padding-bottom:8px;padding-left:8px');
  assert.deepEqual(props.attributes, {
    disabled: undefined, 'hover-class': 'custom-hover', 'open-type': 'getPhoneNumber|agreePrivacyAuthorization',
    lang: 'zh_CN', 'session-from': 'opaque-session', 'send-message-title': 'Support',
    'send-message-path': '/pages/home/index', 'send-message-img': '/assets/card.png',
    'show-message-card': false, 'app-parameter': 'opaque-parameter',
  });
  assert.equal((WeappButton({ title: 'Title', testID: 'explicit', nativeID: 'native' }).props as any).children, 'Title');
  assert.equal((WeappButton({ testID: 'explicit', nativeID: 'native' }).props as any).testID, 'explicit');
});

test('WeappButton forwards native details, including refusal, without treating tap as authorization', () => {
  const received: any[] = [];
  const callback = (event) => received.push(event);
  const props = WeappButton({
    onPress: callback, onGetPhoneNumber: callback, onGetUserInfo: callback, onChooseAvatar: callback,
    onContact: callback, onLaunchApp: callback, onOpenSetting: callback, onError: callback,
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
  assert.equal((WeappButton({ disabled: true, onPress: callback, onGetPhoneNumber: callback }).props as any).events, undefined);
});
