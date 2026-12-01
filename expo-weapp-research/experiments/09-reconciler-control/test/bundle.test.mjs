import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('the built mini-program Page renders, handles tap and reads wx', (t) => {
  let page;
  let widthReads = 0;
  const payloadBytes = [];
  const sandbox = {
    Page(definition) {
      page = definition;
      page.setData = (data) => {
        payloadBytes.push(Buffer.byteLength(JSON.stringify(data)));
        Object.assign(page.data, data);
      };
    },
    console,
    setTimeout,
    clearTimeout,
    wx: { getWindowInfo() { widthReads++; return { windowWidth: 375 }; } },
  };
  const base = new URL('../dist/pages/index/', import.meta.url);
  const wxml = readFileSync(new URL('./index.wxml', base), 'utf8');
  assert.match(wxml, /bindtap="onTap"/);
  assert.doesNotMatch(wxml, /<web-view\b/);
  runInNewContext(readFileSync(new URL('./index.js', base), 'utf8'), sandbox);
  page.onLoad();
  const content = (node) => node.text ?? node.children.map(content).join('');
  const treeText = () => page.data.tree.map(content).join('');
  assert.match(treeText(), /Count: 0.*Platform: weapp/);

  function tap(label) {
    const button = page.data.tree[0].children.find((node) => node.type === 'view' && content(node) === label);
    assert.ok(button, `missing button ${label}`);
    page.onTap({ currentTarget: { dataset: { id: button.id } } });
  }
  tap('Increment');
  tap('Increment');
  assert.match(treeText(), /Count: 2/);
  tap('Read wx.getWindowInfo');
  assert.match(treeText(), /Native width: 375/);
  assert.equal(widthReads, 1);
  assert.equal(payloadBytes.length, 4);
  t.diagnostic(`setData bytes: ${payloadBytes.join(', ')}`);
  page.onUnload();
  assert.equal(page.data.tree.length, 0);
});
