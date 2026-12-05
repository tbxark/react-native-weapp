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
import { keyedChildrenBuckets, templateDepth } from '../packages/host-spec/dist/host.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = fileURLToPath(new URL('./benchmark-rendering-fixture.tsx', import.meta.url));
const route = 'pages/benchmark/index';
const scenarios = {
  'static-text': [['update', 'advance']],
  fallback: [
    ['empty', 'advance'],
    ['array', 'advance'],
    ['restore', 'advance'],
  ],
  'dynamic-style': [
    ['theme', 'advance'],
    ['unit', 'advance'],
    ['restore', 'advance'],
  ],
  list: [
    ['scroll-reuse', 'scroll', 500],
    ['scroll-stable', 'scroll', 510],
    ['scroll-far', 'scroll', 3000],
    ['insert', 'insert'],
    ['remove', 'remove'],
    ['scroll-back', 'scroll', 0],
  ],
  'large-tree': [['update', 'advance']],
  'keyed-list': [
    ['insert', 'insert'],
    ['remove', 'remove'],
    ['reorder', 'reorder'],
  ],
  'frequent-text': [['updates', 'text-updates']],
  'animation-60': [['frames', 'animation-frames']],
  'deep-before': [['update', 'advance']],
  'deep-boundary': [['update', 'advance']],
  'deep-after': [['update', 'advance']],
  'deep-nested': [['update', 'advance']],
  'deep-siblings': [
    ['single', 'advance-left'],
    ['both', 'advance-both'],
    ['batch', 'advance-batch'],
  ],
};
const depths = {
  'deep-before': templateDepth - 4,
  'deep-boundary': templateDepth - 1,
  'deep-after': templateDepth,
  'deep-nested': templateDepth * 2 + 2,
  'deep-siblings': templateDepth * 2 + 2,
};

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

function snapshotChildren(node): any[] {
  if (!node.childRows) return node.children ?? [];
  return node.children.map(({ id }) => {
    const child = node.childRows[id % keyedChildrenBuckets]?.[`n${id}`];
    if (child?.id !== id) throw new Error(`Missing serialized child ${id}`);
    return child;
  });
}

async function filesUnder(directory, prefix = ''): Promise<any> {
  const files: any[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...(await filesUnder(join(directory, entry.name), relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort();
}

async function sourceHash(): Promise<any> {
  const hash = createHash('sha256');
  const packages = ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web'];
  for (const directory of ['src', 'types', ...packages.map((name) => `packages/${name}/src`)]) {
    for (const name of await filesUnder(join(root, directory))) {
      hash
        .update(`${directory}/${name}`.replaceAll('\\', '/'))
        .update('\0')
        .update(await readFile(join(root, directory, name)));
    }
  }
  for (const file of [
    'package.json',
    'pnpm-workspace.yaml',
    ...packages.map((name) => `packages/${name}/package.json`),
  ]) {
    hash
      .update(file)
      .update('\0')
      .update(await readFile(join(root, file)));
  }
  hash.update('fixture\0').update(await readFile(fixture));
  hash.update('benchmark\0').update(await readFile(fileURLToPath(import.meta.url)));
  return hash.digest('hex');
}

async function environment(): Promise<any> {
  const version = async (name) =>
    JSON.parse(await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
  return {
    node: process.version,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch,
    osRelease: release(),
    dependencies: {
      react: await version('react'),
      'react-reconciler': await version('react-reconciler'),
      rolldown: await version('rolldown'),
    },
    lockSha256: createHash('sha256')
      .update(await readFile(join(root, 'pnpm-lock.yaml')))
      .digest('hex'),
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

// VM timers run only when explicitly drained/advanced. performance.now stays
// real so deterministic animation time never becomes a CPU-duration measurement.
export function createFrameClock(): any {
  const epoch = 1000000;
  let now = epoch;
  let nextId = 0;
  const timers = new Map<number, any>();
  function advance(target): any {
    let ticks = 0;
    let callbacks = 0;
    while (true) {
      const due = [...timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort(([a, left], [b, right]) => left.at - right.at || a - b)[0];
      if (!due) break;
      if (++callbacks > 10000) throw new Error('VM timer did not yield');
      const [id, timer] = due;
      timers.delete(id);
      now = timer.at;
      if (timer.delay === 16) ticks += 1;
      timer.callback(...timer.args);
    }
    now = target;
    return ticks;
  }
  const ClockDate = new Proxy(Date, {
    apply: () => new Date(now).toString(),
    construct: (target, args) => Reflect.construct(target, args.length ? args : [now]),
    get: (target, property) => (property === 'now' ? () => now : Reflect.get(target, property)),
  });
  return {
    Date: ClockDate,
    setTimeout(callback, delay = 0, ...args): any {
      const id = ++nextId;
      const milliseconds = Math.max(0, Number(delay) || 0);
      timers.set(id, { callback, args, at: now + milliseconds, delay: milliseconds });
      return id;
    },
    clearTimeout(id): any {
      timers.delete(id);
    },
    elapsed(): any {
      return now - epoch;
    },
    pendingFrames(): any {
      return [...timers.values()].filter((timer) => timer.delay === 16).length;
    },
    pendingTimers(): any {
      return timers.size;
    },
    reset(): any {
      timers.clear();
      now = epoch;
    },
    flushCurrentTimers(): any {
      return advance(now);
    },
    advanceFrame(): any {
      return advance(now + 16);
    },
  };
}

// Mirrors the package integration tests: load generated CJS modules together in
// VM contexts and attach/detach segment components when their hosts appear.
function loadProject(output): any {
  const clock = createFrameClock();
  const modules = new Map<any, any>();
  let pageDefinition;
  let segmentDefinition;
  const wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, screenWidth: 375, screenHeight: 667, pixelRatio: 2 }),
  };
  function load(path): any {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (id) => load(resolve(dirname(path), id)),
        Page: (definition) => {
          pageDefinition = definition;
        },
        Component: (definition) => {
          segmentDefinition = definition;
        },
        wx,
        console,
        performance,
        Date: clock.Date,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        queueMicrotask,
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, 'components/rn-segment/index.js'));
  load(join(output, `${route}.js`));

  return function create(instrumented): any {
    clock.reset();
    const instances = new Map<any, any>();
    let writes = 0;
    let measurements: any = null;
    let syncing = false;
    let syncAgain = false;
    let page;
    function record(kind, change): any {
      writes += 1;
      if (instrumented && measurements) {
        measurements[kind].push(payloadBytes(change));
        measurements[`${kind}Paths`].push(Object.keys(change).length);
      }
    }
    function requestSync(): any {
      if (syncing) {
        syncAgain = true;
        return;
      }
      syncing = true;
      try {
        do {
          syncAgain = false;
          const reachable = new Set<any>();
          const entered = new Set<any>();
          function walk(tree): any {
            for (const node of tree) {
              walk(snapshotChildren(node));
              if (!node.segment) continue;
              reachable.add(node.id);
              let instance = instances.get(node.id);
              if (!instance) {
                instance = {
                  ...segmentDefinition.methods,
                  properties: { segment: node.id },
                  data: { tree: [] },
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
              if (!entered.has(node.id)) {
                entered.add(node.id);
                walk(instance.data.tree);
              }
            }
          }
          walk(page.data.tree);
          for (const [id, instance] of instances) {
            if (!reachable.has(id)) {
              segmentDefinition.lifetimes.detached.call(instance);
              instances.delete(id);
            }
          }
        } while (syncAgain);
      } finally {
        syncing = false;
      }
    }
    page = {
      ...pageDefinition,
      data: { tree: [] },
      setData(change, callback): any {
        record('page', change);
        applyPatch(this.data, change);
        requestSync();
        if (callback) queueMicrotask(() => callback.call(this));
      },
    };
    return {
      page,
      instances,
      clock,
      writes(): any {
        return writes;
      },
      advanceFrame(): any {
        return clock.advanceFrame();
      },
      start(): any {
        measurements = { page: [], segment: [], pagePaths: [], segmentPaths: [], stages: [] };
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
      walk(snapshotChildren(node));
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

async function settle(fake?): Promise<any> {
  // Animation updates can schedule React's zero-delay host callback after a
  // microtask. Drain only currently due work, never advance to the next tick or
  // a long list-window timer. Ordinary measured phases flush microtasks only;
  // teardown also drains due callbacks so the reused scheduler is not stranded.
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
    if (fake && fake.clock.flushCurrentTimers()) throw new Error('Microtask flushing ran an extra animation tick');
  }
}

function dispatch(fake, action, value, timestamp): any {
  const nodes = visibleNodes(fake);
  const id = action === 'scroll' ? 'list' : action;
  const node = nodes.find((item) => item.testID === id);
  if (!node) throw new Error(`Fixture control missing: ${id}`);
  const instance =
    [...fake.instances.values()].find((item) => {
      const pending = [...item.data.tree];
      while (pending.length) {
        const child = pending.pop();
        if (child.id === node.id) return true;
        pending.push(...snapshotChildren(child));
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
    return (node.text ?? '') + [...snapshotChildren(node), ...(segment?.data.tree ?? [])].map(textUnder).join('');
  }
  const animated = nodes.find((node) => node.testID === 'animated');
  const cellSnapshots = new Map(
    nodes.filter((node) => /^cell-/.test(node.testID)).map((node) => [node.testID, JSON.stringify(node)]),
  );
  return {
    nodeCount: nodes.length,
    islandCount: nodes.filter((node) => node.shape).length,
    segmentInstances: fake.instances.size,
    cells,
    cellSnapshots,
    style: styled?.style,
    animationStyle: animated?.style,
    leafText: textUnder(leaf),
    staticText: textUnder(textNode),
    fallbackText: textUnder(fallbackNode),
    branchTexts: [0, 1].map((branch) => textUnder(nodes.find((node) => node.testID === `branch-${branch}`))),
  };
}

function assertCellOrder(current, expected, previous?): any {
  if (
    current.cells.size !== expected.length ||
    [...current.cells.keys()].some((key, index) => key !== expected[index])
  ) {
    throw new Error('Repeated rows did not preserve the expected keyed order');
  }
  if (
    previous &&
    [...current.cells].some(
      ([key, id]) =>
        previous.cells.has(key) &&
        (previous.cells.get(key) !== id || previous.cellSnapshots.get(key) !== current.cellSnapshots.get(key)),
    )
  ) {
    throw new Error('Stable keyed rows lost their host IDs or fixed subtree snapshots');
  }
}

function animationPosition(current): any {
  const opacity = Number(current.animationStyle?.match(/(?:^|;)opacity:([-+\d.e]+)/)?.[1]);
  const translateX = Number(current.animationStyle?.match(/translateX\(([-+\d.e]+)(?:px)?\)/)?.[1]);
  if (!Number.isFinite(opacity) || !Number.isFinite(translateX)) throw new Error('Animated styles were not rendered');
  return { opacity, translateX };
}

async function measureUpdates(fake, animated): Promise<any> {
  const distinct = new Set<any>();
  const updateEndToEndMs: number[] = [];
  const frameStart = fake.clock.elapsed();
  for (let step = 1; step <= 60; step += 1) {
    const beforeWrites = fake.writes();
    const start = performance.now();
    if (animated) {
      if (fake.advanceFrame() !== 1) throw new Error('Expected one actual animation tick per measured frame');
    } else dispatch(fake, 'advance', undefined, step);
    await settle(animated ? fake : undefined);
    updateEndToEndMs.push(performance.now() - start);
    const current = snapshot(fake);
    if (fake.writes() <= beforeWrites)
      throw new Error(`${animated ? 'Animation frame' : 'Text update'} ${step} did not apply a patch`);
    if (animated) {
      const { opacity, translateX } = animationPosition(current);
      if (Math.abs(opacity - step / 60) > 1e-9 || Math.abs(translateX - step * 2) > 1e-9) {
        throw new Error('Animation frame did not reach its expected JS-driver position');
      }
      distinct.add(current.animationStyle);
    } else {
      if (current.staticText !== `frequent ${step}`)
        throw new Error('Frequent text update did not render its distinct value');
      distinct.add(current.staticText);
    }
  }
  if (distinct.size !== 60) throw new Error('Workload did not produce 60 distinct updates');
  if (animated && (fake.clock.elapsed() - frameStart !== 960 || fake.clock.pendingFrames()))
    throw new Error('Animation did not finish after 60 measured frames');
  return {
    elapsedMs: updateEndToEndMs.reduce((sum, duration) => sum + duration, 0),
    updates: 60,
    distinctUpdates: distinct.size,
    updateEndToEndMs,
    ...(animated ? { frames: 60, frameClockMs: fake.clock.elapsed() - frameStart } : {}),
  };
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
      if (action === 'animation-frames') {
        dispatch(fake, 'animate', undefined, index);
        await settle();
        // timing establishes startTime on its FIRST tick, not on start().
        if (fake.advanceFrame() !== 1) throw new Error('Animation priming tick was missing');
        await settle(fake);
        const primed = animationPosition(snapshot(fake));
        if (primed.opacity !== 0 || primed.translateX !== 0)
          throw new Error('Animation did not prime at its initial position');
      }
      fake.start();
      let workload: any;
      let elapsedMs;
      if (action === 'text-updates' || action === 'animation-frames') {
        workload = await measureUpdates(fake, action === 'animation-frames');
        elapsedMs = workload.elapsedMs;
      } else {
        const start = performance.now();
        if (action === 'load') fake.page.onLoad({ scenario, depth: depths[scenario] });
        else dispatch(fake, action, value, index);
        await settle();
        elapsedMs = performance.now() - start;
      }
      const calls = fake.finish();
      if (instrumented) {
        for (const scope of ['page', 'segment']) {
          const recorded = calls.stages.filter((item) => item.kind === 'setData' && item.scope === scope);
          if (
            recorded.length !== calls[scope].length ||
            recorded.some(
              (record, item) => record.bytes !== calls[scope][item] || record.paths !== calls[`${scope}Paths`][item],
            )
          ) {
            throw new Error(`Instrumentation mismatch for ${scope} setData`);
          }
        }
      }
      const current = snapshot(fake);
      if (!initial) initial = current;
      const reusedCells = previous
        ? [...current.cells].filter(([key, id]) => previous.cells.get(key) === id).length
        : 0;
      phases[phase] = {
        ...workload,
        elapsedMs,
        calls,
        nodeCount: current.nodeCount,
        islandCount: current.islandCount,
        segmentInstances: current.segmentInstances,
        renderedCells: current.cells.size,
        reusedCells,
      };
      if (scenario !== 'animation-60' && fake.clock.elapsed() !== 0)
        throw new Error('Ordinary scenario advanced VM timers');
      if (scenario === 'large-tree') {
        assertCellOrder(
          current,
          Array.from({ length: 1000 }, (_, item) => `cell-large-${item}`),
          previous,
        );
        if (phase === 'update' && current.staticText === initial.staticText) {
          throw new Error('Large tree must change only the top label, preserving all fixed rows');
        }
      }
      if (scenario === 'keyed-list') {
        const expected = Array.from({ length: 1000 }, (_, item) => `cell-keyed-${item}`);
        if (phase === 'insert') expected.splice(500, 0, 'cell-keyed--1');
        if (phase === 'reorder') [expected[500], expected[501]] = [expected[501], expected[500]];
        assertCellOrder(current, expected, previous);
        if (phase === 'remove') assertCellOrder(current, expected, initial);
        if (phase === 'insert' && [...previous.cells.values()].includes(current.cells.get('cell-keyed--1')))
          throw new Error('Inserted row reused an existing host ID');
      }
      if (scenario === 'static-text' && phase === 'update' && current.staticText === initial.staticText)
        throw new Error('Text update did not change');
      if (scenario === 'fallback' && phase === 'empty' && current.fallbackText !== '')
        throw new Error('Empty fallback did not render');
      if (scenario === 'fallback' && phase === 'array' && current.fallbackText !== 'leftright')
        throw new Error('Array fallback did not render');
      if (scenario === 'fallback' && phase === 'restore' && current.fallbackText !== 'restored')
        throw new Error('Island did not restore');
      if (scenario.startsWith('deep-') && phase === 'update' && current.leafText === initial.leafText)
        throw new Error('Deep update did not change the leaf');
      if (scenario === 'dynamic-style' && phase === 'theme' && current.style === initial.style)
        throw new Error('Style did not change');
      if (scenario === 'dynamic-style' && phase === 'unit' && current.style === previous.style)
        throw new Error('Style unit did not change');
      if (scenario === 'dynamic-style' && phase === 'restore' && current.style !== initial.style)
        throw new Error('Style did not restore');
      if (scenario === 'deep-siblings') {
        const expected = { initial: [0, 0], single: [1, 0], both: [2, 1], batch: [5, 4] }[phase];
        if (
          current.segmentInstances !== 4 ||
          current.branchTexts.some((text, branch) => text !== `branch ${branch}: ${expected[branch]}`)
        )
          throw new Error('Sibling segments did not render their final independent values');
        if (
          instrumented &&
          phase !== 'initial' &&
          (calls.page.length !== 0 ||
            calls.segment.length !== (phase === 'single' ? 1 : 2) ||
            calls.segmentPaths.some((paths) => paths !== 1))
        )
          throw new Error('Leaf updates cascaded or repeated segment writes');
        if (instrumented && phase === 'batch' && calls.stages.filter((record) => record.kind === 'commit').length !== 1)
          throw new Error('One event did not batch its three state updates');
      }
      if (scenario === 'list' && phase === 'scroll-stable') {
        assertCellOrder(current, [...previous.cells.keys()], previous);
        if (instrumented && (calls.page.length || calls.segment.length))
          throw new Error('Scrolling inside the same window crossed the setData bridge');
      }
      if (scenario === 'list' && phase === 'scroll-reuse' && !reusedCells)
        throw new Error('List did not reuse any visible cells');
      if (scenario === 'list' && phase === 'scroll-far') {
        if (reusedCells) throw new Error('List did not move its window');
        listBeforeInsert = current.cells;
      }
      if (
        scenario === 'list' &&
        phase === 'insert' &&
        [...current.cells.keys()].every((key) => listBeforeInsert.has(key))
      )
        throw new Error('List insertion did not change the window');
      if (
        scenario === 'list' &&
        phase === 'remove' &&
        ([...current.cells.keys()].some((key) => !listBeforeInsert.has(key)) ||
          current.cells.size !== listBeforeInsert.size)
      )
        throw new Error('List deletion did not restore the window');
      previous = current;
    }
    if (scenario === 'animation-60') {
      // Start another unmeasured animation to verify that page unmount cancels
      // the shared tick timer, rather than merely observing a completed run.
      dispatch(fake, 'animate', undefined, 1000);
      await settle();
      if (fake.clock.pendingFrames() !== 1) throw new Error('Cancellation check did not start an animation');
    }
    return phases;
  } finally {
    try {
      await settle();
      fake.close();
      await settle(fake);
      // oxlint-disable-next-line no-unsafe-finally -- cleanup must surface a failed unload check
      if (fake.clock.pendingFrames()) throw new Error('Page unload did not cancel animation timers');
      // oxlint-disable-next-line no-unsafe-finally -- cleanup must surface leaked VM timers
      if (fake.clock.pendingTimers()) throw new Error('Page unload left pending VM timers');
    } finally {
      fake.finish();
      fake.clock.reset();
    }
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
      samples: values.map((value) => publicSample(value, instrumented)),
    };
    for (const key of ['updates', 'distinctUpdates', 'frames', 'frameClockMs']) {
      if (values[0][key] !== undefined) metrics[key] = distribution(values.map((value) => value[key]));
    }
    if (values[0].updateEndToEndMs)
      metrics.updateEndToEndMs = distribution(values.flatMap((value) => value.updateEndToEndMs));
    if (instrumented) {
      const renders = values.map((value) => value.calls.stages.filter((record) => record.kind === 'react-render'));
      const commits = values.map((value) => value.calls.stages.filter((record) => record.kind === 'commit'));
      const diffs = values.map((value) => value.calls.stages.filter((record) => record.kind === 'diff'));
      metrics.reactRendersPerSample = distribution(renders.map((records) => records.length));
      metrics.reactRenderMsPerCommit = distribution(renders.flat().map((record) => record.durationMs));
      metrics.reactRenderMsPerSample = distribution(
        renders.map((records) => records.reduce((sum, record) => sum + record.durationMs, 0)),
      );
      metrics.commitsPerSample = distribution(commits.map((records) => records.length));
      metrics.serializationMsPerCommit = distribution(commits.flat().map((record) => record.durationMs));
      metrics.serializationMsPerSample = distribution(
        commits.map((records) => records.reduce((sum, record) => sum + record.durationMs, 0)),
      );
      metrics.diffMsPerSample = distribution(
        diffs.map((records) => records.reduce((sum, record) => sum + record.durationMs, 0)),
      );
      metrics.hostNodesPerCommit = distribution(commits.flat().map((record) => record.nodes));
      metrics.islandCandidatesPerCommit = distribution(commits.flat().map((record) => record.candidates));
      metrics.islandChecksPerCommit = distribution(commits.flat().map((record) => record.islandChecks));
      metrics.islandVerificationMsPerCommit = distribution(commits.flat().map((record) => record.islandVerificationMs));
      metrics.diffMsPerCall = distribution(diffs.flat().map((record) => record.durationMs));
      for (const kind of ['page', 'segment']) {
        const calls = values.map((value) => value.calls[kind]);
        const paths = values.map((value) =>
          value.calls.stages
            .filter((record) => record.kind === 'setData' && record.scope === kind)
            .map((record) => record.paths),
        );
        metrics[kind] = {
          callsPerSample: distribution(calls.map((items) => items.length)),
          bytesPerSample: distribution(calls.map((items) => items.reduce((sum, item) => sum + item, 0))),
          bytesPerCall: distribution(calls.flat()),
          pathsPerSample: distribution(paths.map((items) => items.reduce((sum, item) => sum + item, 0))),
          pathsPerCall: distribution(paths.flat()),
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

// One numeric whitelist for compare pairs AND ordinary raw samples. Stage
// summaries remain separate so additional measured stages can be added later.
function publicSample(value, instrumented): any {
  const result: any = {
    endToEndMs: value.elapsedMs,
    nodes: value.nodeCount,
    islandInstances: value.islandCount,
    segmentInstances: value.segmentInstances,
    renderedCells: value.renderedCells,
    reusedCells: value.reusedCells,
  };
  for (const key of ['updates', 'distinctUpdates', 'frames', 'frameClockMs', 'updateEndToEndMs']) {
    if (value[key] !== undefined) result[key] = value[key];
  }
  if (instrumented) {
    result.pagePayloadBytes = value.calls.page;
    result.segmentPayloadBytes = value.calls.segment;
    for (const scope of ['page', 'segment']) {
      result[`${scope}PathCounts`] = value.calls.stages
        .filter((record) => record.kind === 'setData' && record.scope === scope)
        .map((record) => record.paths);
    }
    result.stages = {
      reactRenders: value.calls.stages
        .filter((record) => record.kind === 'react-render')
        .map(({ phase, durationMs }) => ({ phase, durationMs })),
      commits: value.calls.stages
        .filter((record) => record.kind === 'commit')
        .map(({ durationMs, nodes, candidates, islands, islandChecks, islandVerificationMs, fallbacks }) => ({
          durationMs,
          nodes,
          candidates,
          islands,
          islandChecks,
          islandVerificationMs,
          fallbacks,
        })),
      diffs: value.calls.stages
        .filter((record) => record.kind === 'diff')
        .map(({ scope, durationMs }) => ({ scope, durationMs })),
      setData: value.calls.stages
        .filter((record) => record.kind === 'setData')
        .map(({ scope, paths, bytes }) => ({ scope, paths, bytes })),
    };
  }
  return result;
}

function publicPhases(phases, instrumented): any {
  return Object.fromEntries(
    Object.entries<any>(phases).map(([phase, value]) => [phase, publicSample(value, instrumented)]),
  );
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
    for (const key of ['updates', 'distinctUpdates', 'frames', 'frameClockMs']) {
      if (values[0][0][key] !== undefined) metrics[key] = delta((value) => value[key]);
    }
    if (instrumented) {
      metrics.reactRendersPerSample = delta((value) => value.stages.reactRenders.length);
      metrics.reactRenderMsPerSample = delta((value) =>
        value.stages.reactRenders.reduce((sum, record) => sum + record.durationMs, 0),
      );
      metrics.commitsPerSample = delta((value) => value.stages.commits.length);
      metrics.serializationMsPerSample = delta((value) =>
        value.stages.commits.reduce((sum, record) => sum + record.durationMs, 0),
      );
      metrics.islandVerificationMsPerSample = delta((value) =>
        value.stages.commits.reduce((sum, record) => sum + record.islandVerificationMs, 0),
      );
      metrics.diffMsPerSample = delta((value) =>
        value.stages.diffs.reduce((sum, record) => sum + record.durationMs, 0),
      );
      for (const scope of ['page', 'segment']) {
        metrics[scope] = {
          callsPerSample: delta((value) => value[`${scope}PayloadBytes`].length),
          bytesPerSample: delta((value) => value[`${scope}PayloadBytes`].reduce((sum, bytes) => sum + bytes, 0)),
          pathsPerSample: delta((value) => value[`${scope}PathCounts`].reduce((sum, paths) => sum + paths, 0)),
        };
      }
    }
    result[phase] = metrics;
  }
  return result;
}

export function validateOptions(options): any {
  if (!['baseline', 'optimized', 'compare'].includes(options.mode))
    throw new Error('mode must be baseline, optimized, or compare');
  if (
    options.comparison !== undefined &&
    !['static-islands', 'react-compiler', 'keyed-children'].includes(options.comparison)
  )
    throw new Error('comparison must be static-islands, react-compiler or keyed-children');
  if (!['on', 'off', 'both'].includes(options.instrumentation))
    throw new Error('instrumentation must be on, off, or both');
  for (const [name, min] of [
    ['iterations', 1],
    ['warmup', 0],
    ['buildSamples', 1],
    ['buildWarmup', 0],
  ]) {
    if (!Number.isSafeInteger(options[name]) || options[name] < min || options[name] > 10000)
      throw new Error(`${name} must be an integer between ${min} and 10000`);
  }
}

function optimizationOptions(comparison, mode): any {
  return {
    staticIslands: comparison === 'static-islands' && mode === 'optimized',
    reactCompiler: comparison === 'react-compiler' && mode === 'optimized',
    ...(comparison === 'keyed-children' && { keyedChildren: mode === 'optimized' }),
  };
}

async function buildMode(cwd, options, mode, outDir): Promise<any> {
  const { reactCompiler, ...renderOptimization } = optimizationOptions(options.comparison, mode);
  const config = {
    pages: { [route]: './Fixture.jsx' },
    outDir,
    env: false,
    expoConfig: {},
    unit: 'px',
    reactCompiler,
    renderOptimization: { ...renderOptimization, metrics: options.instrumentation !== 'off' },
  };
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
    uninstrumentedOutput = await buildWeapp(
      {
        ...config,
        outDir: `${outDir}-uninstrumented`,
        renderOptimization: { ...config.renderOptimization, metrics: false },
      },
      cwd,
    );
  }
  const sizes = await artifactSizes(uninstrumentedOutput);
  if (options.comparison === 'static-islands' && mode === 'optimized' && !sizes.shapeDefinitions)
    throw new Error('Optimized build produced no static island templates');
  const build = { milliseconds: distribution(times), samplesMs: times, ...sizes };
  if (options.mode === 'compare') {
    build.artifacts =
      options.instrumentation === 'both'
        ? { on: await artifactSizes(output), off: sizes }
        : { [options.instrumentation]: sizes };
  }
  return { build, outputs: { on: output, off: uninstrumentedOutput } };
}

export async function runBenchmark(input = {}): Promise<any> {
  const options = {
    mode: 'baseline',
    comparison: 'static-islands',
    iterations: 20,
    warmup: 2,
    buildSamples: 3,
    buildWarmup: 1,
    instrumentation: 'both',
    ...input,
  };
  if (options.comparison === undefined) options.comparison = 'static-islands';
  validateOptions(options);
  const env = await environment();
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-benchmark-'));
  try {
    await copyFile(fixture, join(cwd, 'Fixture.jsx'));
    const comparing = options.mode === 'compare';
    const variants = comparing ? ['baseline', 'optimized'] : [options.mode];
    const optimizations = Object.fromEntries(
      variants.map((mode) => [mode, optimizationOptions(options.comparison, mode)]),
    );
    const builds = {};
    for (const mode of variants)
      builds[mode] = await buildMode(cwd, options, mode, comparing ? `output-${mode}` : 'output');
    const result: any = {};
    const modes = options.instrumentation === 'both' ? ['on', 'off'] : [options.instrumentation];
    for (const instrumentation of modes) {
      const instrumented = instrumentation === 'on';
      const creates = {};
      for (const mode of variants) creates[mode] = loadProject(builds[mode].outputs[instrumentation]);
      result[instrumentation] = {};
      for (const scenario of Object.keys(scenarios)) {
        if (comparing) {
          const samples = await collectPairs(
            (mode) => sample(creates[mode], scenario, instrumented),
            options.warmup,
            options.iterations,
          );
          const pairs = samples.map(({ index, order, baseline, optimized }) => ({
            index,
            order,
            baseline: publicPhases(baseline, instrumented),
            optimized: publicPhases(optimized, instrumented),
          }));
          result[instrumentation][scenario] = {
            baseline: summarize(
              samples.map((pair) => pair.baseline),
              instrumented,
            ),
            optimized: summarize(
              samples.map((pair) => pair.optimized),
              instrumented,
            ),
            pairs,
            pairedDifferences: pairedDifferences(pairs, instrumented),
          };
        } else {
          const create = creates[options.mode];
          for (let index = 0; index < options.warmup; index += 1) await sample(create, scenario, instrumented);
          const samples: any[] = [];
          for (let index = 0; index < options.iterations; index += 1)
            samples.push(await sample(create, scenario, instrumented));
          result[instrumentation][scenario] = summarize(samples, instrumented);
        }
      }
    }
    if (options.comparison === 'static-islands' && variants.includes('optimized')) {
      for (const instrumentation of modes) {
        const measured = result[instrumentation];
        const optimized = comparing ? measured['static-text'].optimized : measured['static-text'];
        if (!optimized.initial.islandInstances.p50) throw new Error('Optimized fixture did not render a static island');
      }
    }
    const finalLock = createHash('sha256')
      .update(await readFile(join(root, 'pnpm-lock.yaml')))
      .digest('hex');
    if ((await sourceHash()) !== env.sourceSha256 || finalLock !== env.lockSha256) {
      throw new Error('Sources or dependency lock changed during measurement; discard results and rerun');
    }
    return {
      status: 'ok',
      mode: options.mode,
      comparison: options.comparison,
      environment: env,
      methodology: {
        environment: 'Node VM with fake wx/Page/Component; not WeChat, DevTools, or a device',
        privacy: 'synthetic fixture only; no patch values recorded or uploaded',
        iterations: options.iterations,
        warmup: options.warmup,
        buildSamples: options.buildSamples,
        buildWarmup: options.buildWarmup,
        optimizations,
        startup: comparing
          ? 'fresh page per sample in the respective reused built bundle/VM; no process or device cold start'
          : 'fresh page per sample in a reused built bundle/VM; no process or device cold start',
        build: comparing
          ? `same temporary fixture and workspace; baseline and optimized rebuilt sequentially into independent outputs; optimization toggles are listed by mode; first build of each may be affected by previous builds, buildWarmup=${options.buildWarmup}; build timings use metrics=${options.instrumentation !== 'off'}, main sizes use metrics=${options.instrumentation === 'on'}; artifacts show each available metrics build`
          : `temporary fixture, same output rebuilt in one process; first build cold if buildWarmup=0, otherwise warm; staticIslands ${optimizations[options.mode].staticIslands ? 'on' : 'off'}; reactCompiler ${optimizations[options.mode].reactCompiler ? 'on' : 'off'}; build timings use metrics=${options.instrumentation !== 'off'}, sizes use metrics=${options.instrumentation === 'on'}`,
        timing:
          'real performance.now elapsed JS time from load/dispatch or explicit frame advance through six microtasks, including fake patch cloning/segment sync; repeated-update phases sum 60 individual elapsed intervals, excluding snapshot assertions and animation priming; VM Date.now/setTimeout/clearTimeout use a deterministic clock, not the CPU-duration clock; on also collects production-profiling React Profiler actualDuration (subtree render/reconciliation including render-phase host work), separate commit/serialization, diff and UTF-8 counts; Profiler excludes serialization, diff, event dispatch, commit effects and paint; profiling overhead means on/off timings are not interchangeable; neither represents screen paint',
        bytes:
          'JSON.stringify(patch) UTF-8 estimate, not WeChat bridge bytes; calls/bytes/changed-path counts per sample and bytes/paths per individual setData call; path counts come from existing numeric setData stages',
        percentiles: 'nearest rank; exploratory, not a release or real-device result',
        ...(comparing
          ? {
              pairing:
                'per scenario and instrumentation: zero-based measured pairs alternate baseline-first on even indices and optimized-first on odd indices; warmups use preceding negative indices and are discarded; differences are optimized minus baseline per pair, with serialization and diff durations summed per sample before differencing',
            }
          : {}),
        list: {
          datasetSize: 100,
          initialNumToRender: 8,
          windowSize: 1,
          itemHeight: 100,
          viewportHeight: 667,
          maxToRenderPerBatch: 100,
          updateCellsBatchingPeriodMs: 100000,
          timers: 'not advanced; immediate visible-window changes only',
          layout: 'no fake selector measurements',
          stableScrollOffsets: [500, 510],
          stableScroll: 'same mounted window and host IDs/subtree snapshots; no page or segment setData expected',
        },
        workloads: {
          'deep-siblings': {
            branches: 2,
            segmentInstances: 4,
            update:
              'single leaf, both leaves, then three functional updates in one event; assert final branch values, no page writes and one patch per changed leaf segment; no ancestor-segment cascade',
          },
          'large-tree': {
            rows: 1000,
            hostsPerRow: 2,
            update:
              'top-level state re-executes all View/Text rows with fixed styles; only the top label changes; no memoized rows',
          },
          'keyed-list': {
            items: 1000,
            insertionIndex: 500,
            reorderIndices: [500, 501],
            windowed: false,
            update:
              'stable-key middle insertion, removal, then adjacent middle swap; exact order and preserved host IDs asserted after every phase',
          },
          'frequent-text': {
            updates: 60,
            microtasksPerUpdate: 6,
            update:
              '60 separate dispatched updates with patch flushing and distinct intermediate/final text assertions; not one batched event',
          },
          'animation-60': {
            frames: 60,
            frameIntervalMs: 16,
            durationMs: 960,
            primingFrames: 1,
            microtasksPerFrame: 6,
            driver:
              'actual Animated.timing/useAnimatedValue JS driver with linear easing, opacity and translateX; first tick primes startTime before measurement; then advance 60 * 16ms; every frame applies a distinct update and final styles are asserted; unload cancels a restarted unmeasured animation',
          },
        },
        frameClock:
          'VM timers are reset/cleared for every fresh page in the reused VM; ordinary scenarios never advance timers, so long list-window timers cannot fire accidentally; animation and teardown drain currently due zero-delay React work without advancing time; no real sleeps',
        depth: { templateDepth, leafHostDepths: depths },
        limitations: `Node counts describe serialized nodes, not actual WeChat render nodes. Commit timings cover serialization after React commit; reactRenderMs uses Profiler actualDuration, not wall-clock time or just component functions; fallback counts cover only rechecked islands. No device rendering, mixed multi-page or real-app scenarios. Instrumentation groups run sequentially${comparing ? '; only baseline and optimized within each group are paired/interleaved' : ', not paired/interleaved'}.`,
      },
      build: comparing
        ? Object.fromEntries(variants.map((mode) => [mode, builds[mode].build]))
        : builds[options.mode].build,
      scenarios: result,
    };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export function parseArgs(args): any {
  const result: any = {};
  const names = {
    '--mode': 'mode',
    '--comparison': 'comparison',
    '--iterations': 'iterations',
    '--warmup': 'warmup',
    '--build-samples': 'buildSamples',
    '--build-warmup': 'buildWarmup',
    '--instrumentation': 'instrumentation',
  };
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
      console.log(
        'Usage: node --import tsx scripts/benchmark-rendering.ts [--mode baseline|optimized|compare] [--comparison static-islands|react-compiler|keyed-children] [--iterations N] [--warmup N] [--build-samples N] [--build-warmup N] [--instrumentation on|off|both]\nComparison defaults to static-islands. Baseline disables all optimizations; optimized enables only the selected optimization. Instrumentation controls metrics independently.',
      );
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
