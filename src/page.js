import { createElement } from 'react';
import { mount } from './renderer.js';

const fields = ['testID', 'text', 'style', 'hidden'];

function attributesChanged(before, after) {
  const keys = Object.keys(after);
  return keys.length !== Object.keys(before).length || keys.some((key) => before[key] !== after[key]);
}

function diffChildren(previous, next, path, patch) {
  if (previous.length !== next.length || previous.some((node, index) => node.id !== next[index].id)) {
    patch[path] = next;
    return;
  }
  for (let index = 0; index < next.length; index++) {
    const before = previous[index];
    const after = next[index];
    const nodePath = `${path}[${index}]`;
    for (const field of fields) {
      if (before[field] !== after[field]) patch[`${nodePath}.${field}`] = after[field];
    }
    if (attributesChanged(before.attributes ?? {}, after.attributes ?? {})) {
      patch[`${nodePath}.attributes`] = after.attributes ?? {};
    }
    diffChildren(before.children, after.children, `${nodePath}.children`, patch);
  }
}

export function createPage(Screen) {
  return {
    data: { tree: [] },
    onLoad(query = {}) {
      let previous = [];
      this.weappRoot = mount(createElement(Screen, { query }), (next) => {
        const patch = {};
        diffChildren(previous, next, 'tree', patch);
        if (Object.keys(patch).length) this.setData(patch);
        previous = next;
      });
    },
    onWeappEvent(event) {
      return this.weappRoot?.dispatch(event.currentTarget.dataset.nodeId, event);
    },
    onUnload() {
      this.weappRoot?.unmount();
      delete this.weappRoot;
    },
  };
}
