import { createElement } from 'react';
import { diffTree } from './diff.js';
import { mount } from './renderer.js';
import { PageContext } from './page-context.js';
import { measureAllLayouts, measureLayouts, publish, registry } from './segments.js';
import { emitMetric, metricBytes, metricObserver, metricTime } from './metrics.js';

export function createPage(Screen: any, options: any = {}): any {
  return {
    ...(options.share?.message && {
      onShareAppMessage(this: any, event: any) {
        return [...(this.weappShareHandlers?.message?.values() ?? [])].at(-1)?.(event) ?? {};
      },
    }),
    ...(options.share?.timeline && {
      onShareTimeline(this: any) {
        return [...(this.weappShareHandlers?.timeline?.values() ?? [])].at(-1)?.() ?? {};
      },
    }),
    data: { tree: [] },
    onLoad(this: any, query: any = {}) {
      let previous: any = [];
      const owned = new Set();
      const holder: any = { page: this, closed: false, pageLayout: { write: 0, completed: 0, snapshot: [] } };
      // Commits of one turn are applied together: an effect that sets state
      // right after a commit, or several updates inside one event, would
      // otherwise cross to the render layer once per commit. The initial
      // render and the end of every dispatched event flush at once; commits
      // that come from timers or promises flush in a microtask.
      let pending: [any, any] | null = null;
      let queued = false;
      let mounted = false;
      const commit = (next: any, segments: any) => {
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
      holder.dispatch = (id: any, event: any) => {
        try {
          return this.weappRoot?.dispatch(id, event);
        } finally {
          if (pending) flush();
        }
      };
      this.weappHolder = holder;
      this.weappShareOptions = options.share ?? {};
      this.weappShareHandlers = { message: new Map(), timeline: new Map() };
      this.weappOwnedSegments = owned;
      this.weappRoot = mount(
        createElement(
          PageContext.Provider,
          { value: this },
          createElement(Screen, { query, ...(options.extraProps ? options.extraProps(this) : {}) }),
        ),
        (next: any, segments: any) => {
          pending = [next, segments];
          if (mounted && !queued) {
            queued = true;
            Promise.resolve().then(flush);
          }
        },
      );
      holder.layout = this.weappRoot.layout;
      mounted = true;
      flush();
      if (typeof wx !== 'undefined' && typeof wx.onWindowResize === 'function') {
        this.weappResizeHandler = () => measureAllLayouts(holder, this);
        wx.onWindowResize(this.weappResizeHandler);
      }
    },
    onWeappEvent(this: any, event: any) {
      return this.weappHolder?.dispatch(event.currentTarget.dataset.nodeId, event);
    },
    onUnload(this: any) {
      if (this.weappHolder) {
        this.weappHolder.closed = true;
        this.weappHolder.pageLayout.snapshot = [];
      }
      if (typeof wx !== 'undefined' && this.weappResizeHandler) wx.offWindowResize?.(this.weappResizeHandler);
      for (const id of this.weappOwnedSegments ?? []) registry.delete(id);
      this.weappOwnedSegments?.clear();
      this.weappShareHandlers?.message.clear();
      this.weappShareHandlers?.timeline.clear();
      this.weappRoot?.unmount();
      delete this.weappRoot;
    },
  };
}
