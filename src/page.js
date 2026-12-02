import { createElement } from 'react';
import { diffTree } from './diff.js';
import { mount } from './renderer.js';
import { measureAllLayouts, measureLayouts, publish, registry } from './segments.js';
import { emitMetric, metricBytes, metricObserver, metricTime } from './metrics.js';

export function createPage(Screen, options = {}) {
  return {
    data: { tree: [] },
    onLoad(query = {}) {
      let previous = [];
      const owned = new Set();
      const holder = { page: this, closed: false, pageLayout: { write: 0, completed: 0, snapshot: [] } };
      // Commits of one turn are applied together: an effect that sets state
      // right after a commit, or several updates inside one event, would
      // otherwise cross to the render layer once per commit. The initial
      // render and the end of every dispatched event flush at once; commits
      // that come from timers or promises flush in a microtask.
      let pending = null;
      let queued = false;
      let mounted = false;
      const commit = (next, segments) => {
        const flushSegments = publish(holder, segments, owned);
        const observer = metricObserver();
        const started = observer ? metricTime() : 0;
        const patch = diffTree(previous, next, 'tree');
        if (observer) emitMetric(observer, { kind: 'diff', scope: 'page', durationMs: metricTime() - started });
        const paths = Object.keys(patch).length;
        if (paths) {
          if (observer) emitMetric(observer, { kind: 'setData', scope: 'page', paths, bytes: metricBytes(patch) });
          const measurement = { sequence: ++holder.pageLayout.write, items: holder.layout.all(0) };
          this.setData(patch, () => {
            if (holder.closed || measurement.sequence < holder.pageLayout.completed) return;
            holder.pageLayout.completed = measurement.sequence;
            holder.pageLayout.snapshot = measurement.items;
            measureLayouts(holder, 0, this);
          });
        }
        flushSegments();
        previous = next;
      };
      const flush = () => {
        queued = false;
        const args = pending;
        pending = null;
        if (args && !holder.closed) commit(...args);
      };
      holder.flush = flush;
      holder.dispatch = (id, event) => {
        try {
          return this.weappRoot?.dispatch(id, event);
        } finally {
          if (pending) flush();
        }
      };
      this.weappHolder = holder;
      this.weappOwnedSegments = owned;
      this.weappRoot = mount(createElement(Screen, { query, ...(options.extraProps ? options.extraProps(this) : {}) }), (next, segments) => {
        pending = [next, segments];
        if (mounted && !queued) {
          queued = true;
          Promise.resolve().then(flush);
        }
      });
      holder.layout = this.weappRoot.layout;
      mounted = true;
      flush();
      if (typeof wx !== 'undefined' && typeof wx.onWindowResize === 'function') {
        this.weappResizeHandler = () => measureAllLayouts(holder, this);
        wx.onWindowResize(this.weappResizeHandler);
      }
    },
    onWeappEvent(event) {
      return this.weappHolder?.dispatch(event.currentTarget.dataset.nodeId, event);
    },
    onUnload() {
      if (this.weappHolder) {
        this.weappHolder.closed = true;
        this.weappHolder.pageLayout.snapshot = [];
      }
      if (typeof wx !== 'undefined' && this.weappResizeHandler) wx.offWindowResize?.(this.weappResizeHandler);
      for (const id of this.weappOwnedSegments ?? []) registry.delete(id);
      this.weappOwnedSegments?.clear();
      this.weappRoot?.unmount();
      delete this.weappRoot;
    },
  };
}
