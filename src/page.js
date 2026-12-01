import { createElement } from 'react';
import { diffTree } from './diff.js';
import { mount } from './renderer.js';
import { measureAllLayouts, measureLayouts, publish, registry } from './segments.js';

export function createPage(Screen) {
  return {
    data: { tree: [] },
    onLoad(query = {}) {
      let previous = [];
      const owned = new Set();
      const holder = { dispatch: (id, event) => this.weappRoot?.dispatch(id, event), page: this };
      this.weappOwnedSegments = owned;
      this.weappRoot = mount(createElement(Screen, { query }), (next, segments) => {
        const flushSegments = publish(holder, segments, owned);
        const patch = diffTree(previous, next, 'tree');
        if (Object.keys(patch).length) this.setData(patch, () => measureLayouts(holder, 0, this));
        flushSegments();
        previous = next;
      });
      holder.layout = this.weappRoot.layout;
      if (typeof wx !== 'undefined' && typeof wx.onWindowResize === 'function') {
        this.weappResizeHandler = () => measureAllLayouts(holder, this);
        wx.onWindowResize(this.weappResizeHandler);
      }
    },
    onWeappEvent(event) {
      return this.weappRoot?.dispatch(event.currentTarget.dataset.nodeId, event);
    },
    onUnload() {
      if (typeof wx !== 'undefined' && this.weappResizeHandler) wx.offWindowResize?.(this.weappResizeHandler);
      for (const id of this.weappOwnedSegments ?? []) registry.delete(id);
      this.weappOwnedSegments?.clear();
      this.weappRoot?.unmount();
      delete this.weappRoot;
    },
  };
}
