import { createElement } from 'react';
import { applyDiffUpdates, type DataSplice, diffTree, supportsArraySplice } from './diff.js';
import { mount } from './renderer.js';
import { PageContext } from './page-context.js';
import { measureAllLayouts, measureLayouts, publish, registry } from './segments.js';
import { attachNativeUpdateMetrics, emitMetric, metricBytes, metricObserver, metricTime } from './metrics.js';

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
      const holder: any = {
        page: this,
        closed: false,
        hidden: false,
        suspendedLayout: false,
        pageLayout: { write: 0, completed: 0, snapshot: [] },
      };
      // Commits of one turn are applied together: an effect that sets state
      // right after a commit, or several updates inside one event, would
      // otherwise cross to the render layer once per commit. The initial
      // render and the end of every dispatched event flush at once; commits
      // that come from timers or promises flush in a microtask.
      let pending: [any, any, boolean] | null = null;
      let queued = false;
      let mounted = false;
      let initialCached = false;
      const commit = (next: any, segments: any, layoutDirty = true) => {
        const flushSegments = publish(holder, segments, owned);
        const observer = metricObserver();
        const started = observer ? metricTime() : 0;
        const splices: DataSplice[] | undefined = supportsArraySplice(this) ? [] : undefined;
        const patch = diffTree(previous, next, 'tree', splices);
        if (observer) emitMetric(observer, { kind: 'diff', scope: 'page', durationMs: metricTime() - started });
        const paths = Object.keys(patch).length;
        const spliceCount = splices?.length ?? 0;
        if (paths || spliceCount) {
          if (observer)
            emitMetric(observer, {
              kind: 'setData',
              scope: 'page',
              paths: paths + spliceCount,
              bytes: metricBytes(patch) + (spliceCount ? metricBytes(splices) : 0),
            });
          if (layoutDirty) {
            const measurement = { sequence: ++holder.pageLayout.write, items: holder.layout.all(0) };
            applyDiffUpdates(this, splices ?? [], patch, () => {
              if (holder.closed || measurement.sequence < holder.pageLayout.completed) return;
              holder.pageLayout.completed = measurement.sequence;
              holder.pageLayout.snapshot = measurement.items;
              measureLayouts(holder, 0, this);
            });
          } else {
            applyDiffUpdates(this, splices ?? [], patch);
          }
        }
        if (
          !initialCached &&
          options.initialRenderingCache === 'dynamic' &&
          typeof this.setInitialRenderingCache === 'function'
        ) {
          initialCached = true;
          this.setInitialRenderingCache({ tree: next });
        }
        flushSegments();
        previous = next;
      };
      const flush = (): boolean => {
        queued = false;
        if (holder.closed || holder.hidden) return false;
        const args = pending;
        pending = null;
        if (!args) return false;
        commit(...args);
        return Boolean(args[2]);
      };
      holder.flush = flush;
      holder.dispatch = (id: any, event: any) => {
        try {
          return this.weappRoot?.dispatch(id, event);
        } finally {
          if (pending && !holder.hidden) flush();
        }
      };
      this.weappHolder = holder;
      this.weappShareOptions = options.share ?? {};
      this.weappShareHandlers = { message: new Map(), timeline: new Map() };
      this.weappOwnedSegments = owned;
      attachNativeUpdateMetrics(this, 'page');
      this.weappRoot = mount(
        createElement(
          PageContext.Provider,
          { value: this },
          createElement(Screen, { query, ...(options.extraProps ? options.extraProps(this) : {}) }),
        ),
        (next: any, segments: any, layoutDirty = true) => {
          pending = pending ? [next, segments, pending[2] || layoutDirty] : [next, segments, layoutDirty];
          if (mounted && !queued && !holder.hidden) {
            queued = true;
            Promise.resolve().then(flush);
          }
        },
      );
      holder.layout = this.weappRoot.layout;
      this.weappRoot.onImageLoad = () => {
        if (holder.closed || holder.pageLayout.completed <= 0) return;
        if (holder.hidden) {
          holder.suspendedLayout = true;
          return;
        }
        measureAllLayouts(holder, this);
      };
      mounted = true;
      flush();
      if (typeof wx !== 'undefined' && typeof wx.onWindowResize === 'function') {
        this.weappResizeHandler = () => {
          if (holder.hidden) {
            holder.suspendedLayout = true;
            return;
          }
          measureAllLayouts(holder, this);
        };
        wx.onWindowResize(this.weappResizeHandler);
      }
    },
    onShow(this: any) {
      const holder = this.weappHolder;
      if (!holder || holder.closed) return;
      holder.hidden = false;
      const layoutFlushed = holder.flush?.();
      if (holder.suspendedLayout) {
        holder.suspendedLayout = false;
        if (!layoutFlushed && holder.pageLayout.completed > 0) measureAllLayouts(holder, this);
      }
    },
    onHide(this: any) {
      if (options.suspendHiddenUpdates && this.weappHolder) this.weappHolder.hidden = true;
    },
    onWeappEvent(this: any, event: any) {
      return this.weappHolder?.dispatch(event.currentTarget.dataset.nodeId, event);
    },
    onWeappAnimEnd(this: any, detail: any) {
      try {
        return this.weappRoot?.animEnd?.(detail);
      } finally {
        this.weappHolder?.flush?.();
      }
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
