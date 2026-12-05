import { applyDiffUpdates, type DataSplice, diffTree, supportsArraySplice } from './diff.js';
import { attachNativeUpdateMetrics, emitMetric, metricBytes, metricObserver, metricTime } from './metrics.js';

export const registry = new Map();
const measureStates = new WeakMap();
const measureReports = new WeakMap();

function measureItems(holder: any, owner: any, instance: any, items: any, current: any, done: any) {
  const selectorIds = [
    ...new Set(
      items.flatMap((item: any) => [
        item.id,
        ...(item.parent != null && item.parentOwner === owner ? [item.parent] : []),
      ]),
    ),
  ];
  const crossParents = [
    ...new Map(
      items
        .filter((item: any) => item.parent != null && item.parentOwner !== owner)
        .map((item: any) => [item.parent, item.parentOwner]),
    ).entries(),
  ];
  let reports: any;
  let sequence: any;
  const registered: any[] = [];
  let completed = false;
  const complete = (action?: any) => {
    if (completed) return;
    completed = true;
    let failed = false;
    let error: any;
    try {
      action?.();
    } catch (cause: any) {
      failed = true;
      error = cause;
    }
    for (const [id, report] of registered) {
      if (--report.active === 0) reports.items.delete(id);
    }
    try {
      done();
    } catch (cause: any) {
      if (!failed) {
        failed = true;
        error = cause;
      }
    }
    if (failed) throw error;
  };

  try {
    const query = instance.createSelectorQuery();
    for (const id of selectorIds) query.select(`.rn-l${id}`).boundingClientRect();
    const canCrossQuery = crossParents.length > 0 && typeof query.in === 'function';
    const crossIds: any[] = [];
    if (canCrossQuery) {
      for (const [parentId, parentOwner] of crossParents) {
        const parentInstance = parentOwner === 0 ? holder.page : registry.get(parentOwner)?.instance;
        const parentQuery =
          parentOwner === 0
            ? holder.page?.createSelectorQuery?.()
            : parentInstance && typeof query.in === 'function'
              ? (holder.page?.createSelectorQuery?.()?.in?.(parentInstance) ?? parentInstance.createSelectorQuery?.())
              : undefined;
        if (parentQuery) {
          crossIds.push([parentId, parentQuery]);
          parentQuery.select(`.rn-l${parentId}`).boundingClientRect();
        }
      }
    }
    reports = measureReports.get(holder);
    if (!reports) {
      reports = { sequence: 0, items: new Map() };
      measureReports.set(holder, reports);
    }
    sequence = ++reports.sequence;
    // Different owners can overlap when a node moves; retain ordering only while queries are in flight.
    for (const item of items) {
      let report = reports.items.get(item.id);
      if (!report) reports.items.set(item.id, (report = { active: 0, latest: 0 }));
      report.active++;
      registered.push([item.id, report]);
    }
    const finishResults = (results: any, crossRects: Map<any, any>) =>
      complete(() => {
        if (!current() || !Array.isArray(results)) return;
        const rects = new Map(selectorIds.map((id: any, index: any) => [id, results[index]]));
        for (const item of items) {
          if (!current()) break;
          const rect = rects.get(item.id);
          if (!rect) continue;
          // A preceding onLayout may synchronously remove or reparent this node.
          const now = holder.layout.item
            ? holder.layout.item(item.id)
            : holder.layout.all(owner).find((live: any) => live.id === item.id);
          const report = reports.items.get(item.id);
          if (
            !now ||
            now.owner !== owner ||
            now.parent !== item.parent ||
            now.parentOwner !== item.parentOwner ||
            report.latest > sequence
          )
            continue;
          report.latest = sequence;
          // Missing parent rectangles intentionally fall back to viewport coordinates.
          const parentRect =
            item.parent != null
              ? item.parentOwner === owner
                ? rects.get(item.parent)
                : crossRects.get(item.parent)
              : undefined;
          holder.layout.report(item.id, rect, parentRect);
        }
      });
    query.exec((results: any) => {
      if (!crossIds.length || !Array.isArray(results) || !current()) {
        finishResults(results, new Map());
        return;
      }
      const crossRects = new Map<any, any>();
      let remaining = crossIds.length;
      for (const [parentId, parentQuery] of crossIds) {
        parentQuery.exec((parentResults: any) => {
          if (Array.isArray(parentResults) && parentResults[0]) crossRects.set(parentId, parentResults[0]);
          if (--remaining === 0) finishResults(results, crossRects);
        });
      }
    });
  } catch (error: any) {
    // A synchronous query failure must not release a later query started by a callback.
    try {
      complete();
    } catch {
      /* Preserve the original error. */
    }
    throw error;
  }
}

function requestMeasurement(holder: any, owner: any, instance: any, all: any, snapshot?: any) {
  if (holder?.closed || !holder?.layout || typeof instance?.createSelectorQuery !== 'function') return;
  const entry = owner === 0 ? undefined : registry.get(owner);
  const attachment = owner === 0 ? holder : entry?.attachment;
  const valid = () =>
    !holder.closed &&
    (owner === 0 ? holder.page === instance : entry && isCurrentSegment(entry, holder, owner, instance, attachment));
  if (!valid()) return;

  let states = measureStates.get(instance);
  if (!states) {
    states = new Map();
    measureStates.set(instance, states);
  }
  let state = states.get(owner);
  if (!state || state.attachment !== attachment) {
    state = { active: false, pending: false, all: false, attachment };
    states.set(owner, state);
  }
  // Serialize resize and commit queries for this attachment, coalescing requests in flight.
  if (all) state.all = true;
  else {
    // An unversioned request must include all live nodes; versioned segment
    // requests otherwise replace an earlier snapshot with the latest one.
    state.snapshot = state.pending && state.snapshot === undefined ? undefined : snapshot;
    state.pending = true;
  }
  if (state.active) return;

  const drain = () => {
    if (!valid() || states.get(owner) !== state || typeof instance.createSelectorQuery !== 'function') return;
    const all = state.all;
    const snapshot = state.snapshot;
    state.pending = false;
    state.all = false;
    state.snapshot = undefined;
    // Never consume unversioned renderer pending: an older callback could
    // discard nodes belonging to a later write. Use only completed writes for
    // real pages and segments, including when a resize is queued in flight.
    const items =
      owner === 0 && holder.pageLayout !== undefined
        ? holder.pageLayout.snapshot
        : all && owner !== 0 && attachment.layoutSnapshot !== undefined
          ? attachment.layoutSnapshot
          : all || snapshot === undefined
            ? holder.layout.all(owner)
            : snapshot;
    if (!items.length) return;
    state.active = true;
    measureItems(holder, owner, instance, items, valid, () => {
      state.active = false;
      if (state.pending || state.all) drain();
    });
  };
  drain();
}

export function measureLayouts(holder: any, owner: any, instance?: any) {
  requestMeasurement(holder, owner, instance, false);
}

function isCurrentSegment(entry: any, holder: any, id: any, instance: any, attachment: any) {
  return (
    !holder.closed &&
    registry.get(id) === entry &&
    entry.mount === holder &&
    entry.instance === instance &&
    entry.attachment === attachment &&
    instance.properties.segment === id
  );
}

function segmentMeasurement(holder: any, id: any, attachment: any) {
  return { sequence: ++attachment.layoutWrite, items: holder.layout?.all(id) };
}

function measureSegmentAndPage(entry: any, holder: any, id: any, instance: any, attachment: any, measurement: any) {
  if (!isCurrentSegment(entry, holder, id, instance, attachment) || measurement.sequence < attachment.layoutCompleted)
    return;
  attachment.layoutCompleted = measurement.sequence;
  attachment.layoutSnapshot = measurement.items;
  try {
    requestMeasurement(holder, id, instance, false, measurement.items);
  } catch (error: any) {
    // A broken segment query must not prevent the page from measuring.
    try {
      if (isCurrentSegment(entry, holder, id, instance, attachment)) measureLayouts(holder, 0, holder.page);
    } catch {
      /* Preserve the segment error. */
    }
    throw error;
  }
  if (isCurrentSegment(entry, holder, id, instance, attachment)) measureLayouts(holder, 0, holder.page);
}

export function measureAllLayouts(holder: any, page: any) {
  if (holder?.closed || !holder?.layout) return;
  const owners = new Set(holder.layout.all().map((item: any) => item.owner));
  let failed = false;
  let error: any;
  for (const owner of owners) {
    const instance = owner === 0 ? page : registry.get(owner)?.instance;
    try {
      requestMeasurement(holder, owner, instance, true);
    } catch (cause: any) {
      if (!failed) {
        failed = true;
        error = cause;
      }
    }
  }
  if (failed) throw error;
}

export function publish(holder: any, segments: any, owned: any): any {
  if (holder.closed) return () => {};
  for (const id of [...owned]) {
    if (!segments.has(id)) {
      registry.delete(id);
      owned.delete(id);
    }
  }
  const pending: any[] = [];
  for (const [id, children] of segments) {
    owned.add(id);
    let entry = registry.get(id);
    if (!entry) {
      entry = { instance: null, shown: undefined, latest: undefined, mount: holder };
      registry.set(id, entry);
    }
    entry.latest = children;
    entry.mount = holder;
    if (entry.instance && entry.shown !== children) pending.push([id, entry]);
  }
  return () => {
    for (const [id, entry] of pending) {
      if (holder.closed) return;
      const instance = entry.instance;
      const attachment = entry.attachment;
      if (!instance || !isCurrentSegment(entry, holder, id, instance, attachment) || entry.shown === entry.latest)
        continue;
      const shown = entry.shown;
      const latest = entry.latest;
      const observer = metricObserver();
      const started = observer ? metricTime() : 0;
      const splices: DataSplice[] | undefined = supportsArraySplice(instance) ? [] : undefined;
      const patch = diffTree(shown, latest, 'tree', splices);
      if (observer) emitMetric(observer, { kind: 'diff', scope: 'segment', durationMs: metricTime() - started });
      const paths = Object.keys(patch).length;
      const spliceCount = splices?.length ?? 0;
      if (paths || spliceCount) {
        if (observer)
          emitMetric(observer, {
            kind: 'setData',
            scope: 'segment',
            paths: paths + spliceCount,
            bytes: metricBytes(patch) + (spliceCount ? metricBytes(splices) : 0),
          });
        const measurement = segmentMeasurement(holder, id, attachment);
        applyDiffUpdates(instance, splices ?? [], patch, () =>
          measureSegmentAndPage(entry, holder, id, instance, attachment, measurement),
        );
      }
      if (entry.shown === shown && isCurrentSegment(entry, holder, id, instance, attachment)) entry.shown = latest;
    }
  };
}

export function createSegmentComponent(): any {
  return {
    options: { virtualHost: true, styleIsolation: 'apply-shared' },
    properties: { segment: { type: Number } },
    data: { tree: [] },
    lifetimes: {
      attached(this: any) {
        const id = this.properties.segment;
        const entry = registry.get(id);
        if (!entry || entry.mount.closed) return;
        const holder = entry.mount;
        const attachment = { layoutWrite: 0, layoutCompleted: 0, layoutSnapshot: [] };
        entry.instance = this;
        entry.attachment = attachment;
        entry.shown = entry.latest;
        holder.layout?.invalidate?.(id);
        attachNativeUpdateMetrics(this, 'segment');
        const patch = { tree: entry.latest };
        const observer = metricObserver();
        if (observer) emitMetric(observer, { kind: 'setData', scope: 'segment', paths: 1, bytes: metricBytes(patch) });
        const measurement = segmentMeasurement(holder, id, attachment);
        this.setData(patch, () => measureSegmentAndPage(entry, holder, id, this, attachment, measurement));
      },
      detached(this: any) {
        const entry = registry.get(this.properties.segment);
        if (entry?.instance === this) {
          entry.instance = null;
          entry.attachment = undefined;
          entry.shown = undefined;
        }
      },
    },
    methods: {
      onWeappEvent(this: any, event: any) {
        const entry = registry.get(this.properties.segment);
        return entry?.mount?.dispatch(event.currentTarget.dataset.nodeId, event);
      },
      onWeappAnimEnd(this: any, detail: any) {
        const entry = registry.get(this.properties.segment);
        try {
          return entry?.mount?.page?.weappRoot?.animEnd?.(detail);
        } finally {
          entry?.mount?.flush?.();
        }
      },
    },
  };
}
