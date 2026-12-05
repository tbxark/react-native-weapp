const fields = ['testID', 'text', 'style', 'hidden', 'segment', 'cls'];

function attributesChanged(before: any, after: any) {
  const keys = Object.keys(after);
  return keys.length !== Object.keys(before).length || keys.some((key: any) => before[key] !== after[key]);
}

function diffNode(before: any, after: any, nodePath: any, patch: any) {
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
    if (field === 'segment') {
      if (Boolean(before.segment) !== Boolean(after.segment)) patch[`${nodePath}.segment`] = Boolean(after.segment);
    } else if (before[field] !== after[field]) {
      patch[`${nodePath}.${field}`] = after[field];
    }
  }
  if (attributesChanged(before.attributes ?? {}, after.attributes ?? {})) {
    patch[`${nodePath}.attributes`] = after.attributes ?? {};
  }
  if (after.childRows) diffKeyedChildren(before, after, nodePath, patch);
  else diffChildren(before.children, after.children, `${nodePath}.children`, patch);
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

function diffKeyedChildren(before: any, after: any, nodePath: string, patch: Record<string, any>) {
  diffOrder(before.children, after.children, `${nodePath}.children`, patch);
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
      if (Object.hasOwn(previous, key)) diffNode(previous[key], next[key], rowPath, patch);
      else patch[rowPath] = next[key];
    }
  }
}

function diffChildren(previous: any, next: any, path: any, patch: any) {
  if (previous === next) return;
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
      diffNode(before, after, nodePath, patch);
    }
  }
}

export function diffTree(previous: any, next: any, rootPath: any): any {
  const patch: Record<string, any> = {};
  diffChildren(previous, next, rootPath, patch);
  return patch;
}
