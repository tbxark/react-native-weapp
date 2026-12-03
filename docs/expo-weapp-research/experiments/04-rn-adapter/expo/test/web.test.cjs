const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const test = require('node:test');
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');

const layout = process.env.EXPO_PUBLIC_DEMO === 'layout';
const dir = resolve(__dirname, layout ? '../dist-layout' : '../dist');
const origin = 'https://poc.test';

class ExportAssets extends ResourceLoader {
  fetch(src) {
    const url = new URL(src);
    assert.equal(url.origin, origin);
    return readFile(resolve(dir, `.${url.pathname}`));
  }
}

test(`the exported Expo Web bundle renders the shared ${layout ? 'layout' : 'counter'} and processes browser events`, async (t) => {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error.message));
  virtualConsole.on('error', (error) => errors.push(String(error)));
  const html = await readFile(resolve(dir, 'index.html'), 'utf8');
  const { window } = new JSDOM(html, {
    url: origin,
    runScripts: 'dangerously',
    resources: new ExportAssets(),
    pretendToBeVisual: true,
    virtualConsole,
  });
  t.after(() => window.close());
  const root = window.document.getElementById('root');
  async function waitFor(pattern) {
    const deadline = Date.now() + 3000;
    while (!pattern.test(root.textContent) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.deepEqual(errors, []);
    assert.match(root.textContent, pattern);
  }
  function press(label) {
    const target = [...root.querySelectorAll('div')].find((element) => element.textContent === label);
    assert.ok(target);
    for (const type of ['mousedown', 'mouseup', 'click']) {
      target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0 }));
    }
  }
  if (layout) {
    await waitFor(/经营概览.*¥2,486.*6 笔订单/);
    press('本周');
    await waitFor(/¥16,842/);
    press('仅看备餐中');
    await waitFor(/2 笔订单.*手冲埃塞俄比亚日晒咖啡/);
    assert.doesNotMatch(root.textContent, /冰美式/);
  } else {
    await waitFor(/Count: 0.*Platform: web/);
    assert.doesNotMatch(root.textContent, /Read wx/);
    press('Increment');
    await waitFor(/Count: 1/);
  }
});
