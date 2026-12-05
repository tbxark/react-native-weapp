import test from 'node:test';
import assert from 'node:assert/strict';
import { diffTree } from '../packages/runtime/src/runtime/diff.js';
import { encodeKeyedChildren } from '../packages/runtime/src/runtime/keyed-children.js';
import { keyedChildrenBuckets } from '../packages/host-spec/src/host.js';

type Attributes = Readonly<Record<string, string | number | boolean>>;
type Slot = Readonly<{ id: number; testID?: string; text?: string; style?: string; cls?: string }>;
type HostNode = Readonly<{
  id: number;
  type: string;
  hidden: boolean;
  testID?: string;
  text?: string;
  style?: string;
  segment?: boolean;
  cls?: string;
  attributes?: Attributes;
  children?: readonly HostNode[];
  shape?: string;
  slots?: readonly Slot[];
}>;
type Tree = readonly HostNode[];
type Patch = Record<string, any>;

function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function host(id: number, children: Tree = [], changes: Partial<HostNode> = {}): HostNode {
  return freeze({
    id,
    type: 'view',
    testID: `host-${id}`,
    text: '',
    style: 'display:flex;padding:8px;',
    hidden: false,
    segment: false,
    cls: 'rn-view',
    attributes: { title: `attribute-${id}`, enabled: true, count: id },
    children,
    ...changes,
  });
}

function island(id: number): HostNode {
  return freeze({
    id,
    type: 'view',
    hidden: false,
    shape: 'static-card-v1',
    slots: [
      { id, testID: '', style: 'width:120px;padding:8px;', cls: 'rn-view' },
      { id: id + 1, testID: '', style: 'font-size:14px;', cls: 'rn-text' },
      { id: id + 2, text: `Static island ${id}: immutable content` },
    ],
  });
}

function row(key: number): HostNode {
  const id = key * 10;
  return host(id, [
    host(id + 1, [host(id + 2, [], { type: '#text', text: `Row ${key}: 深层文字` })], { type: 'text' }),
    host(id + 3, [host(id + 4, [host(id + 5, [], { type: '#text', text: `Deep content for row ${key}` })])]),
    island(id + 6),
  ]);
}

function list(length: number): Tree {
  return freeze(Array.from({ length }, (_, index) => row(index + 1)));
}

function update(node: HostNode, changes: Partial<HostNode>): HostNode {
  return freeze({ ...node, ...changes });
}

function scoped(tree: Tree, nested: boolean): Tree {
  return nested ? freeze([host(-1, [host(-2, tree), host(-3)])]) : tree;
}

function scopePath(nested: boolean): string {
  return nested ? 'tree[0].children[0].children' : 'tree';
}

test('keyed children remove a whole bucket entry and update retained rows without conflicting paths', () => {
  const first = row(1);
  const second = row(1 + keyedChildrenBuckets);
  const sibling = row(2);
  const added = row(2 + keyedChildrenBuckets);
  const before = [{ ...host(1), ...encodeKeyedChildren([first, second, sibling]) }];
  const after = [{ ...host(1), ...encodeKeyedChildren([sibling, update(second, { style: 'width:5px' }), added]) }];
  const patch = diffTree(before, after, 'tree');

  const replacedBucket = `tree[0].childRows[${first.id % keyedChildrenBuckets}]`;
  assert.deepEqual(Object.keys(patch[replacedBucket]), [`n${second.id}`]);
  assert.ok(Object.hasOwn(patch, `tree[0].childRows[${added.id % keyedChildrenBuckets}].n${added.id}`));
  assertSafePaths(patch);
  assert.deepEqual(applyPatch({ tree: before }, patch), { tree: after });
});

test('keyed children clear a vacated bucket and can return to a plain snapshot', () => {
  const first = row(1);
  const sibling = row(2);
  const before = [{ ...host(1), ...encodeKeyedChildren([first, sibling]) }];
  const after = [{ ...host(1), ...encodeKeyedChildren([sibling]) }];
  const patch = diffTree(before, after, 'tree');
  assert.equal(patch[`tree[0].childRows[${first.id % keyedChildrenBuckets}]`], null);
  assert.deepEqual(applyPatch({ tree: before }, patch), { tree: after });
  const empty = [host(1)];
  const emptyPatch = diffTree(after, empty, 'tree');
  assert.deepEqual(Object.keys(emptyPatch), ['tree[0]']);
  assert.deepEqual(applyPatch({ tree: after }, emptyPatch), { tree: empty });
});

// Kept independent of diffTree so equivalent patch application is not a circular assertion.
function priorDiffTree(previous: Tree, next: Tree, rootPath: string): Patch {
  const patch: Patch = {};
  const fields = ['testID', 'text', 'style', 'hidden', 'segment', 'cls'];
  function attributesChanged(before: any, after: any): boolean {
    const keys = Object.keys(after);
    return keys.length !== Object.keys(before).length || keys.some((key) => before[key] !== after[key]);
  }
  function diffNode(before: any, after: any, nodePath: string): void {
    if (before === after) return;
    if (before.shape || after.shape) {
      if (
        before.shape !== after.shape ||
        before.slots.length !== after.slots.length ||
        before.slots.some((slot: any, index: number) => slot.id !== after.slots[index].id)
      ) {
        patch[nodePath] = after;
        return;
      }
      for (let index = 0; index < after.slots.length; index++) {
        const previousSlot = before.slots[index];
        const nextSlot = after.slots[index];
        for (const field of Object.keys(nextSlot)) {
          if (previousSlot[field] !== nextSlot[field]) patch[`${nodePath}.slots[${index}].${field}`] = nextSlot[field];
        }
      }
      return;
    }
    for (const field of fields) {
      if (field === 'segment') {
        if (Boolean(before.segment) !== Boolean(after.segment)) patch[`${nodePath}.segment`] = Boolean(after.segment);
      } else if (before[field] !== after[field]) {
        patch[`${nodePath}.${field}`] = after[field];
      }
    }
    if (attributesChanged(before.attributes ?? {}, after.attributes ?? {})) {
      patch[`${nodePath}.attributes`] = after.attributes ?? {};
    }
    diffChildren(before.children, after.children, `${nodePath}.children`);
  }
  function diffChildren(before: any, after: any, path: string): void {
    if (before === after) return;
    const equalLength = before.length === after.length;
    const appended =
      before.length < after.length && before.every((node: any, index: number) => node.id === after[index].id);
    if (!equalLength && !appended) {
      patch[path] = after;
      return;
    }
    if (!equalLength && before.length === 0 && path === 'tree') {
      patch[path] = after;
      return;
    }
    for (let index = 0; index < after.length; index++) {
      const previousNode = before[index];
      const nextNode = after[index];
      const nodePath = `${path}[${index}]`;
      if (index >= before.length || previousNode.id !== nextNode.id) patch[nodePath] = nextNode;
      else diffNode(previousNode, nextNode, nodePath);
    }
  }
  diffChildren(previous, next, rootPath);
  return patch;
}

function pathParts(path: string): (string | number)[] {
  assert.match(path, /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\[\d+\])*$/);
  const parts = Array.from(path.matchAll(/([A-Za-z_$][\w$]*)|\[(\d+)\]/g), (match) => match[1] ?? Number(match[2]));
  assert.ok(!parts.includes('length'), `WeChat does not truncate arrays with ${path}`);
  return parts;
}

function assertSafePaths(patch: Patch): void {
  const paths = new Set(Object.keys(patch));
  for (const path of paths) {
    pathParts(path);
    let parent = path;
    while (true) {
      const boundary = Math.max(parent.lastIndexOf('.'), parent.lastIndexOf('['));
      if (boundary < 0) break;
      parent = parent.slice(0, boundary);
      assert.ok(!paths.has(parent), `conflicting parent/descendant patches: ${parent} and ${path}`);
    }
  }
}

// Cloning and rejecting .length prevent JS-only mutation semantics from hiding invalid bridge patches.
function applyPatch(data: Record<string, any>, patch: Patch): Record<string, any> {
  assertSafePaths(patch);
  const result = structuredClone(data);
  for (const [path, value] of Object.entries(patch)) {
    const parts = pathParts(path);
    let target = result;
    for (const part of parts.slice(0, -1)) {
      assert.ok(target !== null && typeof target === 'object', `missing parent in ${path}`);
      if (typeof part === 'number') assert.ok(Array.isArray(target), `not an array in ${path}`);
      target = target[part];
    }
    assert.ok(target !== null && typeof target === 'object', `missing target in ${path}`);
    const last = parts.at(-1)!;
    if (typeof last === 'number') assert.ok(Array.isArray(target), `not an array in ${path}`);
    target[last] = structuredClone(value);
  }
  return result;
}

function check(previous: Tree, next: Tree, rootPath = 'tree'): { prior: Patch; current: Patch } {
  freeze(previous);
  freeze(next);
  const beforeSnapshot = structuredClone(previous);
  const nextSnapshot = structuredClone(next);
  const data = { [rootPath]: previous, untouched: { value: 'preserved' } };
  const prior = priorDiffTree(previous, next, rootPath);
  const current: Patch = diffTree(previous, next, rootPath);
  const expected = { [rootPath]: next, untouched: { value: 'preserved' } };
  assert.deepEqual(applyPatch(data, prior), expected, 'prior patch must reconstruct the exact next snapshot');
  assert.deepEqual(applyPatch(data, current), expected, 'current patch must reconstruct the exact next snapshot');
  assert.deepEqual(previous, beforeSnapshot, 'previous snapshot was mutated');
  assert.deepEqual(next, nextSnapshot, 'next snapshot was mutated');
  return { prior, current };
}

function assertWholePositions(patch: Patch, path: string, next: Tree, positions: number[]): void {
  assert.deepEqual(Object.keys(patch).sort(), positions.map((index) => `${path}[${index}]`).sort());
  for (const index of positions) assert.deepEqual(patch[`${path}[${index}]`], next[index]);
}

test('independent patch application clones inputs and values and rejects unsafe paths', () => {
  const data = { tree: [host(1)], untouched: { value: 'preserved' } };
  const replacement = [host(2)];
  const applied = applyPatch(data, { tree: replacement });
  assert.notStrictEqual(applied.tree, replacement);
  assert.notStrictEqual(applied.tree[0], replacement[0]);
  assert.notStrictEqual(applied.untouched, data.untouched);
  applied.tree[0].attributes.title = 'changed only in applied data';
  applied.tree.push(host(3));
  assert.equal(replacement.length, 1);
  assert.equal(replacement[0].attributes!.title, 'attribute-2');
  assert.deepEqual(data.tree, [host(1)]);
  assert.throws(() => applyPatch(data, { 'tree.length': 0 }), /WeChat/);
  assert.throws(() => applyPatch(data, { tree: [], 'tree[0].text': 'conflict' }), /conflicting/);
  assert.throws(() => applyPatch({}, { 'tree[0]': host(1) }), /missing target/);
});

test('initial empty root uses a full tree assignment, including an uninitialized Page', () => {
  for (const size of [1, 2, 15, 16, 24]) {
    const next = list(size);
    const { prior, current } = check([], next);
    assert.deepEqual(prior, { tree: next });
    assert.deepEqual(current, { tree: next });
    assert.deepEqual(applyPatch({}, current), { tree: next });
  }
  assert.deepEqual(check([], []).current, {});
  const previous = list(3);
  assert.deepEqual(check(previous, previous).current, {});
  assert.deepEqual(check(previous, structuredClone(previous)).current, {});
});

test('append still diffs same-ID prefix fields, deep children and island slots', () => {
  for (const nested of [false, true]) {
    const previous = list(15);
    const first = previous[0];
    const next = freeze([
      update(first, {
        testID: 'changed-test-id',
        text: 'changed prefix',
        style: 'padding:16px;',
        hidden: true,
        segment: true,
        cls: 'rn-updated',
        attributes: { title: 'changed', enabled: false },
        children: [
          update(first.children![0], {
            children: [update(first.children![0].children![0], { text: 'deep changed text' })],
          }),
          first.children![1],
          update(first.children![2], {
            slots: first.children![2].slots!.map((slot, index) =>
              index === 2 ? { ...slot, text: 'changed island' } : slot,
            ),
          }),
        ],
      }),
      ...previous.slice(1),
      row(10001),
    ]);
    const { current, prior } = check(scoped(previous, nested), scoped(next, nested));
    const path = scopePath(nested);
    assert.deepEqual(current, prior);
    for (const field of ['testID', 'text', 'style', 'hidden', 'segment', 'cls', 'attributes']) {
      assert.deepEqual(current[`${path}[0].${field}`], next[0][field as keyof HostNode]);
    }
    assert.equal(current[`${path}[0].children[0].children[0].text`], 'deep changed text');
    assert.equal(current[`${path}[0].children[2].slots[2].text`], 'changed island');
    assert.deepEqual(current[`${path}[15]`], next[15]);
    assert.ok(!Object.hasOwn(current, path));
  }
});

test('growth does not call the old preliminary array .every append scan', () => {
  const previous = list(16);
  const next = freeze([update(previous[0], { text: 'prefix update' }), ...previous.slice(1), row(10001)]);
  const guarded = new Proxy(previous, {
    get(target, property, receiver) {
      assert.notEqual(property, 'every', 'growth must not perform the preliminary append scan');
      return Reflect.get(target, property, receiver);
    },
  });
  for (const nested of [false, true]) {
    const before = scoped(previous, nested);
    const after = scoped(next, nested);
    const current: Patch = diffTree(scoped(guarded, nested), after, 'tree');
    assert.deepEqual(applyPatch({ tree: before }, current), { tree: after });
    assert.deepEqual(current, priorDiffTree(before, after, 'tree'));
  }
});

test('1000-row middle insertion emits exactly 501 whole positions and under 60% of prior bytes', (t) => {
  const previous = list(1000);
  const next = freeze([...previous.slice(0, 500), row(10001), ...previous.slice(500)]);
  const { prior, current } = check(previous, next);
  assert.deepEqual(prior, { tree: next });
  assertWholePositions(
    current,
    'tree',
    next,
    Array.from({ length: 501 }, (_, index) => index + 500),
  );
  const priorBytes = Buffer.byteLength(JSON.stringify(prior), 'utf8');
  const currentBytes = Buffer.byteLength(JSON.stringify(current), 'utf8');
  assert.ok(currentBytes < priorBytes * 0.6, `${currentBytes} bytes must be under 60% of ${priorBytes}`);
  t.diagnostic(
    `middle insertion: prior=${priorBytes} bytes, current=${currentBytes} bytes, positions=${Object.keys(current).length}`,
  );
  const nested = check(scoped(previous, true), scoped(next, true)).current;
  assertWholePositions(
    nested,
    scopePath(true),
    next,
    Array.from({ length: 501 }, (_, index) => index + 500),
  );
});

test('near-front growth replaces the full array without previously emitted descendant patches', () => {
  const previous = list(1000);
  // Position zero keeps its ID but changes before the identity threshold is reached.
  const next = freeze([
    update(previous[0], { text: 'prefix must survive fallback' }),
    row(10001),
    ...previous.slice(1),
  ]);
  for (const nested of [false, true]) {
    const { current } = check(scoped(previous, nested), scoped(next, nested));
    assert.deepEqual(current, { [scopePath(nested)]: next });
    assertSafePaths(current);
  }
  const before = scoped(previous, true);
  const wrapped = scoped(next, true)[0];
  const after = freeze([
    update(wrapped, {
      text: 'outer update',
      attributes: { title: 'outer changed' },
      children: [
        update(wrapped.children![0], { text: 'parent update' }),
        update(wrapped.children![1], { text: 'sibling update' }),
      ],
    }),
  ]);
  assert.deepEqual(check(before, after).current, {
    'tree[0].text': 'outer update',
    'tree[0].attributes': { title: 'outer changed' },
    'tree[0].children[0].text': 'parent update',
    [scopePath(true)]: next,
    'tree[0].children[1].text': 'sibling update',
  });
});

test('two-item swaps emit exactly two whole nodes for small, large and nested arrays', () => {
  for (const size of [2, 16, 1000]) {
    const previous = list(size);
    const next = [...previous];
    const left = size === 1000 ? 200 : 0;
    const right = size === 1000 ? 800 : size - 1;
    [next[left], next[right]] = [next[right], next[left]];
    for (const nested of [false, true]) {
      const { current } = check(scoped(previous, nested), scoped(next, nested));
      assertWholePositions(current, scopePath(nested), next, [left, right]);
    }
  }
});

test('75% cutoff is strict, counts only identities and uses the resulting array length', () => {
  for (const nested of [false, true]) {
    const path = scopePath(nested);
    const previous = list(16);
    for (const changed of [12, 13]) {
      const next = freeze([
        ...previous.slice(1, changed),
        previous[0],
        ...previous.slice(changed, -1),
        update(previous[15], { text: 'same key', style: 'width:42px;', attributes: {} }),
      ]);
      const { current } = check(scoped(previous, nested), scoped(next, nested));
      if (changed === 13) {
        assert.deepEqual(current, { [path]: next });
      } else {
        const wholeNodes = Object.fromEntries(Object.entries(current).filter(([key]) => /^.*\[\d+\]$/.test(key)));
        assertWholePositions(
          wholeNodes,
          path,
          next,
          Array.from({ length: 12 }, (_, index) => index),
        );
        assert.equal(current[`${path}[15].text`], 'same key');
        assert.equal(current[`${path}[15].style`], 'width:42px;');
        assert.deepEqual(current[`${path}[15].attributes`], {});
        assert.equal(Object.keys(current).length, 15, 'field path count must not trigger identity fallback');
      }
    }
    for (const [size, insertion, replace] of [
      [14, 0, false],
      [15, 4, false],
      [15, 3, true],
    ] as const) {
      const before = list(size);
      const after = freeze([...before.slice(0, insertion), row(10001), ...before.slice(insertion)]);
      const { current } = check(scoped(before, nested), scoped(after, nested));
      if (replace) assert.deepEqual(current, { [path]: after });
      else
        assertWholePositions(
          current,
          path,
          after,
          Array.from({ length: after.length - insertion }, (_, index) => insertion + index),
        );
    }
    for (const size of [2, 15, 16]) {
      const before = list(size);
      const after = freeze([...before].reverse());
      const { current } = check(scoped(before, nested), scoped(after, nested));
      if (size >= 16) assert.deepEqual(current, { [path]: after });
      else
        assertWholePositions(
          current,
          path,
          after,
          before.flatMap((node, index) => (node.id !== after[index].id ? [index] : [])),
        );
    }
    const allFieldsChanged = freeze(previous.map((node) => update(node, { text: 'updated', style: 'width:1px;' })));
    const fieldsPatch = check(scoped(previous, nested), scoped(allFieldsChanged, nested)).current;
    assert.ok(!Object.hasOwn(fieldsPatch, path));
    assert.equal(Object.keys(fieldsPatch).length, 32);
  }
});

test('shrinking always replaces arrays, including empty root and deeply nested children', () => {
  for (const nested of [false, true]) {
    for (const size of [1, 3, 17]) {
      const previous = list(size);
      for (const next of [freeze(previous.slice(0, -1)), freeze([]) as Tree]) {
        const { current, prior } = check(scoped(previous, nested), scoped(next, nested));
        assert.deepEqual(current, { [scopePath(nested)]: next });
        assert.deepEqual(current, prior);
      }
    }
    const next = list(2);
    const initialized = check(scoped([], nested), scoped(next, nested)).current;
    if (nested) assertWholePositions(initialized, scopePath(nested), next, [0, 1]);
    else assert.deepEqual(initialized, { tree: next });
    if (nested) {
      const large = list(16);
      assert.deepEqual(check(scoped([], true), scoped(large, true)).current, { [scopePath(true)]: large });
    }
  }
});

test('static-island slot updates, shape/slot replacement and same-ID generic migrations are complete', () => {
  const beforeIsland = island(100);
  const changedSlots = update(beforeIsland, {
    slots: beforeIsland.slots!.map((slot, index) =>
      index === 2
        ? { ...slot, text: 'updated island text' }
        : { ...slot, style: 'width:80px;', cls: 'rn-changed', testID: 'changed-slot' },
    ),
  });
  const variants = [
    changedSlots,
    update(changedSlots, { shape: 'static-card-v2' }),
    update(beforeIsland, {
      slots: [beforeIsland.slots![0], { ...beforeIsland.slots![1], id: 200 }, beforeIsland.slots![2]],
    }),
    update(beforeIsland, { slots: beforeIsland.slots!.slice(0, 2) }),
    host(100, [host(101, [host(102, [], { type: '#text', text: 'generic fallback' })], { type: 'text' })]),
  ];
  for (const nested of [false, true]) {
    const path = `${scopePath(nested)}[0]`;
    const granular = check(scoped([beforeIsland], nested), scoped([changedSlots], nested)).current;
    assert.equal(granular[`${path}.slots[2].text`], 'updated island text');
    assert.equal(granular[`${path}.slots[0].style`], 'width:80px;');
    assert.ok(!Object.hasOwn(granular, path));
    for (const after of variants.slice(1)) {
      assert.deepEqual(check(scoped([beforeIsland], nested), scoped([after], nested)).current, { [path]: after });
      assert.deepEqual(check(scoped([after], nested), scoped([beforeIsland], nested)).current, {
        [path]: beforeIsland,
      });
    }
  }
  const previous = freeze([host(-10, [beforeIsland]), host(-11, [])]);
  const next = freeze([host(-10, []), host(-11, [changedSlots])]);
  const { current } = check(previous, next);
  assert.deepEqual(current, { 'tree[0].children': [], 'tree[1].children[0]': changedSlots });
});

test('custom populated rootPath uses the same safe indexed and shrinking rules', () => {
  const previous = list(4);
  const inserted = freeze([previous[0], row(10001), ...previous.slice(1)]);
  assertWholePositions(check(previous, inserted, 'segmentTree').current, 'segmentTree', inserted, [1, 2, 3, 4]);
  assert.deepEqual(check(inserted, [], 'segmentTree').current, { segmentTree: [] });
});

function seededRandom(seed: number): (limit: number) => number {
  let state = seed >>> 0;
  return (limit) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 0x100000000) * limit);
  };
}

function locations(tree: Tree, prefix: number[] = []): { path: number[]; node: HostNode }[] {
  return tree.flatMap((node, index) => {
    const path = [...prefix, index];
    return [{ path, node }, ...locations(node.children ?? [], path)];
  });
}

function changeAt(tree: Tree, path: number[], transform: (node: HostNode) => HostNode): Tree {
  const [head, ...tail] = path;
  return freeze(
    tree.map((node, index) =>
      index !== head
        ? node
        : tail.length === 0
          ? transform(node)
          : update(node, { children: changeAt(node.children!, tail, transform) }),
    ),
  );
}

test('seeded immutable edit sequences reconstruct exact snapshots with both algorithms', () => {
  const operations = [
    'insert',
    'remove',
    'swap',
    'reverse',
    'text',
    'style',
    'attribute',
    'island',
    'migration',
  ] as const;
  for (const seed of [0x12345678, 0x5eedc0de, 0xdecafbad]) {
    const random = seededRandom(seed);
    let previous = list(24);
    let newKey = 10001;
    const counts = Object.fromEntries(operations.map((name) => [name, 0]));
    let nestedArrayEdits = 0;
    for (let round = 0; round < 24; round++) {
      const shuffled = [...operations];
      for (let index = shuffled.length - 1; index > 0; index--) {
        const other = random(index + 1);
        [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
      }
      for (const operation of shuffled) {
        const nodes = locations(previous);
        let next: Tree;
        if (['insert', 'remove', 'swap', 'reverse'].includes(operation)) {
          const minimum = operation === 'insert' ? 0 : operation === 'remove' ? 1 : 2;
          const candidates = nodes.filter(
            ({ path, node }) =>
              node.type === 'view' && !node.shape && path.length <= 3 && node.children!.length >= minimum,
          );
          const parent = candidates.length && random(2) === 1 ? candidates[random(candidates.length)] : undefined;
          const before = parent ? parent.node.children! : previous;
          const after = [...before];
          if (operation === 'insert') after.splice(random(after.length + 1), 0, row(newKey++));
          else if (operation === 'remove') after.splice(random(after.length), 1);
          else if (operation === 'reverse') after.reverse();
          else {
            const left = random(after.length);
            const right = (left + 1 + random(after.length - 1)) % after.length;
            [after[left], after[right]] = [after[right], after[left]];
          }
          next = parent ? changeAt(previous, parent.path, (node) => update(node, { children: after })) : freeze(after);
          if (parent) nestedArrayEdits++;
        } else {
          const candidates = nodes.filter(({ node }) =>
            operation === 'island' || operation === 'migration' ? Boolean(node.shape) : !node.shape,
          );
          assert.ok(candidates.length > 0, `seed ${seed}: no candidate for ${operation}`);
          const selected = candidates[random(candidates.length)];
          const revision = `seed-${seed}-round-${round}-${random(10000)}`;
          if (operation === 'migration') {
            const generic = host(selected.node.id, [host(newKey++ * 10, [], { type: '#text', text: revision })]);
            const intermediate = changeAt(previous, selected.path, () => generic);
            for (const nested of [false, true]) check(scoped(previous, nested), scoped(intermediate, nested));
            next = changeAt(intermediate, selected.path, () =>
              update(selected.node, { shape: `migrated-${revision}` }),
            );
            for (const nested of [false, true]) check(scoped(intermediate, nested), scoped(next, nested));
          } else if (operation === 'island') {
            next = changeAt(previous, selected.path, (node) =>
              update(node, {
                slots: node.slots!.map((slot, index) =>
                  index === 2 ? { ...slot, text: revision } : { ...slot, style: `width:${random(200)}px;` },
                ),
              }),
            );
          } else {
            next = changeAt(previous, selected.path, (node) =>
              update(
                node,
                operation === 'attribute'
                  ? { attributes: random(2) ? {} : { title: revision, count: round, enabled: false } }
                  : operation === 'text'
                    ? { text: revision }
                    : { style: `width:${random(200)}px;padding:${round}px;` },
              ),
            );
          }
        }
        for (const nested of [false, true]) {
          try {
            check(scoped(previous, nested), scoped(next, nested));
          } catch (error) {
            throw new Error(`seed=${seed}, round=${round}, operation=${operation}, nested=${nested}`, { cause: error });
          }
        }
        previous = next;
        counts[operation]++;
      }
    }
    assert.deepEqual(
      Object.values(counts),
      operations.map(() => 24),
    );
    assert.ok(nestedArrayEdits > 0, 'the sequence must edit arrays inside deep host children too');
  }
});
