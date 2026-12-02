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

// This exercises generated artifacts and the web preview, not real WeChat rendering.
test('showcase builds routes and supports interactions in the web preview', async (t) => {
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
  assert.equal(app.pages[0], 'pages/index/index');
  assert.ok(app.pages.includes('pages/detail/_id_'));
  for (const page of ['pages/index/index', 'pages/detail/_id_']) {
    const script = await readFile(join(weapp, `${page}.js`), 'utf8');
    assert.ok(script.trim(), `${page}.js is empty`);
    new Script(script, { filename: `${page}.js` });
    assert.ok((await readFile(join(weapp, `${page}.wxml`), 'utf8')).trim());
  }

  const originalImage = await readFile(swatch);
  const images = [];
  for (const output of [weapp, web]) {
    const matches = (await readdir(join(output, 'assets'))).filter((name) => /^[\da-f]+-swatch\.png$/.test(name));
    assert.equal(matches.length, 1, `expected one swatch image in ${output}`);
    assert.deepEqual(await readFile(join(output, 'assets', matches[0])), originalImage);
    images.push(matches[0]);
  }

  const html = await readFile(join(web, 'index.html'), 'utf8');
  const appJs = await readFile(join(web, 'app.js'), 'utf8');
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /<script src="app\.js"><\/script>/);
  assert.ok(appJs.trim(), 'web app.js is empty');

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
  const settle = async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
    assert.equal(errors.length, 0, `web errors:\n${errors.join('\n')}`);
  };
  const { document, MouseEvent, Event } = dom.window;
  const q = (id) => {
    const element = document.querySelector(`[data-testid="${id}"]`);
    assert.ok(element, `Missing ${id}`);
    return element;
  };
  const click = async (id) => {
    q(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 }));
    await settle();
  };

  dom.window.eval(appJs);
  await settle();
  assert.match(document.body.textContent, /组件功能检查/);
  assert.equal(q('showcase-runtime').textContent, 'WEB 预览');
  assert.equal(q('showcase-section').textContent, '布局');
  assert.ok(q('showcase-scroll').contains(q('layout-box')));
  assert.equal(q('layout-box').style.width, '140px');
  assert.match(q('review-summary').textContent, /正常 0 · 异常 0/);
  for (const [id, title] of [
    ['layout', '布局'], ['visual', '文字与图片'], ['touch', '触摸'], ['input', '输入'],
    ['list', '列表'], ['overlay', '弹层'], ['animation', '动画'], ['api', '设备与生态'], ['route', '路由'],
    ['experimental', '实验组件'],
  ]) assert.equal(q(`tab-${id}`).textContent, title);

  await click('tab-visual');
  assert.equal(q('showcase-section').textContent, '文字与图片');
  const imageSources = [...q('showcase-scroll').querySelectorAll('img')].map((image) => image.getAttribute('src'));
  assert.ok(imageSources.includes(`assets/${images[1]}`), 'web preview should reference the copied swatch');

  await click('tab-touch');
  assert.equal(q('showcase-section').textContent, '触摸');
  assert.match(q('touch-result').textContent, /点击 0 · 长按 0/);
  await click('touch-press');
  assert.match(q('touch-result').textContent, /点击 1 · 长按 0/);
  await click('touch-press');
  assert.match(q('touch-result').textContent, /点击 2 · 长按 0/);
  const markIssue = [...q('touch-press').parentElement.querySelectorAll('span')].find((node) => node.textContent === '异常');
  assert.ok(markIssue, 'manual review control is visible');
  markIssue.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  assert.match(q('review-summary').textContent, /正常 0 · 异常 1/);
  assert.equal(q('tab-touch').textContent, '触摸 !');
  await click('tab-layout');
  await click('tab-touch');
  assert.match(q('review-summary').textContent, /异常 1/);
  await click('reset-section');
  assert.match(q('touch-result').textContent, /点击 0 · 长按 0/);
  assert.match(q('review-summary').textContent, /正常 0 · 异常 0/);

  await click('tab-input');
  assert.equal(q('showcase-section').textContent, '输入');
  assert.equal(document.querySelector('[data-testid="touch-result"]'), null);
  const input = q('input-controlled');
  input.value = '中文 Showcase 42';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  assert.equal(q('input-controlled').value, '中文 Showcase 42');
  assert.equal(q('input-result').textContent, '当前值：中文 Showcase 42 · onChangeText');

  await click('tab-list');
  assert.ok(q('list-empty-placeholder'));
  await click('list-empty-toggle');
  assert.equal(q('list-empty-result').textContent, '当前数据：1 项');
  await click('list-scroll-to-30');
  assert.match(q('list-flat-result').textContent, /索引 30/);

  await click('tab-overlay');
  await click('modal-open');
  await click('modal-inside');
  assert.equal(q('modal-result').textContent, '弹层内容已点击');
  await click('modal-close');
  assert.equal(q('modal-result').textContent, '已关闭弹层');

  await click('tab-animation');
  await click('progress-toggle');
  assert.equal(q('progress-result').textContent, '80%');

  await click('tab-api');
  await click('api-storage-write');
  await settle();
  await click('api-storage-read');
  await settle();
  assert.match(q('api-storage-result').textContent, /showcase probe/);
  await click('api-storage-remove');

  await click('tab-experimental');
  assert.match(q('showcase-scroll').textContent, /VirtualArray/);
  await click('tab-route');
  assert.equal(q('showcase-section').textContent, '路由');
  await click('route-push');
  await settle();
  const detail = q('route-detail-result').textContent;
  assert.match(detail, /id=42\b/);
  assert.match(detail, /source=showcase\b/);
  assert.match(detail, /pathname=\/detail\/42\b/);
  await click('route-back');
  await new Promise((resolve) => setTimeout(resolve, 30));
  await settle();
  assert.equal(q('showcase-section').textContent, '路由');
  assert.match(q('route-current').textContent, /路径：\//);
});
