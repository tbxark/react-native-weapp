import { diffTree } from './diff.js';
import { emitMetric, metricBytes, metricObserver, metricTime } from './metrics.js';

export const registry = new Map();
const measureStates = new WeakMap();

function measureItems(holder, owner, instance, items, done) {
  const entry = owner === 0 ? undefined : registry.get(owner);
  const attachment = entry?.attachment;
  const current = () => !holder.closed && (owner === 0 || (entry && isCurrentSegment(entry, holder, owner, instance, attachment)));
  if (!current() || !items.length || typeof instance?.createSelectorQuery !== 'function') {
    done?.();
    return;
  }
  const selectorIds = [...new Set(items.flatMap((item) => [
    item.id,
    ...(item.parent != null && item.parentOwner === owner ? [item.parent] : []),
  ]))];
  const query = instance.createSelectorQuery();
  for (const id of selectorIds) query.select(`.rn-l${id}`).boundingClientRect();
  query.exec((results = []) => {
    const rects = new Map(selectorIds.map((id, index) => [id, results[index]]));
    for (const item of items) {
      if (!current()) break;
      const rect = rects.get(item.id);
      const parentRect = item.parent != null && item.parentOwner === owner ? rects.get(item.parent) : undefined;
      holder.layout.report(item.id, rect, parentRect);
    }
    done?.();
  });
}

export function measureLayouts(holder, owner, instance) {
  if (holder?.closed || !holder?.layout || typeof instance?.createSelectorQuery !== 'function') return;
  if (owner !== 0) {
    const entry = registry.get(owner);
    if (!entry || entry.mount !== holder || entry.instance !== instance) return;
  }
  let state = measureStates.get(instance);
  if (!state) {
    state = new Map();
    measureStates.set(instance, state);
  }
  const attachment = owner === 0 ? holder : registry.get(owner)?.attachment;
  let current = state.get(owner);
  if (!current || current.attachment !== attachment) {
    current = { active: false, again: false, attachment };
    state.set(owner, current);
  }
  if (current.active) {
    current.again = true;
    return;
  }
  const items = holder.layout.pending(owner);
  if (!items.length) return;
  current.active = true;
  current.again = false;
  measureItems(holder, owner, instance, items, () => {
    current.active = false;
    if (current.again) measureLayouts(holder, owner, instance);
  });
}

function isCurrentSegment(entry, holder, id, instance, attachment) {
  return !holder.closed && registry.get(id) === entry && entry.mount === holder &&
    entry.instance === instance && entry.attachment === attachment && instance.properties.segment === id;
}

function measureSegmentAndPage(entry, holder, id, instance, attachment) {
  if (!isCurrentSegment(entry, holder, id, instance, attachment)) return;
  measureLayouts(holder, id, instance);
  if (isCurrentSegment(entry, holder, id, instance, attachment)) measureLayouts(holder, 0, holder.page);
}

export function measureAllLayouts(holder, page) {
  if (holder?.closed || !holder?.layout) return;
  const groups = new Map();
  for (const item of holder.layout.all()) {
    if (!groups.has(item.owner)) groups.set(item.owner, []);
    groups.get(item.owner).push(item);
  }
  for (const [owner, items] of groups) {
    const instance = owner === 0 ? page : registry.get(owner)?.instance;
    measureItems(holder, owner, instance, items);
  }
}

export function publish(holder, segments, owned) {
  if (holder.closed) return () => {};
  for (const id of [...owned]) {
    if (!segments.has(id)) {
      registry.delete(id);
      owned.delete(id);
    }
  }
  const pending = [];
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
      if (!instance || !isCurrentSegment(entry, holder, id, instance, attachment) || entry.shown === entry.latest) continue;
      const shown = entry.shown;
      const latest = entry.latest;
      const observer = metricObserver();
      const started = observer ? metricTime() : 0;
      const patch = diffTree(shown, latest, 'tree');
      if (observer) emitMetric(observer, { kind: 'diff', scope: 'segment', durationMs: metricTime() - started });
      const paths = Object.keys(patch).length;
      if (paths) {
        if (observer) emitMetric(observer, { kind: 'setData', scope: 'segment', paths, bytes: metricBytes(patch) });
        instance.setData(patch, () => measureSegmentAndPage(entry, holder, id, instance, attachment));
      }
      if (entry.shown === shown && isCurrentSegment(entry, holder, id, instance, attachment)) entry.shown = latest;
    }
  };
}

export function createSegmentComponent() {
  return {
    options: { virtualHost: true, styleIsolation: 'apply-shared' },
    properties: { segment: { type: Number } },
    data: { tree: [] },
    lifetimes: {
      attached() {
        const id = this.properties.segment;
        const entry = registry.get(id);
        if (!entry || entry.mount.closed) return;
        const holder = entry.mount;
        const attachment = {};
        entry.instance = this;
        entry.attachment = attachment;
        entry.shown = entry.latest;
        holder.layout?.invalidate?.(id);
        const patch = { tree: entry.latest };
        const observer = metricObserver();
        if (observer) emitMetric(observer, { kind: 'setData', scope: 'segment', paths: 1, bytes: metricBytes(patch) });
        this.setData(patch, () => measureSegmentAndPage(entry, holder, id, this, attachment));
      },
      detached() {
        const entry = registry.get(this.properties.segment);
        if (entry?.instance === this) {
          entry.instance = null;
          entry.attachment = undefined;
          entry.shown = undefined;
        }
      },
    },
    methods: {
      onWeappEvent(event) {
        const entry = registry.get(this.properties.segment);
        return entry?.mount?.dispatch(event.currentTarget.dataset.nodeId, event);
      },
    },
  };
}
