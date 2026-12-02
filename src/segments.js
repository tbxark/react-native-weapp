import { diffTree } from './diff.js';

export const registry = new Map();
const measureStates = new WeakMap();

function measureItems(holder, owner, instance, items, done) {
  if (!items.length || typeof instance?.createSelectorQuery !== 'function') {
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
      const rect = rects.get(item.id);
      const parentRect = item.parent != null && item.parentOwner === owner ? rects.get(item.parent) : undefined;
      holder.layout.report(item.id, rect, parentRect);
    }
    done?.();
  });
}

export function measureLayouts(holder, owner, instance) {
  if (!holder?.layout || typeof instance?.createSelectorQuery !== 'function') return;
  let state = measureStates.get(instance);
  if (!state) {
    state = new Map();
    measureStates.set(instance, state);
  }
  const current = state.get(owner) ?? { active: false, again: false };
  state.set(owner, current);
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

function measureSegmentAndPage(entry, instance) {
  measureLayouts(entry.mount, instance.properties.segment, instance);
  measureLayouts(entry.mount, 0, entry.mount.page);
}

export function measureAllLayouts(holder, page) {
  if (!holder?.layout) return;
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
    if (entry.instance && entry.shown !== children) pending.push(entry);
  }
  return () => {
    for (const entry of pending) {
      if (!entry.instance || entry.shown === entry.latest) continue;
      const patch = diffTree(entry.shown, entry.latest, 'tree');
      if (Object.keys(patch).length) {
        entry.instance.setData(patch, () => measureSegmentAndPage(entry, entry.instance));
      }
      entry.shown = entry.latest;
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
        const entry = registry.get(this.properties.segment);
        if (!entry) return;
        entry.instance = this;
        entry.shown = entry.latest;
        this.setData({ tree: entry.latest }, () => measureSegmentAndPage(entry, this));
      },
      detached() {
        const entry = registry.get(this.properties.segment);
        if (entry?.instance === this) {
          entry.instance = null;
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
