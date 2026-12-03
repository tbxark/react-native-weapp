import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Script, runInNewContext } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const appDir = fileURLToPath(new URL('../examples/showcase/routes', import.meta.url));
const swatch = fileURLToPath(new URL('../examples/swatch.png', import.meta.url));
const run = promisify(execFile);
const tick = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('showcase builds tabs and case routes and supports the web navigation flow', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-showcase-'));
  let dom;
  t.after(async () => {
    dom?.window.close();
    await rm(cwd, { recursive: true, force: true });
  });

  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    `export default ${JSON.stringify({ router: { appDir, initialRoute: '/' }, web: true })};`,
  );
  await run(process.execPath, [cli, configFile], { cwd, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });

  const weapp = join(cwd, 'dist-weapp');
  const web = join(cwd, 'dist-web');
  const app = JSON.parse(await readFile(join(weapp, 'app.json'), 'utf8'));
  for (const page of ['pages/index/index', 'pages/case/_id_', 'pages/detail/_id_']) {
    assert.ok(app.pages.includes(page), `missing page ${page}`);
    const script = await readFile(join(weapp, `${page}.js`), 'utf8');
    assert.ok(script.trim(), `${page}.js is empty`);
    new Script(script, { filename: `${page}.js` });
    assert.ok((await readFile(join(weapp, `${page}.wxml`), 'utf8')).trim());
  }
  for (const page of ['pages/interactions/index', 'pages/lists/index', 'pages/platform/index', 'pages/routes/index']) {
    assert.ok(!app.pages.includes(page), `tab page ${page} should render in the shared host page`);
  }

  const originalImage = await readFile(swatch);
  for (const output of [weapp, web]) {
    const matches = (await readdir(join(output, 'assets'))).filter((name) => /^[\da-f]+-swatch\.png$/.test(name));
    assert.equal(matches.length, 1, `expected one swatch image in ${output}`);
    assert.deepEqual(await readFile(join(output, 'assets', matches[0])), originalImage);
  }

  const html = await readFile(join(web, 'index.html'), 'utf8');
  const appJs = await readFile(join(web, 'app.js'), 'utf8');
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /<script src="app\.js"><\/script>/);

  const errors: any[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error: any) => errors.push(error.stack ?? String(error)));
  virtualConsole.on('error', (...args) => errors.push(args.map(String).join(' ')));
  dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/', virtualConsole });
  dom.window.addEventListener('error', (event) => {
    errors.push(event.error?.stack ?? event.message);
    event.preventDefault();
  });
  dom.window.addEventListener('unhandledrejection', (event) => {
    errors.push(event.reason?.stack ?? String(event.reason));
    event.preventDefault();
  });
  const settle = async (delay = 0) => {
    await Promise.resolve();
    await tick(delay);
    await Promise.resolve();
    assert.equal(errors.length, 0, `web errors:\n${errors.join('\n')}`);
  };
  const { document, MouseEvent, Event } = dom.window;
  const q = (id) => {
    const element = document.querySelector(`[data-testid="${id}"]`);
    assert.ok(element, `Missing ${id}`);
    return element;
  };
  const click = async (id, delay = 80) => {
    q(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 }));
    await settle(delay);
  };
  const waitForText = async (id, expected) => {
    const element = q(id);
    if (element.textContent === expected) return;
    await new Promise<void>((resolve, reject) => {
      const observer = new dom.window.MutationObserver(() => {
        if (element.textContent !== expected) return;
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      });
      const timer = setTimeout(() => {
        observer.disconnect();
        reject(new Error(`${id} expected ${expected}, received ${element.textContent}`));
      }, 2000);
      observer.observe(element, { childList: true, characterData: true, subtree: true });
    });
  };

  dom.window.eval(appJs);
  await settle();
  assert.equal(q('tab-title').textContent, '基础');
  assert.equal(q('tab-index').textContent.includes('基础'), true);
  assert.ok(q('open-layout'));
  assert.ok(q('open-visual'));
  for (const [id, title] of [
    ['tab-weapp', '微信'],
    ['tab-interactions', '交互'],
    ['tab-lists', '列表'],
    ['tab-platform', '平台'],
    ['tab-routes', '路由'],
  ])
    assert.ok(q(id).textContent.includes(title));

  await click('open-layout');
  assert.equal(q('detail-title').textContent, '布局');
  assert.match(q('review-summary').textContent, /正常 0 · 异常 0/);
  await click('layout-toggle', 350);
  assert.match(q('layout-result').textContent, /220 × 64/);
  const issueButton = [...document.querySelectorAll('span')].find((node) => node.textContent === '异常');
  assert.ok(issueButton);
  issueButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  assert.match(q('review-summary').textContent, /异常 1/);
  await click('detail-back', 120);
  assert.equal(q('tab-title').textContent, '基础');
  await click('open-layout');
  assert.match(q('review-summary').textContent, /异常 1/, 'marks survive route remount');
  await click('reset-section');
  assert.match(q('review-summary').textContent, /正常 0 · 异常 0/);
  await click('detail-back', 120);

  await click('tab-weapp');
  assert.equal(q('tab-title').textContent, '微信');
  await click('open-wx-open');
  assert.equal(q('detail-title').textContent, '开放能力');
  await click('wx-login', 0);
  await waitForText('wx-login-result', '失败：wx.login is unavailable outside a supported WeChat Mini Program.');
  assert.equal(q('wx-phone').getAttribute('data-weapp-open-type'), 'getPhoneNumber');
  await click('wx-avatar');
  assert.equal(q('wx-avatar-result').textContent, '已点击；Web 预览不派发 onChooseAvatar');
  await click('wx-get-setting', 0);
  await waitForText('wx-setting-result', '失败：wx.getSetting 不可用（Web 预览或基础库过低）');
  await click('detail-back', 120);
  await click('open-wx-device');
  assert.equal(q('detail-title').textContent, '设备能力');
  await click('wx-clipboard-write', 0);
  await waitForText(
    'wx-clipboard-result',
    '失败：[react-native-weapp] expo-clipboard.setClipboardData is unavailable: Web preview does not access the clipboard',
  );
  await click('wx-location-current', 0);
  await waitForText(
    'wx-location-result',
    '失败：[react-native-weapp] expo-location.getLocation is unavailable: Web preview does not access device location',
  );
  await click('detail-back', 120);
  await click('open-wx-host');
  assert.equal(q('wx-env-result').textContent, '无 wx：Web 预览不提供微信宿主信息');
  assert.equal(q('wx-stack-result').textContent, 'Web 预览使用 hash 路由，没有小程序页面栈');
  await click('detail-back', 120);
  assert.equal(q('tab-title').textContent, '微信');

  await click('tab-interactions');
  assert.equal(q('tab-title').textContent, '交互');
  await click('open-touch');
  assert.equal(q('detail-title').textContent, '触摸');
  await click('touch-press');
  assert.match(q('touch-result').textContent, /点击 1/);
  await click('touch-inner');
  assert.match(q('nested-result').textContent, /inner 1 · outer 0/);
  await click('detail-back', 120);
  assert.equal(q('tab-title').textContent, '交互');

  await click('open-input');
  assert.equal(q('detail-title').textContent, '输入');
  const input = q('input-controlled');
  input.value = '中文 Showcase';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  assert.match(q('input-result').textContent, /中文 Showcase/);

  const appointmentDate = q('appointment-date');
  const appointmentTime = q('appointment-time');
  assert.equal(appointmentDate.min, '2026-01-01');
  assert.equal(appointmentDate.max, '2026-12-31');
  assert.equal(appointmentDate.value, '2026-01-15');
  assert.equal(appointmentTime.value, '09:30');
  appointmentDate.value = '2026-05-21';
  appointmentDate.dispatchEvent(new Event('change', { bubbles: true }));
  assert.match(q('appointment-result').textContent, /2026-05-21 09:30 · 已选择日期/);
  appointmentTime.value = '16:45';
  appointmentTime.dispatchEvent(new Event('change', { bubbles: true }));
  assert.match(q('appointment-result').textContent, /2026-05-21 16:45 · 已选择时间/);
  q('appointment-lock').click();
  assert.equal(appointmentDate.disabled, true);
  assert.equal(appointmentTime.disabled, true);
  await click('appointment-reset', 0);
  assert.equal(appointmentDate.disabled, false);
  assert.match(q('appointment-result').textContent, /2026-01-15 09:30 · 已重置/);
  await click('detail-back', 120);

  await click('tab-platform');
  assert.equal(q('tab-title').textContent, '平台');
  let hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  await click('open-api');
  assert.equal(q('detail-title').textContent, '设备与生态');
  assert.match(q('api-device-result').textContent, /AppState：active/);
  hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.match(q('api-device-events-result').textContent, /AppState change：background/);
  hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.match(q('api-device-events-result').textContent, /AppState change：active/);
  await click('api-storage-write', 150);
  await click('api-storage-read', 150);
  assert.match(q('api-storage-result').textContent, /showcase probe/);
  await click('api-storage-remove');

  await click('remote-asset-load', 0);
  assert.match(q('remote-asset-result').textContent, /请输入有效的 HTTPS 图片地址/);
  const remoteAddress = q('remote-asset-url');
  remoteAddress.value = 'https://example.test/cover.png';
  remoteAddress.dispatchEvent(new Event('input', { bubbles: true }));
  await click('remote-asset-load', 0);
  await waitForText('remote-asset-result', '等待图片显示');
  assert.match(q('remote-asset-uri').textContent, /浏览器图片地址 · https:\/\/example\.test\/cover\.png/);
  const networkImage = q('remote-asset-image');
  assert.equal(networkImage.getAttribute('src'), remoteAddress.value);
  networkImage.dispatchEvent(new Event('error'));
  assert.equal(q('remote-asset-result').textContent, '图片显示失败');
  await click('remote-asset-load', 0);
  await waitForText('remote-asset-result', '等待图片显示');
  q('remote-asset-image').dispatchEvent(new Event('load'));
  assert.equal(q('remote-asset-result').textContent, '图片已加载');
  await click('detail-back', 120);

  await click('open-animation');
  const scroll = q('animation-header-scroll');
  const header = q('animation-header');
  scroll.scrollTop = 160;
  scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
  assert.equal(header.style.transform, 'translateY(-40px)');
  scroll.scrollTop = 150;
  scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
  assert.equal(header.style.transform, 'translateY(-30px)');
  await click('detail-back', 120);

  await click('tab-routes');
  assert.equal(q('tab-title').textContent, '路由');
  await click('open-route');
  assert.equal(q('detail-title').textContent, '路由');
  await click('entry-read', 0);
  await waitForText('entry-initial', '当前环境没有微信冷启动入口');
  const entryLabel = q('entry-label');
  entryLabel.value = 'a+b & 宝?';
  entryLabel.dispatchEvent(new Event('input', { bubbles: true }));
  assert.match(
    q('entry-encoded').textContent,
    /weapp:\/\/\/pages\/case\/_id_\?id=route&label=a%2Bb%20%26%20%E5%AE%9D%3F/,
  );
  assert.equal(q('entry-decoded').textContent, '解码后的标签 · a+b & 宝?');
  await click('route-push', 180);
  assert.match(q('route-detail-result').textContent, /id=42/);
  assert.match(q('route-detail-result').textContent, /source=showcase/);
  await click('route-back', 180);
  assert.equal(q('detail-title').textContent, '路由');
  await click('detail-back', 120);
  assert.equal(q('tab-title').textContent, '路由');
});

// Loads a compiled case page with a fake wx, following router-integration.test.ts, including rn-segment instances.
function loadCasePage(output: string, id: string, wx: any, pages: { route: string }[]) {
  const modules = new Map<string, any>();
  let pageDefinition: any;
  let component: any;
  const load = (path: string): any => {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (request: string) => load(resolve(dirname(path), request)),
        Page: (definition: any) => {
          pageDefinition = definition;
        },
        Component: (definition: any) => {
          component = definition;
        },
        console,
        wx,
        getCurrentPages: () => pages,
        setTimeout,
        clearTimeout,
        queueMicrotask,
      },
      { filename: path },
    );
    return module.exports;
  };
  load(join(output, 'components/rn-segment/index.js'));
  load(join(output, 'pages/case/_id_.js'));
  const instances = new Map<string, any>();
  const query = () => ({
    select() {
      return this;
    },
    boundingClientRect() {
      return this;
    },
    exec(callback: any) {
      queueMicrotask(() => callback([]));
    },
  });
  const assign = (target: any, change: any) => {
    for (const [path, value] of Object.entries(change)) {
      const parts = path.match(/\w+/g)!;
      const property = parts.pop()!;
      parts.reduce((current: any, key) => current[key], target.data)[property] = structuredClone(value);
    }
  };
  const sync = () => {
    const walk = (tree: any[]) => {
      for (const node of tree) {
        walk(node.children ?? []);
        if (!node.segment || instances.has(node.id)) continue;
        const instance = {
          properties: { segment: node.id },
          data: { tree: [] },
          createSelectorQuery: query,
          setData(change: any, callback?: any) {
            assign(this, change);
            sync();
            if (callback) queueMicrotask(() => callback.call(this));
          },
          ...component.methods,
        };
        instances.set(node.id, instance);
        component.lifetimes.attached.call(instance);
        walk(instance.data.tree);
      }
    };
    walk(page.data.tree);
  };
  const page: any = {
    ...pageDefinition,
    route: 'pages/case/_id_',
    options: { id },
    data: { tree: [] },
    createSelectorQuery: query,
    setData(change: any, callback?: any) {
      assign(this, change);
      sync();
      if (callback) queueMicrotask(() => callback.call(this));
    },
  };
  page.onLoad({ id });
  const all = (tree: any[]): any[] =>
    tree.flatMap((node) => [
      node,
      ...all(node.children ?? []),
      ...(node.segment && instances.has(node.id) ? all(instances.get(node.id).data.tree) : []),
    ]);
  const node = (testID: string) => {
    const found = all(page.data.tree).find((entry) => entry.testID === testID);
    assert.ok(found, `Missing ${testID}`);
    return found;
  };
  const text = (testID: string) =>
    all([node(testID)])
      .map((entry) => entry.text ?? '')
      .join('');
  let timeStamp = 0;
  const send = async (testID: string, type = 'tap', detail: any = {}) => {
    const target = node(testID);
    const owner = [...instances.values()].find((instance) => all(instance.data.tree).includes(target)) ?? page;
    owner.onWeappEvent({
      type,
      detail,
      timeStamp: ++timeStamp,
      currentTarget: { dataset: { nodeId: String(target.id) } },
    });
    for (let index = 0; index < 4; index++) await tick();
  };
  return {
    page,
    node,
    text,
    send,
    exists: (testID: string) => all(page.data.tree).some((entry) => entry.testID === testID),
  };
}

test('showcase WeChat cases call wx APIs and hide credentials in the Mini Program build', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-showcase-wx-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default ${JSON.stringify({ router: { appDir, initialRoute: '/' } })};`);
  await run(process.execPath, [cli, configFile], { cwd, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  const output = join(cwd, 'dist-weapp');

  const calls: string[] = [];
  let networkListener: any;
  const ok =
    (name: string, result: any = {}) =>
    (options: any = {}) => {
      calls.push(name);
      options.success?.(typeof result === 'function' ? result(options) : result);
    };
  let clipboard = '';
  const wx = {
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenWidth: 390,
      screenHeight: 844,
      pixelRatio: 3,
      statusBarHeight: 47,
      safeArea: { top: 47, left: 0, right: 390, bottom: 810, width: 390, height: 763 },
    }),
    onWindowResize() {},
    offWindowResize() {},
    login: ok('login', { code: 'secret-login-code' }),
    checkSession: ok('checkSession'),
    getSetting: ok('getSetting', { authSetting: { 'scope.userLocation': true, 'scope.camera': false } }),
    authorize: ok('authorize'),
    getPrivacySetting: ok('getPrivacySetting', {
      needAuthorization: true,
      privacyContractName: '《示例隐私保护指引》',
    }),
    setClipboardData: ok('setClipboardData', (options: any) => {
      clipboard = options.data;
      return {};
    }),
    getClipboardData: ok('getClipboardData', () => ({ data: clipboard })),
    getLocation: ok('getLocation', { latitude: 31.2304, longitude: 121.4737, horizontalAccuracy: 12.4, speed: -1 }),
    scanCode: ok('scanCode', { scanType: 'QR_CODE', result: 'https://example.com/qr' }),
    getNetworkType: ok('getNetworkType', { networkType: 'wifi', signalStrength: 3 }),
    onNetworkStatusChange: (listener: any) => {
      networkListener = listener;
    },
    offNetworkStatusChange: (listener: any) => {
      if (listener === networkListener) networkListener = undefined;
    },
    getAccountInfoSync: () => ({ miniProgram: { appId: 'wx-showcase', envVersion: 'develop', version: '' } }),
    getAppBaseInfo: () => ({ SDKVersion: '2.25.0', version: '8.0.50', language: 'zh_CN' }),
    getDeviceInfo: () => ({ brand: 'devtools', model: 'iPhone 12', system: 'iOS 16.0', platform: 'devtools' }),
    getLaunchOptionsSync: () => ({ scene: 1001, path: 'pages/index/index' }),
    getEnterOptionsSync: () => ({ scene: 1011, path: 'pages/case/_id_' }),
    showModal: ok('showModal', { confirm: true, content: '你好' }),
  };
  const pages = [{ route: 'pages/index/index' }, { route: 'pages/case/_id_' }];

  const open = loadCasePage(output, 'wx-open', wx, pages);
  assert.equal(open.text('detail-title'), '开放能力');
  await open.send('wx-login');
  assert.equal(open.text('wx-login-result'), '已获得登录 code：17 字符（内容已隐藏，未发送）');
  await open.send('wx-check-session');
  assert.match(open.text('wx-login-result'), /checkSession 成功/);
  assert.equal(open.node('wx-phone').attributes['open-type'], 'getPhoneNumber');
  await open.send('wx-phone', 'getphonenumber', {
    errMsg: 'getPhoneNumber:ok',
    code: 'secret-phone-code',
    encryptedData: 'cipher',
  });
  assert.equal(
    open.text('wx-phone-result'),
    'errMsg：getPhoneNumber:ok\n手机号 code：存在（17 字符，已隐藏）\nencryptedData：存在（6 字符，已隐藏）',
  );
  assert.equal(open.exists('wx-avatar-image'), false);
  await open.send('wx-avatar', 'chooseavatar', { avatarUrl: 'wxfile://tmp/avatar.png' });
  assert.equal(open.node('wx-avatar-image').attributes.src, 'wxfile://tmp/avatar.png');
  await open.send('wx-contact', 'contact', { path: 'pages/index/index', query: { from: 'card' } });
  assert.match(open.text('wx-contact-result'), /path=pages\/index\/index；query=\{"from":"card"\}/);
  await open.send('wx-get-setting');
  assert.equal(open.text('wx-setting-result'), '位置：已允许\n摄像头：已拒绝');
  await open.send('wx-open-setting', 'opensetting', { authSetting: {} });
  assert.match(open.text('wx-setting-result'), /尚无授权记录/);
  await open.send('wx-privacy-read');
  assert.equal(open.text('wx-privacy-result'), '需要用户同意：是\n协议名称：《示例隐私保护指引》');
  await open.send('wx-privacy-open');
  assert.match(open.text('wx-privacy-result'), /wx\.openPrivacyContract 不可用/);
  open.page.onUnload();

  const device = loadCasePage(output, 'wx-device', wx, pages);
  await device.send('wx-clipboard-write');
  assert.match(device.text('wx-clipboard-result'), /setStringAsync 返回 true/);
  await device.send('wx-clipboard-read');
  assert.equal(device.text('wx-clipboard-result'), '读取到："react-native-weapp 剪贴板测试"');
  await device.send('wx-clipboard-html');
  assert.match(device.text('wx-clipboard-result'), /失败：.*only plain text is supported/);
  await device.send('wx-location-permission');
  assert.equal(device.text('wx-location-permission-result'), '状态：granted；granted：true；可再次请求：true');
  await device.send('wx-location-current');
  assert.match(
    device.text('wx-location-result'),
    /^纬度 31\.230400，经度 121\.473700（WGS84）\n水平精度：±12 米；速度：未知/,
  );
  await device.send('wx-scan');
  assert.equal(device.text('wx-scan-result'), '类型：QR_CODE\n内容：https://example.com/qr');
  await device.send('wx-network-read');
  assert.ok(networkListener, 'network listener registered on mount');
  networkListener({ isConnected: false, networkType: 'none' });
  for (let index = 0; index < 4; index++) await tick();
  assert.equal(device.text('wx-network-result'), '网络类型：wifi；信号强度：3\n收到网络变化：none，未连接');
  device.page.onUnload();
  assert.equal(networkListener, undefined, 'network listener removed on unload');

  const host = loadCasePage(output, 'wx-host', wx, pages);
  assert.match(host.text('wx-env-result'), /开发版 （无版本号） · wx-showcase/);
  assert.match(host.text('wx-env-result'), /冷启动：场景 1001/);
  assert.match(host.text('wx-env-versions'), /✓ chooseAvatar 头像 \/ 新版手机号 code（2\.21\.2\+）/);
  assert.match(host.text('wx-env-versions'), /✗ 隐私接口与隐私组合按钮（2\.32\.3\+）/);
  assert.equal(host.text('wx-stack-result'), '当前 2 / 10 层\n1. pages/index/index\n2. pages/case/_id_');
  await host.send('wx-ui-modal');
  assert.equal(host.text('wx-ui-result'), '点击确认，输入："你好"');
  host.page.onUnload();
  assert.deepEqual(
    calls.filter((name) => name === 'login'),
    ['login'],
  );
});
