import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Script } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';

const cli = fileURLToPath(new URL('../bin/react-native-weapp.mjs', import.meta.url));
const appDir = fileURLToPath(new URL('../examples/showcase/routes', import.meta.url));
const swatch = fileURLToPath(new URL('../examples/swatch.png', import.meta.url));
const run = promisify(execFile);
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

test('showcase builds tabs and case routes and supports the web navigation flow', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-showcase-'));
  let dom;
  t.after(async () => {
    dom?.window.close();
    await rm(cwd, { recursive: true, force: true });
  });

  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default ${JSON.stringify({ router: { appDir, initialRoute: '/' }, web: true })};`);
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

  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error.stack ?? String(error)));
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

  dom.window.eval(appJs);
  await settle();
  assert.equal(q('tab-title').textContent, '基础');
  assert.equal(q('tab-index').textContent.includes('基础'), true);
  assert.ok(q('open-layout'));
  assert.ok(q('open-visual'));
  for (const [id, title] of [
    ['tab-interactions', '交互'], ['tab-lists', '列表'], ['tab-platform', '平台'], ['tab-routes', '路由'],
  ]) assert.ok(q(id).textContent.includes(title));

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
  await click('route-push', 180);
  assert.match(q('route-detail-result').textContent, /id=42/);
  assert.match(q('route-detail-result').textContent, /source=showcase/);
  await click('route-back', 180);
  assert.equal(q('detail-title').textContent, '路由');
  await click('detail-back', 120);
  assert.equal(q('tab-title').textContent, '路由');
});
