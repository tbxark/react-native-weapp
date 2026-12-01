import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('native baseline registers a Page and updates its setData payloads', (t) => {
  const updates = [];
  const sandbox = {
    Page(page) {
      sandbox.page = page;
      page.setData = (data) => {
        updates.push(data);
        Object.assign(page.data, data);
      };
    },
    wx: { getWindowInfo: () => ({ windowWidth: 375 }) },
  };
  const source = readFileSync(new URL('./native/pages/index/index.js', import.meta.url), 'utf8');
  runInNewContext(source, sandbox);
  sandbox.page.increment();
  sandbox.page.increment();
  sandbox.page.readWidth();
  assert.deepEqual(updates.map((update) => ({ ...update })), [{ count: 1 }, { count: 2 }, { width: 375 }]);
  t.diagnostic(`setData bytes: ${updates.map((update) => Buffer.byteLength(JSON.stringify(update))).join(', ')}`);
});
