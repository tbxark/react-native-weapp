import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  applyPatch,
  collectPairs,
  createFrameClock,
  distribution,
  parseArgs,
  payloadBytes,
  runBenchmark,
  validateOptions,
} from '../scripts/benchmark-rendering.js';
import { metricBytes } from '../packages/runtime/src/runtime/metrics.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const script = fileURLToPath(new URL('../scripts/benchmark-rendering.ts', import.meta.url));
const exec = promisify(execFile);

async function fingerprints(): Promise<any> {
  const source = createHash('sha256');
  async function addDirectory(directory?, prefix = ''): Promise<any> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name);
      const name = join(prefix, entry.name);
      if (entry.isDirectory()) await addDirectory(path, name);
      else if (entry.isFile())
        source
          .update(name)
          .update('\0')
          .update(await readFile(path));
    }
  }
  const packages = ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web'];
  for (const directory of ['src', 'types', ...packages.map((name) => `packages/${name}/src`)]) {
    await addDirectory(join(root, directory), directory);
  }
  for (const file of [
    script,
    fileURLToPath(new URL('../scripts/benchmark-rendering-fixture.tsx', import.meta.url)),
    fileURLToPath(import.meta.url),
    join(root, 'package.json'),
    join(root, 'pnpm-workspace.yaml'),
    ...packages.map((name) => join(root, 'packages', name, 'package.json')),
  ]) {
    source
      .update(file)
      .update('\0')
      .update(await readFile(file));
  }
  return {
    source: source.digest('hex'),
    lock: createHash('sha256')
      .update(await readFile(join(root, 'pnpm-lock.yaml')))
      .digest('hex'),
  };
}

let beforeTests;
before(async () => {
  beforeTests = await fingerprints();
});
after(async () => {
  assert.deepEqual(await fingerprints(), beforeTests, 'source or lock changed during tests');
});

test('UTF-8 payload sizes, percentiles and isolated patch application', () => {
  const patch = { 'tree[0].children[0].text': '中🙂' };
  assert.equal(payloadBytes(patch), Buffer.byteLength(JSON.stringify(patch), 'utf8'));
  assert.equal(metricBytes(patch), payloadBytes(patch));
  assert.equal(metricBytes({ value: '\ud800' }), payloadBytes({ value: '\ud800' }));
  assert.ok(payloadBytes(patch) > JSON.stringify(patch).length);
  assert.deepEqual(distribution([]), { n: 0, p50: null, p95: null });
  assert.deepEqual(distribution([40, 10, 30, 20]), { n: 4, p50: 20, p95: 40 });
  const data = { tree: [{ children: [{ text: 'before' }] }] };
  applyPatch(data, patch);
  assert.equal(data.tree[0].children[0].text, '中🙂');
  const replacement: any = { tree: [{ children: [] }] };
  applyPatch(data, replacement);
  replacement.tree[0].children.push('changed');
  assert.deepEqual(data.tree, [{ children: [] }]);
});

test('frame clock freezes ordinary timers, drains due work and resets between pages', () => {
  const clock = createFrameClock();
  const epoch = clock.Date.now();
  const callbacks: number[] = [];
  clock.setTimeout(() => callbacks.push(100000), 100000);
  const cancelled = clock.setTimeout(() => callbacks.push(-1), 16);
  clock.clearTimeout(cancelled);
  clock.setTimeout(() => callbacks.push(0), 0);
  assert.equal(clock.elapsed(), 0);
  assert.equal(callbacks.length, 0);
  assert.equal(clock.flushCurrentTimers(), 0);
  assert.deepEqual(callbacks, [0]);
  assert.equal(clock.elapsed(), 0);
  clock.setTimeout(() => {
    callbacks.push(clock.elapsed());
    clock.setTimeout(() => callbacks.push(32), 16);
  }, 16);
  assert.equal(clock.advanceFrame(), 1);
  assert.deepEqual(callbacks, [0, 16]);
  assert.equal(clock.Date.now(), epoch + 16);
  assert.equal(new clock.Date().getTime(), epoch + 16);
  assert.equal(new clock.Date(123).getTime(), 123);
  assert.equal(clock.pendingFrames(), 1);
  assert.equal(clock.pendingTimers(), 2);
  assert.equal(clock.flushCurrentTimers(), 0);
  assert.equal(clock.advanceFrame(), 1);
  assert.deepEqual(callbacks, [0, 16, 32]);
  clock.reset();
  assert.equal(clock.elapsed(), 0);
  assert.equal(clock.Date.now(), epoch);
  assert.equal(clock.pendingTimers(), 0);
  assert.equal(clock.advanceFrame(), 0);
  assert.deepEqual(callbacks, [0, 16, 32], 'cleared long list timer must not fire in the next sample');
});

function assertMeasuredPhase(phase): any {
  assert.deepEqual(phase.endToEndMs, distribution(phase.samples.map((sample) => sample.endToEndMs)));
  for (const sample of phase.samples) {
    assert.ok(Number.isFinite(sample.endToEndMs) && sample.endToEndMs >= 0);
    assert.ok(sample.stages.reactRenders.length > 0);
    for (const record of sample.stages.reactRenders) {
      assert.deepEqual(Object.keys(record).sort(), ['durationMs', 'phase']);
      assert.ok(['mount', 'update', 'nested-update'].includes(record.phase));
      assert.ok(Number.isFinite(record.durationMs) && record.durationMs >= 0);
    }
    for (const record of sample.stages.commits) {
      for (const key of ['durationMs', 'nodes', 'candidates', 'islands', 'islandChecks', 'islandVerificationMs']) {
        assert.ok(Number.isFinite(record[key]) && record[key] >= 0, key);
      }
      assert.ok(Object.values(record.fallbacks).every((value) => Number.isSafeInteger(value) && Number(value) >= 0));
    }
    for (const record of sample.stages.diffs) assert.ok(Number.isFinite(record.durationMs) && record.durationMs >= 0);
    for (const scope of ['page', 'segment']) {
      const records = sample.stages.setData.filter((record) => record.scope === scope);
      const bytes = sample[`${scope}PayloadBytes`];
      const paths = sample[`${scope}PathCounts`];
      assert.deepEqual(
        records.map((record) => record.bytes),
        bytes,
      );
      assert.deepEqual(
        records.map((record) => record.paths),
        paths,
      );
      assert.ok(bytes.every((value) => Number.isSafeInteger(value) && value > 0));
      assert.ok(paths.every((value) => Number.isSafeInteger(value) && value > 0));
      for (const record of records) assert.deepEqual(Object.keys(record).sort(), ['bytes', 'paths', 'scope']);
    }
  }
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const renders = phase.samples.map((sample) => sample.stages.reactRenders);
  assert.deepEqual(phase.reactRendersPerSample, distribution(renders.map((records) => records.length)));
  assert.deepEqual(phase.reactRenderMsPerCommit, distribution(renders.flat().map((record) => record.durationMs)));
  assert.deepEqual(
    phase.reactRenderMsPerSample,
    distribution(renders.map((records) => sum(records.map((record) => record.durationMs)))),
  );
  for (const [field, stage] of [
    ['serializationMsPerSample', 'commits'],
    ['diffMsPerSample', 'diffs'],
  ]) {
    assert.deepEqual(
      phase[field],
      distribution(phase.samples.map((sample) => sum(sample.stages[stage].map((record) => record.durationMs)))),
    );
  }
  for (const scope of ['page', 'segment']) {
    const bytes = phase.samples.map((sample) => sample[`${scope}PayloadBytes`]);
    const paths = phase.samples.map((sample) => sample[`${scope}PathCounts`]);
    assert.deepEqual(phase[scope].callsPerSample, distribution(bytes.map((items) => items.length)));
    assert.deepEqual(phase[scope].bytesPerSample, distribution(bytes.map(sum)));
    assert.deepEqual(phase[scope].bytesPerCall, distribution(bytes.flat()));
    assert.deepEqual(phase[scope].pathsPerSample, distribution(paths.map(sum)));
    assert.deepEqual(phase[scope].pathsPerCall, distribution(paths.flat()));
  }
}

function assertWorkloads(scenarios, instrumented): any {
  const list = scenarios.list;
  assert.equal(list['scroll-stable'].renderedCells.p50, list['scroll-reuse'].renderedCells.p50);
  assert.equal(list['scroll-stable'].reusedCells.p50, list['scroll-reuse'].renderedCells.p50);
  const siblings = scenarios['deep-siblings'];
  for (const phase of ['initial', 'single', 'both', 'batch']) assert.equal(siblings[phase].segmentInstances.p50, 4);
  if (instrumented) {
    assert.equal(list['scroll-stable'].page.callsPerSample.p50, 0);
    assert.equal(list['scroll-stable'].segment.callsPerSample.p50, 0);
    for (const phase of ['single', 'both', 'batch']) {
      assert.equal(siblings[phase].page.callsPerSample.p50, 0);
      assert.equal(siblings[phase].segment.callsPerSample.p50, phase === 'single' ? 1 : 2);
      assert.equal(siblings[phase].segment.pathsPerCall.p50, 1);
    }
    assert.equal(siblings.batch.commitsPerSample.p50, 1);
  }
  const large = scenarios['large-tree'];
  assert.equal(large.initial.renderedCells.p50, 1000);
  assert.equal(large.update.renderedCells.p50, 1000);
  assert.equal(large.update.reusedCells.p50, 1000);
  const keyed = scenarios['keyed-list'];
  for (const [phase, count] of [
    ['initial', 1000],
    ['insert', 1001],
    ['remove', 1000],
    ['reorder', 1000],
  ]) {
    assert.equal(keyed[phase].renderedCells.p50, count);
    if (phase !== 'initial') assert.equal(keyed[phase].reusedCells.p50, 1000);
    if (instrumented) assert.ok(keyed[phase].page.bytesPerSample.p50 > 0);
  }
  for (const [name, phase] of [
    ['frequent-text', 'updates'],
    ['animation-60', 'frames'],
  ]) {
    const measured = scenarios[name][phase];
    assert.equal(measured.updates.p50, 60);
    assert.equal(measured.distinctUpdates.p50, 60);
    assert.equal(measured.updateEndToEndMs.n, measured.samples.length * 60);
    for (const sample of measured.samples) {
      assert.equal(sample.updates, 60);
      assert.equal(sample.distinctUpdates, 60);
      assert.equal(sample.updateEndToEndMs.length, 60);
      assert.ok(sample.updateEndToEndMs.every((duration) => Number.isFinite(duration) && duration >= 0));
      assert.equal(
        sample.endToEndMs,
        sample.updateEndToEndMs.reduce((sum, duration) => sum + duration, 0),
      );
      if (name === 'animation-60') {
        assert.equal(sample.frames, 60);
        assert.equal(sample.frameClockMs, 960);
      }
      if (instrumented) {
        assert.equal(sample.stages.setData.length, 60, `${name} must apply 60 separate updates`);
        assert.equal(sample.stages.commits.length, 60, `${name} must commit 60 separate updates`);
        assert.equal(sample.stages.reactRenders.length, 60, `${name} must profile 60 separate updates`);
        assert.ok(sample.stages.reactRenders.every((record) => record.phase === 'update'));
      } else {
        for (const key of ['stages', 'pagePayloadBytes', 'segmentPayloadBytes', 'pagePathCounts', 'segmentPathCounts'])
          assert.ok(!(key in sample));
      }
    }
  }
}

function assertPrivateReport(report): any {
  const json = JSON.stringify(report);
  for (const value of [
    'sample 0',
    'sample 1',
    'item 0',
    'cell-0',
    '#123456',
    '#654321',
    'large label',
    'large row',
    'cell-large-',
    'cell-keyed-',
    'keyed item',
    'frequent 0',
    'frequent 60',
    'animated fixture',
    'branch 0:',
    'branch 1:',
    'branch-0',
    'branch-1',
    'opacity:',
    'translateX(',
    '#eeeeee',
    '#222222',
  ]) {
    assert.ok(!json.includes(value), `report leaked synthetic fixture value: ${value}`);
  }
}

// Validate the 100-iteration option separately; generated-workload smoke tests
// stay small now that every sample includes two full thousand-row trees.
test('pair collection alternates warmups and samples without retaining warmups', async () => {
  const calls: any[] = [];
  const pairs = await collectPairs(
    async (mode) => {
      calls.push(mode);
      return calls.length;
    },
    3,
    4,
  );
  assert.deepEqual(calls, [
    'optimized',
    'baseline',
    'baseline',
    'optimized',
    'optimized',
    'baseline',
    'baseline',
    'optimized',
    'optimized',
    'baseline',
    'baseline',
    'optimized',
    'optimized',
    'baseline',
  ]);
  assert.deepEqual(pairs, [
    { index: 0, order: ['baseline', 'optimized'], baseline: 7, optimized: 8 },
    { index: 1, order: ['optimized', 'baseline'], baseline: 10, optimized: 9 },
    { index: 2, order: ['baseline', 'optimized'], baseline: 11, optimized: 12 },
    { index: 3, order: ['optimized', 'baseline'], baseline: 14, optimized: 13 },
  ]);
});

test('benchmark arguments accept comparisons and 100 iterations and reject invalid options', async () => {
  const options = {
    mode: 'baseline',
    iterations: 20,
    warmup: 2,
    buildSamples: 3,
    buildWarmup: 1,
    instrumentation: 'both',
    ...parseArgs([
      '--mode',
      'compare',
      '--iterations',
      '100',
      '--warmup',
      '0',
      '--build-samples',
      '1',
      '--build-warmup',
      '0',
      '--instrumentation',
      'off',
    ]),
  };
  assert.equal(options.iterations, 100);
  assert.doesNotThrow(() => validateOptions(options));
  for (const comparison of ['static-islands', 'react-compiler']) {
    const parsed = parseArgs(['--comparison', comparison]);
    assert.deepEqual(parsed, { comparison });
    assert.doesNotThrow(() => validateOptions({ ...options, ...parsed }));
  }
  assert.equal(parseArgs(['--help']), null);
  assert.throws(() => parseArgs(['--unknown']), /Unknown/);
  assert.throws(() => parseArgs(['--mode']), /incomplete/);
  assert.throws(() => parseArgs(['--comparison']), /incomplete/);
  assert.throws(() => validateOptions({ ...options, ...parseArgs(['--comparison', 'other']) }), /comparison/);
  for (const [name, value] of [
    ['mode', 'other'] as any,
    ['comparison', 'other'],
    ['comparison', null],
    ['comparison', ''],
    ['instrumentation', 'maybe'],
    ['iterations', 0],
    ['iterations', 1.5],
    ['iterations', 10001],
    ['warmup', -1],
    ['buildSamples', 0],
    ['buildWarmup', NaN],
  ]) {
    assert.throws(() => validateOptions({ ...options, [name]: value }), new RegExp(name));
  }
  await assert.rejects(runBenchmark({ mode: 'other' }), /mode/);
  await assert.rejects(runBenchmark({ comparison: 'other' }), /comparison/);
  await assert.rejects(
    exec(process.execPath, ['--import', 'tsx', script, '--comparison', 'other']),
    (error: any) => error.code === 1 && /comparison/.test(error.stderr),
  );
  const help = await exec(process.execPath, ['--import', 'tsx', script, '--help']);
  assert.match(help.stdout, /baseline\|optimized\|compare/);
  assert.match(help.stdout, /--comparison static-islands\|react-compiler/);
  assert.match(help.stdout, /defaults to static-islands.*Baseline disables all optimizations.*optimized enables only/s);
});

test('baseline measures real generated Page and nested segments without reporting values', async () => {
  const report: any = await runBenchmark({
    iterations: 2,
    warmup: 0,
    buildSamples: 1,
    buildWarmup: 0,
    instrumentation: 'both',
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.mode, 'baseline');
  assert.equal(report.comparison, 'static-islands');
  assert.deepEqual(report.methodology.optimizations, { baseline: { staticIslands: false, reactCompiler: false } });
  assert.match(report.environment.node, /^v\d+/);
  assert.match(report.environment.lockSha256, /^[a-f0-9]{64}$/);
  assert.match(report.environment.sourceSha256, /^[a-f0-9]{64}$/);
  assert.equal(report.build.milliseconds.n, 1);
  for (const name of ['js', 'wxml', 'wxss', 'total']) assert.ok(report.build.bytes[name] > 0);
  assert.ok(report.build.bytes.total >= report.build.bytes.js + report.build.bytes.wxml + report.build.bytes.wxss);
  assert.ok(report.build.templateDefinitions > 0);
  const on = report.scenarios.on;
  for (const name of [
    'static-text',
    'fallback',
    'dynamic-style',
    'list',
    'large-tree',
    'keyed-list',
    'frequent-text',
    'animation-60',
    'deep-before',
    'deep-boundary',
    'deep-after',
    'deep-nested',
    'deep-siblings',
  ]) {
    const phases = on[name];
    assert.ok(phases.initial.page.bytesPerSample.p50 > 0);
    for (const phase of Object.values<any>(phases)) {
      assert.equal(phase.endToEndMs.n, 2);
      assert.equal(phase.samples.length, 2);
      assert.ok(phase.endToEndMs.p50 >= 0);
      assert.equal(phase.page.callsPerSample.n, 2);
      assert.equal(phase.segment.callsPerSample.n, 2);
      assertMeasuredPhase(phase);
    }
    assert.ok(!('page' in report.scenarios.off[name].initial));
    for (const phase of Object.values<any>(report.scenarios.off[name])) {
      assert.ok(!('commitsPerSample' in phase));
      for (const sample of phase.samples) {
        for (const key of ['stages', 'pagePayloadBytes', 'segmentPayloadBytes', 'pagePathCounts', 'segmentPathCounts'])
          assert.ok(!(key in sample));
      }
    }
  }
  assert.equal(on['static-text'].update.page.callsPerSample.p50, 1);
  assert.ok(on['static-text'].update.page.bytesPerSample.p50 > 0);
  assert.ok(on['static-text'].initial.commitsPerSample.p50 > 0);
  assert.ok(on['static-text'].initial.serializationMsPerCommit.n > 0);
  assert.ok(on['static-text'].initial.hostNodesPerCommit.p50 > 0);
  assert.ok(on['static-text'].update.diffMsPerCall.n > 0);
  assert.ok(!('commitsPerSample' in report.scenarios.off['static-text'].initial));
  for (const phase of ['theme', 'unit', 'restore']) assert.ok(on['dynamic-style'][phase].page.bytesPerSample.p50 > 0);
  assert.equal(on.list.initial.renderedCells.p50, 8);
  assert.ok(on.list['scroll-reuse'].reusedCells.p50 > 0);
  assert.equal(on.list['scroll-far'].reusedCells.p50, 0);
  assert.ok(on.list.insert.page.bytesPerSample.p50 > 0);
  assert.ok(on.list.remove.page.bytesPerSample.p50 > 0);
  assert.equal(on['deep-before'].initial.segment.callsPerSample.p50, 0);
  assert.equal(on['deep-boundary'].initial.segment.callsPerSample.p50, 1);
  assert.ok(on['deep-nested'].initial.segment.callsPerSample.p50 >= 2);
  assert.equal(on['deep-boundary'].update.page.callsPerSample.p50, 0);
  assert.equal(on['deep-boundary'].update.segment.callsPerSample.p50, 1);
  assert.ok(on['deep-nested'].update.segment.bytesPerSample.p50 > 0);
  assertWorkloads(on, true);
  assertWorkloads(report.scenarios.off, false);
  assertPrivateReport(report);
  assert.match(report.methodology.environment, /not WeChat/);
  assert.equal(report.methodology.workloads['large-tree'].rows, 1000);
  assert.equal(report.methodology.workloads['keyed-list'].windowed, false);
  assert.equal(report.methodology.workloads['animation-60'].primingFrames, 1);
  assert.match(report.methodology.timing, /real performance.now.*deterministic clock/);
  assert.match(report.methodology.frameClock, /ordinary scenarios never advance/);
});

test('optimized mode measures emitted and rendered islands without exposing values', async () => {
  const report: any = await runBenchmark({
    mode: 'optimized',
    iterations: 2,
    warmup: 0,
    buildSamples: 1,
    buildWarmup: 0,
    instrumentation: 'on',
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.comparison, 'static-islands');
  assert.deepEqual(report.methodology.optimizations, { optimized: { staticIslands: true, reactCompiler: false } });
  assert.ok(report.build.shapeDefinitions > 0);
  for (const name of [
    'static-text',
    'dynamic-style',
    'list',
    'deep-before',
    'deep-boundary',
    'deep-after',
    'deep-nested',
    'deep-siblings',
  ]) {
    for (const [phase, result] of Object.entries<any>(report.scenarios.on[name])) {
      assert.ok(result.islandInstances.p50 > 0, `${name}/${phase} must exercise an island`);
      assert.ok(result.islandVerificationMsPerCommit.n > 0);
    }
  }
  const fallback = report.scenarios.on.fallback;
  assert.equal(fallback.initial.islandInstances.p50, 1);
  assert.equal(fallback.empty.islandInstances.p50, 0);
  assert.equal(fallback.array.islandInstances.p50, 0);
  assert.equal(fallback.restore.islandInstances.p50, 1);
  assert.equal(report.scenarios.on['static-text'].update.page.callsPerSample.p50, 1);
  assert.ok(report.scenarios.on['static-text'].update.page.bytesPerSample.p50 > 0);
  for (const scenario of Object.values<any>(report.scenarios.on)) {
    for (const phase of Object.values<any>(scenario)) assertMeasuredPhase(phase);
  }
  assertWorkloads(report.scenarios.on, true);
  assertPrivateReport(report);
  await assert.rejects(runBenchmark({ iterations: 0 }), /iterations/);
  await assert.rejects(
    exec(process.execPath, ['--import', 'tsx', script, '--iterations', 'NaN']),
    (error: any) => error.code === 1,
  );
});

test('compare pairs independent builds and reports per-sample differences without state', async () => {
  const report: any = await runBenchmark({
    mode: 'compare',
    iterations: 2,
    warmup: 1,
    buildSamples: 1,
    buildWarmup: 0,
    instrumentation: 'both',
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.mode, 'compare');
  assert.equal(report.comparison, 'static-islands');
  assert.deepEqual(report.methodology.optimizations, {
    baseline: { staticIslands: false, reactCompiler: false },
    optimized: { staticIslands: true, reactCompiler: false },
  });
  assert.match(report.methodology.environment, /Node VM.*not WeChat/);
  assert.match(report.methodology.privacy, /no patch values recorded or uploaded/);
  assert.match(report.methodology.pairing, /optimized minus baseline/);
  for (const mode of ['baseline', 'optimized']) {
    const build = report.build[mode];
    assert.equal(build.milliseconds.n, 1);
    assert.equal(build.samplesMs.length, 1);
    assert.deepEqual(build.bytes, build.artifacts.off.bytes);
    assert.notEqual(build.artifacts.on.bytes.js, build.artifacts.off.bytes.js);
    assert.equal(build.artifacts.on.shapeDefinitions, build.artifacts.off.shapeDefinitions);
    if (mode === 'baseline') assert.equal(build.shapeDefinitions, 0);
    else assert.ok(build.shapeDefinitions > 0);
  }

  for (const instrumentation of ['on', 'off']) {
    for (const [name, scenario] of Object.entries<any>(report.scenarios[instrumentation])) {
      assert.equal(scenario.pairs.length, 2, `${instrumentation} ${name}`);
      for (const mode of ['baseline', 'optimized']) {
        for (const phase of Object.values<any>(scenario[mode])) {
          if (instrumentation === 'on') assertMeasuredPhase(phase);
        }
      }
      for (const [index, pair] of scenario.pairs.entries()) {
        assert.equal(pair.index, index);
        assert.deepEqual(pair.order, index % 2 ? ['optimized', 'baseline'] : ['baseline', 'optimized']);
        for (const mode of ['baseline', 'optimized']) {
          for (const [phase, raw] of Object.entries<any>(pair[mode])) {
            const summary = scenario[mode][phase];
            assert.equal(summary.endToEndMs.n, 2);
            assert.deepEqual(raw, summary.samples[index]);
            assert.equal(summary.endToEndMs.n, summary.samples.length);
            for (const key of [
              'endToEndMs',
              'nodes',
              'islandInstances',
              'segmentInstances',
              'renderedCells',
              'reusedCells',
            ]) {
              assert.equal(raw[key], summary.samples[index][key]);
              assert.ok(Number.isFinite(raw[key]));
            }
            if (instrumentation === 'on') {
              for (const scope of ['page', 'segment']) {
                assert.deepEqual(raw[`${scope}PayloadBytes`], summary.samples[index][`${scope}PayloadBytes`]);
                assert.deepEqual(
                  raw.stages.setData.filter((record) => record.scope === scope).map((record) => record.bytes),
                  raw[`${scope}PayloadBytes`],
                );
                assert.deepEqual(
                  raw.stages.setData.filter((record) => record.scope === scope).map((record) => record.paths),
                  raw[`${scope}PathCounts`],
                );
              }
              assert.ok(Array.isArray(raw.stages.commits));
              assert.ok(Array.isArray(raw.stages.diffs));
            } else {
              const workloadKeys =
                phase === 'updates'
                  ? ['updates', 'distinctUpdates', 'updateEndToEndMs']
                  : phase === 'frames'
                    ? ['updates', 'distinctUpdates', 'updateEndToEndMs', 'frames', 'frameClockMs']
                    : [];
              assert.deepEqual(
                Object.keys(raw).sort(),
                [
                  'endToEndMs',
                  'islandInstances',
                  'nodes',
                  'renderedCells',
                  'reusedCells',
                  'segmentInstances',
                  ...workloadKeys,
                ].sort(),
              );
              assert.ok(!('page' in summary));
            }
          }
        }
      }
      for (const [phase, delta] of Object.entries<any>(scenario.pairedDifferences)) {
        const expected = (get) =>
          distribution(scenario.pairs.map((pair) => get(pair.optimized[phase]) - get(pair.baseline[phase])));
        for (const key of [
          'endToEndMs',
          'nodes',
          'islandInstances',
          'segmentInstances',
          'renderedCells',
          'reusedCells',
        ]) {
          assert.deepEqual(
            delta[key],
            expected((raw) => raw[key]),
          );
        }
        for (const key of ['updates', 'distinctUpdates', 'frames', 'frameClockMs']) {
          if (scenario.pairs[0].baseline[phase][key] !== undefined)
            assert.deepEqual(
              delta[key],
              expected((raw) => raw[key]),
            );
        }
        if (instrumentation === 'on') {
          assert.deepEqual(
            delta.reactRendersPerSample,
            expected((raw) => raw.stages.reactRenders.length),
          );
          assert.deepEqual(
            delta.reactRenderMsPerSample,
            expected((raw) => raw.stages.reactRenders.reduce((sum, record) => sum + record.durationMs, 0)),
          );
          assert.deepEqual(
            delta.commitsPerSample,
            expected((raw) => raw.stages.commits.length),
          );
          assert.deepEqual(
            delta.serializationMsPerSample,
            expected((raw) => raw.stages.commits.reduce((sum, record) => sum + record.durationMs, 0)),
          );
          assert.deepEqual(
            delta.islandVerificationMsPerSample,
            expected((raw) => raw.stages.commits.reduce((sum, record) => sum + record.islandVerificationMs, 0)),
          );
          assert.deepEqual(
            delta.diffMsPerSample,
            expected((raw) => raw.stages.diffs.reduce((sum, record) => sum + record.durationMs, 0)),
          );
          for (const scope of ['page', 'segment']) {
            assert.deepEqual(
              delta[scope].callsPerSample,
              expected((raw) => raw[`${scope}PayloadBytes`].length),
            );
            assert.deepEqual(
              delta[scope].bytesPerSample,
              expected((raw) => raw[`${scope}PayloadBytes`].reduce((sum, bytes) => sum + bytes, 0)),
            );
            assert.deepEqual(
              delta[scope].pathsPerSample,
              expected((raw) => raw[`${scope}PathCounts`].reduce((sum, paths) => sum + paths, 0)),
            );
          }
        } else assert.ok(!('page' in delta));
      }
    }
    for (const mode of ['baseline', 'optimized']) {
      assertWorkloads(
        Object.fromEntries(
          Object.entries<any>(report.scenarios[instrumentation]).map(([name, scenario]) => [name, scenario[mode]]),
        ),
        instrumentation === 'on',
      );
    }
    const initial = report.scenarios[instrumentation]['static-text'];
    assert.equal(initial.baseline.initial.islandInstances.p50, 0);
    assert.ok(initial.optimized.initial.islandInstances.p50 > 0);
    for (const pair of initial.pairs) {
      assert.equal(pair.baseline.initial.islandInstances, 0);
      assert.ok(pair.optimized.initial.islandInstances > 0);
    }
  }
  const fallback = report.scenarios.on.fallback;
  for (const pair of fallback.pairs) {
    for (const phase of ['empty', 'array']) {
      assert.ok(pair.optimized[phase].stages.commits.some((record) => record.fallbacks['non-scalar-text'] > 0));
      assert.equal(pair.optimized[phase].islandInstances, 0);
    }
    assert.equal(pair.optimized.restore.islandInstances, 1);
  }
  const staticText = report.scenarios.on['static-text'];
  assert.ok(staticText.optimized.initial.page.bytesPerSample.p50 < staticText.baseline.initial.page.bytesPerSample.p50);
  assert.ok(staticText.pairedDifferences.initial.page.bytesPerSample.p95 < 0);
  assertPrivateReport(report);
});

test('keyed children comparison preserves fixture order and reduces large list patches', async () => {
  const report = await runBenchmark({
    mode: 'compare',
    comparison: 'keyed-children',
    iterations: 1,
    warmup: 0,
    buildSamples: 1,
    buildWarmup: 0,
    instrumentation: 'on',
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.methodology.optimizations.baseline.keyedChildren, false);
  assert.equal(report.methodology.optimizations.optimized.keyedChildren, true);
  const { baseline, optimized } = report.scenarios.on['keyed-list'];
  for (const phase of ['insert', 'remove', 'reorder']) {
    assert.equal(optimized[phase].nodes.p50, baseline[phase].nodes.p50);
    assert.equal(optimized[phase].page.callsPerSample.p50, 1);
    assert.ok(optimized[phase].page.bytesPerSample.p50 < baseline[phase].page.bytesPerSample.p50 * 0.2);
  }
  const windowed = report.scenarios.on.list;
  assert.deepEqual(windowed.optimized.insert.page, windowed.baseline.insert.page);
  const unmarked = report.scenarios.on['large-tree'];
  assert.deepEqual(unmarked.optimized.initial.page, unmarked.baseline.initial.page);
  assert.deepEqual(unmarked.optimized.update.page, unmarked.baseline.update.page);
});

test('react compiler comparison runs paired generated workloads without static islands', async () => {
  const report: any = await runBenchmark({
    mode: 'compare',
    comparison: 'react-compiler',
    iterations: 2,
    warmup: 1,
    buildSamples: 1,
    buildWarmup: 0,
    instrumentation: 'both',
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.mode, 'compare');
  assert.equal(report.comparison, 'react-compiler');
  assert.deepEqual(report.methodology.optimizations, {
    baseline: { staticIslands: false, reactCompiler: false },
    optimized: { staticIslands: false, reactCompiler: true },
  });
  assert.match(report.methodology.environment, /Node VM.*not WeChat/);
  assert.match(report.methodology.pairing, /optimized minus baseline/);
  assert.match(report.environment.sourceSha256, /^[a-f0-9]{64}$/);
  assert.match(report.environment.lockSha256, /^[a-f0-9]{64}$/);
  for (const mode of ['baseline', 'optimized']) {
    const build = report.build[mode];
    assert.equal(build.milliseconds.n, 1);
    assert.equal(build.samplesMs.length, 1);
    assert.deepEqual(build.bytes, build.artifacts.off.bytes);
    assert.equal(build.shapeDefinitions, 0);
    for (const instrumentation of ['on', 'off']) {
      const artifact = build.artifacts[instrumentation];
      assert.equal(artifact.shapeDefinitions, 0);
      assert.ok(artifact.templateDefinitions > 0);
      for (const name of ['js', 'wxml', 'wxss', 'total']) assert.ok(artifact.bytes[name] > 0);
    }
  }
  for (const instrumentation of ['on', 'off']) {
    assert.notEqual(
      report.build.baseline.artifacts[instrumentation].bytes.js,
      report.build.optimized.artifacts[instrumentation].bytes.js,
    );
    const scenarios = report.scenarios[instrumentation];
    for (const [name, scenario] of Object.entries<any>(scenarios)) {
      assert.equal(scenario.pairs.length, 2, `${instrumentation} ${name}`);
      for (const [index, pair] of scenario.pairs.entries()) {
        assert.equal(pair.index, index);
        assert.deepEqual(pair.order, index % 2 ? ['optimized', 'baseline'] : ['baseline', 'optimized']);
        for (const [phase, baseline] of Object.entries<any>(pair.baseline)) {
          const optimized = pair.optimized[phase];
          assert.ok(baseline.nodes > 0);
          for (const key of ['nodes', 'segmentInstances', 'renderedCells'])
            assert.equal(optimized[key], baseline[key], `${name}/${phase} ${key}`);
          for (const mode of ['baseline', 'optimized']) {
            const raw = pair[mode][phase];
            assert.equal(raw.islandInstances, 0);
            assert.deepEqual(raw, scenario[mode][phase].samples[index]);
          }
        }
      }
      for (const [phase, delta] of Object.entries<any>(scenario.pairedDifferences)) {
        const expected = (get) =>
          distribution(scenario.pairs.map((pair) => get(pair.optimized[phase]) - get(pair.baseline[phase])));
        assert.deepEqual(
          delta.endToEndMs,
          expected((raw) => raw.endToEndMs),
        );
        assert.deepEqual(
          delta.nodes,
          expected((raw) => raw.nodes),
        );
        if (instrumentation === 'on') {
          assert.deepEqual(
            delta.reactRendersPerSample,
            expected((raw) => raw.stages.reactRenders.length),
          );
          for (const scope of ['page', 'segment']) {
            assert.deepEqual(
              delta[scope].bytesPerSample,
              expected((raw) => raw[`${scope}PayloadBytes`].reduce((sum, bytes) => sum + bytes, 0)),
            );
          }
        } else assert.ok(!('page' in delta));
      }
      for (const mode of ['baseline', 'optimized']) {
        for (const phase of Object.values<any>(scenario[mode])) {
          assert.equal(phase.endToEndMs.n, 2);
          assert.equal(phase.islandInstances.p50, 0);
          if (instrumentation === 'on') assertMeasuredPhase(phase);
          else for (const sample of phase.samples) assert.ok(!('stages' in sample));
        }
      }
    }
    for (const mode of ['baseline', 'optimized']) {
      assertWorkloads(
        Object.fromEntries(Object.entries<any>(scenarios).map(([name, scenario]) => [name, scenario[mode]])),
        instrumentation === 'on',
      );
      if (instrumentation === 'on') {
        const text = scenarios['static-text'][mode];
        assert.equal(text.update.page.callsPerSample.p50, 1);
        assert.ok(text.update.page.bytesPerSample.p50 > 0);
        assert.ok(text.update.page.pathsPerSample.p50 > 0);
        assert.ok(text.update.reactRendersPerSample.p50 > 0);
        assert.ok(text.update.serializationMsPerCommit.n > 0);
        assert.ok(text.update.diffMsPerCall.n > 0);
      }
    }
  }
  assertPrivateReport(report);
});

test('compare with instrumentation on uses only instrumented artifacts', async () => {
  const report: any = await runBenchmark({
    mode: 'compare',
    iterations: 2,
    warmup: 1,
    buildSamples: 1,
    buildWarmup: 0,
    instrumentation: 'on',
  });
  assert.deepEqual(Object.keys(report.scenarios), ['on']);
  for (const mode of ['baseline', 'optimized']) {
    assert.deepEqual(Object.keys(report.build[mode].artifacts), ['on']);
    assert.deepEqual(report.build[mode].bytes, report.build[mode].artifacts.on.bytes);
    assert.ok(report.scenarios.on['static-text'][mode].initial.commitsPerSample.p50 > 0);
  }
  assert.deepEqual(
    report.scenarios.on['static-text'].pairs.map((pair) => pair.order),
    [
      ['baseline', 'optimized'],
      ['optimized', 'baseline'],
    ],
  );
});

test('original CLI modes keep their report layout', async () => {
  for (const mode of ['baseline', 'optimized']) {
    const { stdout } = await exec(
      process.execPath,
      [
        '--import',
        'tsx',
        script,
        '--mode',
        mode,
        '--iterations',
        '1',
        '--warmup',
        '0',
        '--build-samples',
        '1',
        '--build-warmup',
        '0',
        '--instrumentation',
        'off',
      ],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    const report = JSON.parse(stdout);
    assert.equal(report.mode, mode);
    assert.equal(report.build.milliseconds.n, 1);
    assert.equal(report.scenarios.off['static-text'].initial.endToEndMs.n, 1);
    assert.ok(!('baseline' in report.scenarios.off['static-text']));
    assert.equal(report.scenarios.off['static-text'].initial.islandInstances.p50 > 0, mode === 'optimized');
  }
  await assert.rejects(
    exec(process.execPath, ['--import', 'tsx', script, '--mode', 'invalid']),
    (error: any) => error.code === 1 && /mode/.test(error.stderr),
  );
});

test('compare CLI preserves paired samples with a small generated-workload smoke run', async () => {
  const { stdout } = await exec(
    process.execPath,
    [
      '--import',
      'tsx',
      script,
      '--mode',
      'compare',
      '--iterations',
      '2',
      '--warmup',
      '0',
      '--build-samples',
      '1',
      '--build-warmup',
      '0',
      '--instrumentation',
      'off',
    ],
    { maxBuffer: 4 * 1024 * 1024 },
  );
  const report = JSON.parse(stdout);
  const scenario = report.scenarios.off['static-text'];
  assert.equal(scenario.pairs.length, 2);
  assert.equal(scenario.pairs[1].index, 1);
  assert.deepEqual(scenario.pairs[1].order, ['optimized', 'baseline']);
  assert.equal(scenario.baseline.initial.endToEndMs.n, 2);
  assert.equal(scenario.optimized.initial.endToEndMs.n, 2);
  assert.equal(scenario.pairedDifferences.initial.endToEndMs.n, 2);
  for (const mode of ['baseline', 'optimized']) {
    assertWorkloads(
      Object.fromEntries(Object.entries<any>(report.scenarios.off).map(([name, result]) => [name, result[mode]])),
      false,
    );
  }
  assertPrivateReport(report);
});
