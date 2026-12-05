const fields = ['testID', 'text', 'style', 'hidden', 'segment', 'cls', 'watchMove', 'anim'];

export interface DataSplice {
  path: (string | number)[];
  index: number;
  delCount: number;
  inserts: any[];
}

function parseDataPath(path: string): (string | number)[] {
  const parts: (string | number)[] = [];
  for (const segment of path.split('.')) {
    const bracket = segment.indexOf('[');
    if (bracket === -1) {
      if (segment) parts.push(segment);
      continue;
    }
    const name = segment.slice(0, bracket);
    if (name) parts.push(name);
    for (const match of segment.slice(bracket).matchAll(/\[(\d+)\]/g)) {
      parts.push(Number(match[1]));
    }
  }
  return parts;
}

export function supportsArraySplice(instance: any): boolean {
  return typeof instance?.spliceArrayDataOnPath === 'function' && typeof instance?.applyDataUpdates === 'function';
}

export function applyDiffUpdates(
  instance: any,
  splices: DataSplice[],
  patch: Record<string, any>,
  callback?: () => void,
) {
  const entries = Object.entries(patch);
  if (
    splices.length &&
    typeof instance?.replaceDataOnPath === 'function' &&
    typeof instance?.groupUpdates === 'function'
  ) {
    instance.groupUpdates(() => {
      for (const splice of splices) {
        instance.spliceArrayDataOnPath(splice.path, splice.index, splice.delCount, splice.inserts);
      }
      for (const [path, value] of entries) {
        instance.replaceDataOnPath(parseDataPath(path), value);
      }
    });
    if (callback) instance.setData({}, callback);
    return;
  }
  if (splices.length) {
    for (const splice of splices) {
      instance.spliceArrayDataOnPath(splice.path, splice.index, splice.delCount, splice.inserts);
    }
    instance.applyDataUpdates();
  }
  if (entries.length) {
    if (callback) instance.setData(patch, callback);
    else instance.setData(patch);
  } else if (splices.length && callback) {
    instance.setData({}, callback);
  }
}

function attributesChanged(before: any, after: any) {
  const keys = Object.keys(after);
  return keys.length !== Object.keys(before).length || keys.some((key: any) => before[key] !== after[key]);
}

function diffNode(before: any, after: any, nodePath: any, patch: any, splices?: DataSplice[]) {
  if (before === after) return;
  if (before.shape || after.shape) {
    if (
      before.shape !== after.shape ||
      before.slots.length !== after.slots.length ||
      before.slots.some((slot: any, index: any) => slot.id !== after.slots[index].id)
    ) {
      patch[nodePath] = after;
      return;
    }
    for (let index = 0; index < after.slots.length; index++) {
      const previous = before.slots[index];
      const next = after.slots[index];
      for (const field of Object.keys(next)) {
        if (previous[field] !== next[field]) patch[`${nodePath}.slots[${index}].${field}`] = next[field];
      }
    }
    return;
  }
  if (Boolean(before.childRows) !== Boolean(after.childRows)) {
    patch[nodePath] = after;
    return;
  }
  for (const field of fields) {
    if (field === 'segment' || field === 'watchMove' || field === 'hidden') {
      if (Boolean(before[field]) !== Boolean(after[field])) patch[`${nodePath}.${field}`] = Boolean(after[field]);
    } else if (field === 'anim') {
      if (before.anim !== after.anim) patch[`${nodePath}.anim`] = after.anim ?? null;
    } else {
      const prevVal = before[field] ?? '';
      const nextVal = after[field] ?? '';
      if (prevVal !== nextVal) patch[`${nodePath}.${field}`] = nextVal;
    }
  }
  if (attributesChanged(before.attributes ?? {}, after.attributes ?? {})) {
    patch[`${nodePath}.attributes`] = after.attributes ?? {};
  }
  if (after.childRows) diffKeyedChildren(before, after, nodePath, patch, splices);
  else if (!before.children && after.children) patch[`${nodePath}.children`] = after.children;
  else if (before.children && !after.children) patch[`${nodePath}.children`] = [];
  else if (before.children && after.children) {
    diffChildren(before.children, after.children, `${nodePath}.children`, patch, splices);
  }
}

function diffOrder(previous: { id: number }[], next: { id: number }[], path: string, patch: Record<string, any>) {
  if (next.length < previous.length) {
    patch[path] = next;
    return;
  }
  const changed: number[] = [];
  for (let index = 0; index < next.length; index++) {
    if (previous[index]?.id === next[index].id) continue;
    changed.push(index);
    // Keep a few small moves or appends granular. For shifted runs, send the ID array.
    if (changed.length > 8) {
      patch[path] = next;
      return;
    }
  }
  for (const index of changed) patch[`${path}[${index}]`] = next[index];
}

function diffKeyedChildren(
  before: any,
  after: any,
  nodePath: string,
  patch: Record<string, any>,
  splices?: DataSplice[],
) {
  diffOrder(before.children ?? [], after.children ?? [], `${nodePath}.children`, patch);
  for (let index = 0; index < after.childRows.length; index++) {
    const previous = before.childRows[index];
    const next = after.childRows[index];
    if (previous === next) continue;
    if (!previous || !next || Object.keys(previous).some((key) => !Object.hasOwn(next, key))) {
      patch[`${nodePath}.childRows[${index}]`] = next;
      continue;
    }
    for (const key of Object.keys(next)) {
      if (previous[key] === next[key]) continue;
      const rowPath = `${nodePath}.childRows[${index}].${key}`;
      if (Object.hasOwn(previous, key)) diffNode(previous[key], next[key], rowPath, patch, splices);
      else patch[rowPath] = next[key];
    }
  }
}

function diffChildren(previous: any, next: any, path: any, patch: any, splices?: DataSplice[]) {
  if (previous === next) return;
  if (splices && previous.length > 0 && !(previous.length === 0 && path === 'tree' && next.length)) {
    let prefix = 0;
    const minLen = Math.min(previous.length, next.length);
    while (prefix < minLen && previous[prefix].id === next[prefix].id) prefix++;
    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      previous[previous.length - 1 - suffix].id === next[next.length - 1 - suffix].id
    ) {
      suffix++;
    }
    if (prefix + suffix > 0 && (next.length < previous.length || (next.length > previous.length && suffix > 0))) {
      const delCount = previous.length - prefix - suffix;
      const inserts = next.slice(prefix, next.length - suffix);
      splices.push({ path: parseDataPath(path), index: prefix, delCount, inserts });
      for (let i = 0; i < prefix; i++) {
        if (previous[i] !== next[i]) diffNode(previous[i], next[i], `${path}[${i}]`, patch, splices);
      }
      for (let k = 0; k < suffix; k++) {
        const before = previous[previous.length - suffix + k];
        const nextIndex = next.length - suffix + k;
        const after = next[nextIndex];
        if (before !== after) diffNode(before, after, `${path}[${nextIndex}]`, patch, splices);
      }
      return;
    }
  }
  // WeChat treats an array .length patch as an object, so shortening needs replacement.
  if (next.length < previous.length || (previous.length === 0 && path === 'tree' && next.length)) {
    patch[path] = next;
    return;
  }
  let changedItems = 0;
  for (let index = 0; index < next.length; index++) {
    const before = previous[index];
    const after = next[index];
    if (before === after) continue;
    const nodePath = `${path}[${index}]`;
    if (!before || before.id !== after.id) {
      changedItems++;
      if (next.length >= 16 && changedItems > next.length * 0.75) {
        for (const key of Object.keys(patch)) {
          if (key.startsWith(`${path}[`)) delete patch[key];
        }
        patch[path] = next;
        return;
      }
      patch[nodePath] = after;
    } else {
      diffNode(before, after, nodePath, patch, splices);
    }
  }
}

export function diffTree(previous: any, next: any, rootPath: any, splices?: DataSplice[]): any {
  const patch: Record<string, any> = {};
  diffChildren(previous, next, rootPath, patch, splices);
  return patch;
}
