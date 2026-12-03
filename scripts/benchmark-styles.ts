#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const stylePath = new URL('../packages/components/src/components/styles.ts', import.meta.url);
const lockPath = new URL('../pnpm-lock.yaml', import.meta.url);
const sha256 = (source: string) => createHash('sha256').update(source).digest('hex');

function loadConverter(source: string) {
  const exports: any = {};
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(compiled.outputText, { exports, __RN_WEAPP_UNIT__: 'px', __RN_WEAPP_RPX_RATIO__: 2 });
  return exports.toMiniStyle;
}

function distribution(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
}

function workloads() {
  const defaults = {
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    minHeight: 0,
    minWidth: 0,
    position: 'relative',
  };
  const row = { padding: 4, height: 24, backgroundColor: '#eeeeee' };
  const text = { fontSize: 12, color: '#222222' };
  const changing = { width: 0, padding: 4 };
  const nested = {
    opacity: 0.5,
    transform: [{ translateX: 0 }],
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
  };
  const unique = Array.from({ length: 200 }, (_, index) => ({ width: index, padding: index % 5 }));
  return {
    'stable-row-text': (index: number) => ({
      style: [index % 2 ? text : row, undefined],
      defaults: index % 2 ? undefined : defaults,
    }),
    'fresh-inline': (index: number) => ({
      style:
        index % 2
          ? [{ fontSize: 12, color: '#222222' }, null]
          : [{ padding: 4, height: 24, backgroundColor: '#eeeeee' }, undefined],
      defaults: index % 2 ? undefined : defaults,
    }),
    'mutable-scalars': (index: number) => {
      changing.width = index % 5;
      return { style: changing, defaults };
    },
    'cache-churn': (index: number) => ({ style: unique[index % unique.length], defaults }),
    'mutable-nested': (index: number) => {
      nested.transform[0].translateX = index % 120;
      return { style: nested, defaults };
    },
  };
}

export function benchmarkStyles({
  baselineRef,
  iterations = 100,
  warmup = 10,
  conversions = 2000,
}: {
  baselineRef: string;
  iterations?: number;
  warmup?: number;
  conversions?: number;
}) {
  assert.ok(baselineRef, 'Pass --baseline-ref with a pre-optimization commit.');
  for (const [name, value] of Object.entries({ iterations, warmup, conversions })) {
    assert.ok(Number.isSafeInteger(value) && value >= (name === 'warmup' ? 0 : 1), `${name} must be a valid integer`);
  }
  const current = readFileSync(stylePath, 'utf8');
  const lock = readFileSync(lockPath, 'utf8');
  const script = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const baseline = execFileSync('git', ['show', `${baselineRef}:src/components/styles.ts`], {
    cwd: root,
    encoding: 'utf8',
  });
  const results: Record<string, any> = {};
  for (const [name, make] of Object.entries(workloads())) {
    const converters = { baseline: loadConverter(baseline), current: loadConverter(current) };
    for (let index = 0; index < conversions; index++) {
      const { style, defaults } = make(index);
      assert.equal(
        converters.current(style, defaults),
        converters.baseline(style, defaults),
        `${name} conversion ${index}`,
      );
    }
    const samples = { baseline: [] as number[], current: [] as number[], pairedDifference: [] as number[] };
    for (let round = -warmup; round < iterations; round++) {
      const durations: any = {};
      const lengths: any = {};
      for (const mode of (round % 2 ? ['current', 'baseline'] : ['baseline', 'current']) as (
        | 'baseline'
        | 'current'
      )[]) {
        let chars = 0;
        const start = performance.now();
        for (let index = 0; index < conversions; index++) {
          const { style, defaults } = make(index);
          chars += converters[mode](style, defaults).length;
        }
        durations[mode] = performance.now() - start;
        lengths[mode] = chars;
      }
      assert.equal(lengths.current, lengths.baseline);
      if (round >= 0) {
        samples.baseline.push(durations.baseline);
        samples.current.push(durations.current);
        samples.pairedDifference.push(durations.current - durations.baseline);
      }
    }
    results[name] = Object.fromEntries(
      Object.entries(samples).map(([mode, values]) => [mode, { ...distribution(values), samplesMs: values }]),
    );
  }
  assert.equal(readFileSync(stylePath, 'utf8'), current, 'Style source changed during the benchmark.');
  assert.equal(readFileSync(lockPath, 'utf8'), lock, 'Lock file changed during the benchmark.');
  assert.equal(
    readFileSync(fileURLToPath(import.meta.url), 'utf8'),
    script,
    'Benchmark source changed during the benchmark.',
  );
  return {
    environment: {
      node: process.version,
      v8: process.versions.v8,
      platform: process.platform,
      arch: process.arch,
      osRelease: release(),
      typescript: ts.version,
      baselineRef,
      baselineSha256: sha256(baseline),
      currentSha256: sha256(current),
      lockSha256: sha256(lock),
      scriptSha256: sha256(script),
    },
    unit: 'px',
    iterations,
    warmup,
    conversionsPerSample: conversions,
    results,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      'baseline-ref': { type: 'string' },
      iterations: { type: 'string', default: '100' },
      warmup: { type: 'string', default: '10' },
      conversions: { type: 'string', default: '2000' },
    },
  });
  console.log(
    JSON.stringify(
      benchmarkStyles({
        baselineRef: values['baseline-ref'] ?? '',
        iterations: Number(values.iterations),
        warmup: Number(values.warmup),
        conversions: Number(values.conversions),
      }),
      null,
      2,
    ),
  );
}
