#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir, release } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildWeapp } from '../dist/build.js';
import { templateDepth } from '../dist/runtime/host.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = fileURLToPath(new URL('./benchmark-rendering-fixture.tsx', import.meta.url));
const route = 'pages/benchmark/index';
const scenarios = {
  'static-text': [['update', 'advance']],
  fallback: [['empty', 'advance'], ['array', 'advance'], ['restore', 'advance']],
  'dynamic-style': [['theme', 'advance'], ['unit', 'advance'], ['restore', 'advance']],
  list: [['scroll-reuse', 'scroll', 500], ['scroll-far', 'scroll', 3000], ['insert', 'insert'], ['remove', 'remove'], ['scroll-back', 'scroll', 0]],
  'deep-before': [['update', 'advance']],
  'deep-boundary': [['update', 'advance']],
  'deep-after': [['update', 'advance']],
  'deep-nested': [['update', 'advance']],
};
const depths = { 'deep-before': templateDepth - 4, 'deep-boundary': templateDepth - 1, 'deep-after': templateDepth, 'deep-nested': templateDepth * 2 + 2 };

export const payloadBytes = (patch) => Buffer.byteLength(JSON.stringify(patch), 'utf8');

// Nearest-rank percentiles; empty samples are not reported as zero.
export function distribution(values): any {
  if (!values.length) return { n: 0, p50: null, p95: null };
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.ceil(p * sorted.length) - 1];
  return { n: sorted.length, p50: pick(0.5), p95: pick(0.95) };
}

// The fake state must not share references with renderer snapshots or later diffs.
export function applyPatch(data, patch): any {
  for (const [path, value] of Object.entries<any>(patch)) {
    const parts = path.match(/[\w]+/g)!;
    if (!parts?.length) throw new Error('Invalid setData path');
    const property = parts.pop()!;
    const parent = parts.reduce((current, key) => current[key], data);
    parent[property] = structuredClone(value);
  }
}

async function filesUnder(directory, prefix = ''): Promise<any> {
  const files: any[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort();
}

async function sourceHash(): Promise<any> {
  const hash = createHash('sha256');
  for (const name of await filesUnder(join(root, 'src'))) {
    hash.update(name.replaceAll('\\', '/')).update('\0').update(await readFile(join(root, 'src', name)));
  }
  hash.update('fixture\0').update(await readFile(fixture));
  hash.update('benchmark\0').update(await readFile(fileURLToPath(import.meta.url)));
  return hash.digest('hex');
}

async function environment(): Promise<any> {
  const version = async (name) => JSON.parse(await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
  return {
    node: process.version, v8: process.versions.v8, platform: process.platform, arch: process.arch,
    osRelease: release(),
    dependencies: { react: await version('react'), 'react-reconciler': await version('react-reconciler'), rolldown: await version('rolldown') },
    lockSha256: createHash('sha256').update(await readFile(join(root, 'package-lock.json'))).digest('hex'),
    sourceSha256: await sourceHash(),
  };
}

async function artifactSizes(output): Promise<any> {
  const bytes = { js: 0, wxml: 0, wxss: 0, total: 0 };
  let templates = 0;
  let shapes = 0;
  for (const file of await filesUnder(output)) {
    const path = join(output, file);
    const size = (await stat(path)).size;
    bytes.total += size;
    const type = extname(file).slice(1);
    if (Object.hasOwn(bytes, type) && type !== 'total') bytes[type] += size;
    if (type === 'wxml') {
      const source = await readFile(path, 'utf8');
      templates += (source.match(/<template\s+name\s*=/g) ?? []).length;
      shapes += (source.match(/<template\s+name="s[0-9a-f]+"/g) ?? []).length;
    }
  }
  return { bytes, templateDefinitions: templates, shapeDefinitions: shapes };
}

// Mirrors the package integration tests: load generated CJS modules together in
// VM contexts and attach/detach segment components when their hosts appear.
function loadProject(output): any {
  const modules = new Map<any, any>();
  let pageDefinition;
  let segmentDefinition;
  const wx = { getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, screenWidth: 375, screenHeight: 667, pixelRatio: 2 }) };
  function load(path): any {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(readFileSync(path, 'utf8'), {
      module, exports: module.exports, require: (id) => load(resolve(dirname(path), id)),
      Page: (definition) => { pageDefinition = definition; },
      Component: (definition) => { segmentDefinition = definition; },
      wx, console, performance, setTimeout, clearTimeout, queueMicrotask,
    }, { filename: path });
    return module.exports;
  }
  load(join(output, 'components/rn-segment/index.js'));
  load(join(output, `${route}.js`));

  return function create(instrumented): any {
    const instances = new Map<any, any>();
    let measurements: any = null;
    let syncing = false;
    let syncAgain = false;
    let page;
    function record(kind, change): any {
      if (instrumented && measurements) measurements[kind].push(payloadBytes(change));
    }
    function requestSync(): any {
      if (syncing) { syncAgain = true; return; }
      syncing = true;
      try {
        do {
          syncAgain = false;
          const reachable = new Set<any>();
          const entered = new Set<any>();
          function walk(tree): any {
            for (const node of tree) {
              walk(node.children ?? []);
              if (!node.segment) continue;
              reachable.add(node.id);
              let instance = instances.get(node.id);
              if (!instance) {
                instance = {
                  ...segmentDefinition.methods,
                  properties: { segment: node.id }, data: { tree: [] },
                  setData(change, callback): any {
                    record('segment', change);
                    applyPatch(this.data, change);
                    requestSync();
                    if (callback) queueMicrotask(() => callback.call(this));
                  },
                };
                instances.set(node.id, instance);
                segmentDefinition.lifetimes.attached.call(instance);
              }
              if (!entered.has(node.id)) { entered.add(node.id); walk(instance.data.tree); }
            }
          }
          walk(page.data.tree);
          for (const [id, instance] of instances) {
            if (!reachable.has(id)) { segmentDefinition.lifetimes.detached.call(instance); instances.delete(id); }
          }
        } while (syncAgain);
      } finally { syncing = false; }
    }
    page = {
      ...pageDefinition, data: { tree: [] },
      setData(change, callback): any {
        record('page', change);
        applyPatch(this.data, change);
        requestSync();
        if (callback) queueMicrotask(() => callback.call(this));
      },
    };
    return {
      page, instances,
      start(): any {
        measurements = { page: [], segment: [], stages: [] };
        if (instrumented) (wx as any).__rnWeappMetrics = (record) => measurements?.stages.push(record);
      },
      finish(): any {
        const result = measurements;
        measurements = null;
        delete (wx as any).__rnWeappMetrics;
        return result;
      },
      close(): any {
        page.onUnload();
        for (const instance of instances.values()) segmentDefinition.lifetimes.detached.call(instance);
        instances.clear();
      },
    };
  };
}

function visibleNodes(fake): any {
  const nodes: any[] = [];
  const entered = new Set<any>();
  function walk(tree): any {
    for (const node of tree) {
      nodes.push(node);
      walk(node.children ?? []);
      if (node.segment && !entered.has(node.id)) {
        entered.add(node.id);
        const instance = fake.instances.get(node.id);
        if (instance) walk(instance.data.tree);
      }
    }
  }
  walk(fake.page.data.tree);
  return nodes;
}

async function settle(): Promise<any> {
  // Flush fake setData callbacks and page microtask batching, not arbitrary timers.
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

function dispatch(fake, action, value, timestamp): any {
  const nodes = visibleNodes(fake);
  const id = action === 'scroll' ? 'list' : action;
  const node = nodes.find((item) => item.testID === id);
  if (!node) throw new Error(`Fixture control missing: ${id}`);
  const instance = [...fake.instances.values()].find((item) => {
    const pending = [...item.data.tree];
    while (pending.length) {
      const child = pending.pop();
      if (child.id === node.id) return true;
      pending.push(...(child.children ?? []));
    }
    return false;
  }) ?? fake.page;
  instance.onWeappEvent({
    type: action === 'scroll' ? 'scroll' : 'tap',
    currentTarget: { dataset: { nodeId: String(node.id) } },
    detail: action === 'scroll' ? { scrollTop: value, scrollLeft: 0, scrollWidth: 375, scrollHeight: 10000 } : {},
    timeStamp: timestamp,
  });
}

function snapshot(fake): any {
  const nodes = visibleNodes(fake);
  const cells = new Map(nodes.filter((node) => /^cell-/.test(node.testID)).map((node) => [node.testID, node.id]));
  const styled = nodes.find((node) => node.testID === 'styled');
  const leaf = nodes.find((node) => node.testID === 'deep-leaf');
  const textNode = nodes.find((node) => node.testID === 'value');
  const fallbackNode = nodes.find((node) => node.testID === 'fallback-value');
  function textUnder(node): any {
    if (!node) return '';
    const segment = node.segment && fake.instances.get(node.id);
    if (node.shape) return node.slots.map((slot) => slot.text ?? '').join('');
    return (node.text ?? '') + [...(node.children ?? []), ...(segment?.data.tree ?? [])].map(textUnder).join('');
  }
  return { nodeCount: nodes.length, islandCount: nodes.filter((node) => node.shape).length, segmentInstances: fake.instances.size, cells, style: styled?.style, leafText: textUnder(leaf), staticText: textUnder(textNode), fallbackText: textUnder(fallbackNode) };
}

async function sample(create, scenario, instrumented): Promise<any> {
  const fake = create(instrumented);
  const phases = {};
  let previous;
  let initial;
  let listBeforeInsert;
  try {
    const operations = [['initial', 'load'], ...scenarios[scenario]];
    for (let index = 0; index < operations.length; index += 1) {
      const [phase, action, value] = operations[index];
      fake.start();
      const start = performance.now();
      if (action === 'load') fake.page.onLoad({ scenario, depth: depths[scenario] });
      else dispatch(fake, action, value, index);
      await settle();
      const elapsedMs = performance.now() - start;
      const calls = fake.finish();
      if (instrumented) {
        for (const scope of ['page', 'segment']) {
          const recorded = calls.stages.filter((item) => item.kind === 'setData' && item.scope === scope).map((item) => item.bytes);
          if (recorded.length !== calls[scope].length || recorded.some((bytes, item) => bytes !== calls[scope][item])) {
            throw new Error(`Instrumentation mismatch for ${scope} setData`);
          }
        }
      }
      const current = snapshot(fake);
      if (!initial) initial = current;
      const reusedCells = previous ? [...current.cells].filter(([key, id]) => previous.cells.get(key) === id).length : 0;
      phases[phase] = { elapsedMs, calls, nodeCount: current.nodeCount, islandCount: current.islandCount, segmentInstances: current.segmentInstances, renderedCells: current.cells.size, reusedCells };
      if (scenario === 'static-text' && phase === 'update' && current.staticText === initial.staticText) throw new Error('Text update did not change');
      if (scenario === 'fallback' && phase === 'empty' && current.fallbackText !== '') throw new Error('Empty fallback did not render');
      if (scenario === 'fallback' && phase === 'array' && current.fallbackText !== 'leftright') throw new Error('Array fallback did not render');
      if (scenario === 'fallback' && phase === 'restore' && current.fallbackText !== 'restored') throw new Error('Island did not restore');
      if (scenario.startsWith('deep-') && phase === 'update' && current.leafText === initial.leafText) throw new Error('Deep update did not change the leaf');
      if (scenario === 'dynamic-style' && phase === 'theme' && current.style === initial.style) throw new Error('Style did not change');
      if (scenario === 'dynamic-style' && phase === 'unit' && current.style === previous.style) throw new Error('Style unit did not change');
      if (scenario === 'dynamic-style' && phase === 'restore' && current.style !== initial.style) throw new Error('Style did not restore');
      if (scenario === 'list' && phase === 'scroll-reuse' && !reusedCells) throw new Error('List did not reuse any visible cells');
      if (scenario === 'list' && phase === 'scroll-far') {
        if (reusedCells) throw new Error('List did not move its window');
        listBeforeInsert = current.cells;
      }
      if (scenario === 'list' && phase === 'insert' && [...current.cells.keys()].every((key) => listBeforeInsert.has(key))) throw new Error('List insertion did not change the window');
      if (scenario === 'list' && phase === 'remove' && ([...current.cells.keys()].some((key) => !listBeforeInsert.has(key)) || current.cells.size !== listBeforeInsert.size)) throw new Error('List deletion did not restore the window');
      previous = current;
    }
    return phases;
  } finally {
    await settle();
    fake.close();
    await settle();
  }
}

function summarize(samples, instrumented): any {
  const result: any = {};
  for (const phase of Object.keys(samples[0])) {
    const values = samples.map((sample) => sample[phase]);
    const metrics: any = {
      endToEndMs: distribution(values.map((value) => value.elapsedMs)),
      nodes: distribution(values.map((value) => value.nodeCount)),
      islandInstances: distribution(values.map((value) => value.islandCount)),
      segmentInstances: distribution(values.map((value) => value.segmentInstances)),
      renderedCells: distribution(values.map((value) => value.renderedCells)),
      reusedCells: distribution(values.map((value) => value.reusedCells)),
      samples: values.map((value) => ({
        endToEndMs: value.elapsedMs, nodes: value.nodeCount, islandInstances: value.islandCount, segmentInstances: value.segmentInstances,
        renderedCells: value.renderedCells, reusedCells: value.reusedCells,
        ...(instrumented ? { pagePayloadBytes: value.calls.page, segmentPayloadBytes: value.calls.segment } : {}),
      })),
    };
    if (instrumented) {
      const commits = values.map((value) => value.calls.stages.filter((record) => record.kind === 'commit'));
      const diffs = values.flatMap((value) => value.calls.stages.filter((record) => record.kind === 'diff'));
      metrics.commitsPerSample = distribution(commits.map((records) => records.length));
      metrics.serializationMsPerCommit = distribution(commits.flat().map((record) => record.durationMs));
      metrics.hostNodesPerCommit = distribution(commits.flat().map((record) => record.nodes));
      metrics.islandCandidatesPerCommit = distribution(commits.flat().map((record) => record.candidates));
      metrics.islandChecksPerCommit = distribution(commits.flat().map((record) => record.islandChecks));
      metrics.islandVerificationMsPerCommit = distribution(commits.flat().map((record) => record.islandVerificationMs));
      metrics.diffMsPerCall = distribution(diffs.map((record) => record.durationMs));
      for (const kind of ['page', 'segment']) {
        const calls = values.map((value) => value.calls[kind]);
        metrics[kind] = {
          callsPerSample: distribution(calls.map((items) => items.length)),
          bytesPerSample: distribution(calls.map((items) => items.reduce((sum, item) => sum + item, 0))),
          bytesPerCall: distribution(calls.flat()),
        };
      }
    }
    result[phase] = metrics;
  }
  return result;
}

// Warmups use negative indices so alternation continues into measured pair 0.
export async function collectPairs(run, warmup, iterations): Promise<any> {
  const pairs: any[] = [];
  for (let index = -warmup; index < iterations; index += 1) {
    const order = index % 2 === 0 ? ['baseline', 'optimized'] : ['optimized', 'baseline'];
    const values: any = {};
    for (const mode of order) values[mode] = await run(mode);
    if (index >= 0) pairs.push({ index, order, baseline: values.baseline, optimized: values.optimized });
  }
  return pairs;
}

// Whitelist numeric measurements rather than exposing renderer state or patches.
function publicPhases(phases, instrumented): any {
  return Object.fromEntries(Object.entries<any>(phases).map(([phase, value]) => {
    const result: any = {
      endToEndMs: value.elapsedMs, nodes: value.nodeCount, islandInstances: value.islandCount,
      segmentInstances: value.segmentInstances, renderedCells: value.renderedCells, reusedCells: value.reusedCells,
    };
    if (instrumented) {
      result.pagePayloadBytes = value.calls.page;
      result.segmentPayloadBytes = value.calls.segment;
      result.stages = {
        commits: value.calls.stages.filter((record) => record.kind === 'commit').map(({ durationMs, nodes, candidates, islands, islandChecks, islandVerificationMs, fallbacks }) => ({ durationMs, nodes, candidates, islands, islandChecks, islandVerificationMs, fallbacks })),
        diffs: value.calls.stages.filter((record) => record.kind === 'diff').map(({ scope, durationMs }) => ({ scope, durationMs })),
        setData: value.calls.stages.filter((record) => record.kind === 'setData').map(({ scope, paths, bytes }) => ({ scope, paths, bytes })),
      };
    }
    return [phase, result];
  }));
}

function pairedDifferences(pairs, instrumented): any {
  const result: any = {};
  for (const phase of Object.keys(pairs[0].baseline)) {
    const values = pairs.map(({ baseline, optimized }) => [baseline[phase], optimized[phase]]);
    const delta = (get) => distribution(values.map(([baseline, optimized]) => get(optimized) - get(baseline)));
    const metrics: any = {};
    for (const key of ['endToEndMs', 'nodes', 'islandInstances', 'segmentInstances', 'renderedCells', 'reusedCells']) {
      metrics[key] = delta((value) => value[key]);
    }
    if (instrumented) {
      metrics.commitsPerSample = delta((value) => value.stages.commits.length);
      metrics.serializationMsPerSample = delta((value) => value.stages.commits.reduce((sum, record) => sum + record.durationMs, 0));
      metrics.islandVerificationMsPerSample = delta((value) => value.stages.commits.reduce((sum, record) => sum + record.islandVerificationMs, 0));
      metrics.diffMsPerSample = delta((value) => value.stages.diffs.reduce((sum, record) => sum + record.durationMs, 0));
      for (const scope of ['page', 'segment']) {
        metrics[scope] = {
          callsPerSample: delta((value) => value[`${scope}PayloadBytes`].length),
          bytesPerSample: delta((value) => value[`${scope}PayloadBytes`].reduce((sum, bytes) => sum + bytes, 0)),
        };
      }
    }
    result[phase] = metrics;
  }
  return result;
}

export function validateOptions(options): any {
  if (!['baseline', 'optimized', 'compare'].includes(options.mode)) throw new Error('mode must be baseline, optimized, or compare');
  if (!['on', 'off', 'both'].includes(options.instrumentation)) throw new Error('instrumentation must be on, off, or both');
  for (const [name, min] of [['iterations', 1], ['warmup', 0], ['buildSamples', 1], ['buildWarmup', 0]]) {
    if (!Number.isSafeInteger(options[name]) || options[name] < min || options[name] > 10000) throw new Error(`${name} must be an integer between ${min} and 10000`);
  }
}

async function buildMode(cwd, options, mode, outDir): Promise<any> {
  const config = { pages: { [route]: './Fixture.jsx' }, outDir, env: false, expoConfig: {}, unit: 'px', renderOptimization: { staticIslands: mode === 'optimized', metrics: options.instrumentation !== 'off' } };
  const times: any[] = [];
  let output;
  for (let index = -options.buildWarmup; index < options.buildSamples; index += 1) {
    const start = performance.now();
    output = await buildWeapp(config, cwd);
    const elapsed = performance.now() - start;
    if (index >= 0) times.push(elapsed);
  }
  let uninstrumentedOutput = output;
  if (options.instrumentation === 'both') {
    uninstrumentedOutput = await buildWeapp({ ...config, outDir: `${outDir}-uninstrumented`, renderOptimization: { ...config.renderOptimization, metrics: false } }, cwd);
  }
  const sizes = await artifactSizes(uninstrumentedOutput);
  if (mode === 'optimized' && !sizes.shapeDefinitions) throw new Error('Optimized build produced no static island templates');
  const build = { milliseconds: distribution(times), samplesMs: times, ...sizes };
  if (options.mode === 'compare') {
    build.artifacts = options.instrumentation === 'both'
      ? { on: await artifactSizes(output), off: sizes }
      : { [options.instrumentation]: sizes };
  }
  return { build, outputs: { on: output, off: uninstrumentedOutput } };
}

export async function runBenchmark(input = {}): Promise<any> {
  const options = { mode: 'baseline', iterations: 20, warmup: 2, buildSamples: 3, buildWarmup: 1, instrumentation: 'both', ...input };
  validateOptions(options);
  const env = await environment();
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-benchmark-'));
  try {
    await copyFile(fixture, join(cwd, 'Fixture.jsx'));
    const comparing = options.mode === 'compare';
    const variants = comparing ? ['baseline', 'optimized'] : [options.mode];
    const builds = {};
    for (const mode of variants) builds[mode] = await buildMode(cwd, options, mode, comparing ? `output-${mode}` : 'output');
    const result: any = {};
    const modes = options.instrumentation === 'both' ? ['on', 'off'] : [options.instrumentation];
    for (const instrumentation of modes) {
      const instrumented = instrumentation === 'on';
      const creates = {};
      for (const mode of variants) creates[mode] = loadProject(builds[mode].outputs[instrumentation]);
      result[instrumentation] = {};
      for (const scenario of Object.keys(scenarios)) {
        if (comparing) {
          const samples = await collectPairs((mode) => sample(creates[mode], scenario, instrumented), options.warmup, options.iterations);
          const pairs = samples.map(({ index, order, baseline, optimized }) => ({
            index, order, baseline: publicPhases(baseline, instrumented), optimized: publicPhases(optimized, instrumented),
          }));
          result[instrumentation][scenario] = {
            baseline: summarize(samples.map((pair) => pair.baseline), instrumented),
            optimized: summarize(samples.map((pair) => pair.optimized), instrumented),
            pairs, pairedDifferences: pairedDifferences(pairs, instrumented),
          };
        } else {
          const create = creates[options.mode];
          for (let index = 0; index < options.warmup; index += 1) await sample(create, scenario, instrumented);
          const samples: any[] = [];
          for (let index = 0; index < options.iterations; index += 1) samples.push(await sample(create, scenario, instrumented));
          result[instrumentation][scenario] = summarize(samples, instrumented);
        }
      }
    }
    if (variants.includes('optimized')) {
      for (const instrumentation of modes) {
        const measured = result[instrumentation];
        const optimized = comparing ? measured['static-text'].optimized : measured['static-text'];
        if (!optimized.initial.islandInstances.p50) throw new Error('Optimized fixture did not render a static island');
      }
    }
    const finalLock = createHash('sha256').update(await readFile(join(root, 'package-lock.json'))).digest('hex');
    if (await sourceHash() !== env.sourceSha256 || finalLock !== env.lockSha256) {
      throw new Error('Sources or dependency lock changed during measurement; discard results and rerun');
    }
    return {
      status: 'ok', mode: options.mode, environment: env,
      methodology: {
        environment: 'Node VM with fake wx/Page/Component; not WeChat, DevTools, or a device',
        privacy: 'synthetic fixture only; no patch values recorded or uploaded',
        iterations: options.iterations, warmup: options.warmup, buildSamples: options.buildSamples, buildWarmup: options.buildWarmup,
        startup: comparing ? 'fresh page per sample in the respective reused built bundle/VM; no process or device cold start' : 'fresh page per sample in a reused built bundle/VM; no process or device cold start',
        build: comparing
          ? `same temporary fixture and workspace; baseline and optimized rebuilt sequentially into independent outputs; first build of each may be affected by previous builds, buildWarmup=${options.buildWarmup}; build timings use metrics=${options.instrumentation !== 'off'}, main sizes use metrics=${options.instrumentation === 'on'}; artifacts show each available metrics build`
          : `temporary fixture, same output rebuilt in one process; first build cold if buildWarmup=0, otherwise warm; staticIslands ${options.mode === 'optimized' ? 'on' : 'off'}; build timings use metrics=${options.instrumentation !== 'off'}, sizes use metrics=${options.instrumentation === 'on'}`,
        timing: 'wall-clock JS from load/dispatch through six microtasks, including fake patch cloning/segment sync; on also collects commit/serialization, diff and UTF-8 counts; neither represents screen paint',
        bytes: 'JSON.stringify(patch) UTF-8 estimate, not WeChat bridge bytes; calls/bytes per sample and bytes per individual call',
        percentiles: 'nearest rank; exploratory, not a release or real-device result',
        ...(comparing ? { pairing: 'per scenario and instrumentation: zero-based measured pairs alternate baseline-first on even indices and optimized-first on odd indices; warmups use preceding negative indices and are discarded; differences are optimized minus baseline per pair, with serialization and diff durations summed per sample before differencing' } : {}),
        list: { datasetSize: 100, initialNumToRender: 8, windowSize: 1, itemHeight: 100, viewportHeight: 667, maxToRenderPerBatch: 100, updateCellsBatchingPeriodMs: 100000, timers: 'not advanced; immediate visible-window changes only', layout: 'no fake selector measurements' },
        depth: { templateDepth, leafHostDepths: depths },
        limitations: `Node counts describe serialized nodes, not actual WeChat render nodes. Commit timings cover serialization after React commit, not full React reconciliation; fallback counts cover only rechecked islands. No device rendering, mixed multi-page or real-app scenarios. Instrumentation groups run sequentially${comparing ? '; only baseline and optimized within each group are paired/interleaved' : ', not paired/interleaved'}.`,
      },
      build: comparing ? Object.fromEntries(variants.map((mode) => [mode, builds[mode].build])) : builds[options.mode].build,
      scenarios: result,
    };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export function parseArgs(args): any {
  const result: any = {};
  const names = { '--mode': 'mode', '--iterations': 'iterations', '--warmup': 'warmup', '--build-samples': 'buildSamples', '--build-warmup': 'buildWarmup', '--instrumentation': 'instrumentation' };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--help') return null;
    const name = names[args[i]];
    if (!name || i + 1 >= args.length) throw new Error(`Unknown or incomplete argument: ${args[i]}`);
    const value = args[++i];
    result[name] = ['iterations', 'warmup', 'buildSamples', 'buildWarmup'].includes(name) ? Number(value) : value;
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (!options) {
      console.log('Usage: node --import tsx scripts/benchmark-rendering.ts [--mode baseline|optimized|compare] [--iterations N] [--warmup N] [--build-samples N] [--build-warmup N] [--instrumentation on|off|both]');
    } else {
      const report = await runBenchmark(options);
      console.log(JSON.stringify(report, null, 2));
      if (report.status !== 'ok') process.exitCode = 2;
    }
  } catch (error: any) {
    console.error(`Benchmark failed: ${error.message}`);
    process.exitCode = 1;
  }
}
