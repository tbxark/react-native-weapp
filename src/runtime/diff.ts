const fields = ['testID', 'text', 'style', 'hidden', 'segment', 'cls'];

function attributesChanged(before: any, after: any) {
  const keys = Object.keys(after);
  return keys.length !== Object.keys(before).length || keys.some((key: any) => before[key] !== after[key]);
}

function diffNode(before: any, after: any, nodePath: any, patch: any) {
  if (before === after) return;
  if (before.shape || after.shape) {
    if (before.shape !== after.shape || before.slots.length !== after.slots.length ||
        before.slots.some((slot: any, index: any) => slot.id !== after.slots[index].id)) {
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
  diffChildren(before.children, after.children, `${nodePath}.children`, patch);
}

function diffChildren(previous: any, next: any, path: any, patch: any) {
  if (previous === next) return;
  const equalLength = previous.length === next.length;
  const appended = previous.length < next.length && previous.every((node: any, index: any) => node.id === next[index].id);
  if (!equalLength && !appended) {
    patch[path] = next;
    return;
  }
  if (!equalLength && previous.length === 0 && path === 'tree') {
    patch[path] = next;
    return;
  }
  for (let index = 0; index < next.length; index++) {
    const before = previous[index];
    const after = next[index];
    const nodePath = `${path}[${index}]`;
    if (index >= previous.length) {
      patch[nodePath] = after;
    } else if (before.id !== after.id) {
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
