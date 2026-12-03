import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const benchmark = fileURLToPath(new URL('.', import.meta.url));
const control = resolve(benchmark, '../09-reconciler-control');
const rows = createRequire(import.meta.url)('./workload/rows.js');

function node(directory, ...args) {
  execFileSync(process.execPath, args, { cwd: directory });
}

function loadMiniProgram(project) {
  let page;
  const writes = [];
  let latestReport;
  const context = createContext({
    App() {},
    Page(definition) { page = definition; },
    console: {
      ...console,
      info(label, value) {
        assert.equal(label, '[expo-weapp-benchmark]');
        latestReport = JSON.parse(value);
      },
    },
    performance, setTimeout, clearTimeout,
  });
  const modules = new Map();

  function load(file) {
    if (!modules.has(file)) {
      const module = { exports: {} };
      modules.set(file, module);
      const body = readFileSync(file, 'utf8');
      const run = runInContext(`(function (require, module, exports) {\n${body}\n})`, context, { filename: file });
      run((name) => load(resolve(dirname(file), name.endsWith('.js') ? name : name + '.js')), module, module.exports);
    }
    return modules.get(file).exports;
  }

  load(join(project, 'app.js'));
  load(join(project, 'pages/index/index.js'));
  page.setData = function (payload, callback) {
    writes.push(Buffer.byteLength(JSON.stringify(payload)));
    Object.assign(this.data, payload);
    callback?.call(this);
  };
  page.onLoad();
  page.onReady();
  return { page, writes, report: () => latestReport };
}

function tapControl(page, title) {
  const button = page.data.tree[0].children.find((node) => node.type === 'view' && text(node) === title);
  assert.ok(button, `missing ${title}`);
  page.onTap({ currentTarget: { dataset: { id: button.id } } });
}

function text(node) {
  return node.text ?? node.children.map(text).join('');
}

test('the instrumented native and Reconciler builds record the same workload', (t) => {
  node(benchmark, 'build-native.mjs');
  node(control, 'build.mjs', 'benchmark');
  node(control, 'build.mjs', 'benchmark', '--dev');
  const temp = mkdtempSync(join(tmpdir(), 'expo-weapp-benchmark-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  for (const [variant, input] of [
    ['native', join(benchmark, 'dist-native')],
    ['control-production', join(control, 'dist-benchmark')],
    ['control-development', join(control, 'dist-benchmark-dev')],
  ]) {
    const trace = join(temp, variant);
    node(benchmark, 'instrument.mjs', input, trace);
    const { page, writes, report } = loadMiniProgram(trace);
    if (variant === 'native') {
      page.increment();
      page.showList();
      assert.equal(page.data.count, 1);
      assert.deepEqual(Array.from(page.data.rows), rows);
    } else {
      tapControl(page, 'Increment');
      tapControl(page, 'Show 100 rows');
      assert.equal(text(page.data.tree[0].children[0]), 'Count: 1');
      const list = page.data.tree[0].children.at(-1);
      assert.deepEqual(Array.from(list.children, text), rows);
    }

    const samples = report();
    assert.deepEqual(samples.map(({ action }) => action), ['initial', 'increment', 'show-list']);
    assert.ok(samples[0].appEntryToReadyMs >= samples[0].pageLoadToReadyMs);
    const records = samples.flatMap((sample) => sample.writes);
    assert.deepEqual(records.map(({ bytes }) => bytes), writes);
    assert.ok(records.every(({ scope, offsetMs, callbackMs }) => scope === 'page' && callbackMs >= offsetMs));
    t.diagnostic(`${variant}: ${samples.map(({ action, writes }) =>
      `${action} ${writes.length} writes / ${writes.reduce((sum, write) => sum + write.bytes, 0)} bytes`).join(', ')}`);
  }
});

test('component instrumentation preserves attachment, receiver and asynchronous callback attribution', () => {
  const recorder = createRequire(import.meta.url)('./recorder.js');
  const originalInfo = console.info;
  try {
    console.info = () => {};
    let registered;
    const context = { setData(payload, done) { this.done = done; return payload; } };
    recorder.wrapComponent((definition) => { registered = definition; })({
      lifetimes: { attached(name) { this.name = name; } },
    });
    recorder.start();
    globalThis.expoWeappBenchmark.begin('first');
    registered.lifetimes.attached.call(context, 'child');
    const payload = { title: '😀' };
    assert.equal(context.setData(payload, function () { assert.equal(this.name, 'child'); }), payload);
    globalThis.expoWeappBenchmark.begin('second');
    context.done();

    const [first, second] = recorder.snapshot();
    assert.equal(first.action, 'first');
    assert.equal(first.writes[0].scope, 'component');
    assert.equal(first.writes[0].bytes, Buffer.byteLength(JSON.stringify(payload)));
    assert.ok(first.writes[0].callbackMs >= first.writes[0].offsetMs);
    assert.deepEqual(second.writes, []);
  } finally {
    delete globalThis.expoWeappBenchmark;
    console.info = originalInfo;
  }
});
