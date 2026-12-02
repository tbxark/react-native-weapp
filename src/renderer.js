import Reconciler from 'react-reconciler';
import { ConcurrentRoot, DefaultEventPriority, DiscreteEventPriority, NoEventPriority } from 'react-reconciler/constants.js';
import { hosts, templateDepth } from './host.js';
import { hostStaticIsland } from './static-islands.js';
import { emitMetric, metricObserver, metricTime } from './metrics.js';

const noop = () => {};
const hostContext = {};
let priority = NoEventPriority;
let nextId = 1;

function createNode(container, type, props, text = '') {
  return { id: nextId++, type, props, text, hidden: false, children: [], parent: null, root: container, dirty: true, cache: null, cacheDepth: -1, segmentChildren: undefined };
}

function markDirty(node) {
  for (let current = node; current && !current.isContainer; current = current.parent) current.dirty = true;
}

function updateEvent(node, events) {
  if (node.props.events && !node.hidden) events.set(node.id, node);
  else events.delete(node.id);
}

function updateSegment(node, segments) {
  if (node.segmentChildren) segments.set(node.id, node.segmentChildren);
  else segments.delete(node.id);
}

function updateLayout(node, layouts) {
  if (node.props.onLayout && !node.hidden) layouts.set(node.id, node);
  else layouts.delete(node.id);
}

function layoutEvent(node, layout) {
  let propagationStopped = false;
  let defaultPrevented = false;
  const target = String(node.id);
  return {
    type: 'layout', timeStamp: Date.now(), nativeEvent: { layout }, target, currentTarget: target,
    bubbles: false, cancelable: true,
    persist() {},
    isPropagationStopped: () => propagationStopped,
    isDefaultPrevented: () => defaultPrevented,
    stopPropagation() { propagationStopped = true; },
    preventDefault() { defaultPrevented = true; },
  };
}

function joinedText(node) {
  if (node.type === '#text') return node.text;
  return node.children.map((child) => joinedText(child)).join('');
}

function pointerClass(pointerEvents) {
  if (pointerEvents === 'none') return 'rnw-pe-none';
  if (pointerEvents === 'box-none') return 'rnw-box-none';
  if (pointerEvents === 'box-only') return 'rnw-box-only';
  return '';
}

function islandSlots(node, shape, depth, insideText, diagnostic) {
  const reject = (reason) => { if (diagnostic) diagnostic.reason = reason; return false; };
  if (insideText) return reject('text-ancestor');
  if (shape?.version !== 1 || !Array.isArray(shape.nodes) || typeof shape.id !== 'string') return reject('invalid-shape');
  const slots = [];
  let index = 0;
  function visit(current, path) {
    const expected = shape.nodes[index];
    if (!expected || expected.slot !== index || expected.type !== current.type ||
        expected.path.length !== path.length || expected.path.some((part, i) => part !== path[i])) return reject('structure');
    if (depth + path.length >= templateDepth) return reject('depth-boundary');
    if (current.hidden) return reject('hidden');
    if (current.segmentChildren) return reject('segment-boundary');
    index++;
    if (current.type === '#text') {
      slots.push({ id: current.id, text: current.text });
    } else {
      if (!['view', 'text'].includes(current.type) || current.props.events || current.props.onLayout ||
          current.props.pointerEvents != null || current.props.testID != null ||
          (current.props.attributes && Object.keys(current.props.attributes).length)) return reject('unsupported-props');
      if (current.type === 'text') {
        const value = current.props.children;
        if (!((typeof value === 'string' && value.length) || typeof value === 'number')) return reject('non-scalar-text');
      }
      const cache = current.cache.shape ? current.cache.slots[0] : current.cache;
      slots.push({ id: current.id, testID: cache.testID, style: cache.style, cls: cache.cls });
    }
    return current.children.every((child, childIndex) => visit(child, [...path, childIndex]));
  }
  if (visit(node, []) && index === shape.nodes.length) return slots;
  if (diagnostic && !diagnostic.reason) diagnostic.reason = 'structure';
}

function serialize(node, events, depth, segments, owner = 0, insideText = false) {
  updateEvent(node, events);
  updateLayout(node, node.root.layouts);
  node.root.owners.set(node.id, owner);
  if (!node.dirty && node.cacheDepth === depth && node.cacheOwner === owner && node.cacheInsideText === insideText) {
    updateSegment(node, segments);
    return node.cache;
  }
  let children = [];
  let segment = false;
  node.segmentChildren = undefined;
  if (depth % templateDepth === templateDepth - 1 && node.children.length) {
    if (node.type === 'text') {
      children = [{ id: -node.id, type: '#text', testID: '', text: joinedText(node), style: '', hidden: false, children: [] }];
    } else {
      segment = true;
      node.segmentChildren = node.children.map((child) => serialize(child, events, 0, segments, node.id, insideText));
    }
  } else {
    children = node.children.map((child) => serialize(child, events, depth + 1, segments, owner, insideText || node.type === 'text'));
  }
  const cache = {
    id: node.id,
    type: node.type,
    testID: node.props.testID ?? '',
    text: node.text,
    style: node.props.style ?? '',
    hidden: node.hidden,
    cls: [
      node.props.onLayout || node.children.some((child) => child.props.onLayout) ? `rn-l${node.id}` : '',
      pointerClass(node.props.pointerEvents),
    ].filter(Boolean).join(' '),
    ...(node.props.attributes && { attributes: node.props.attributes }),
    ...(segment && { segment: true }),
    children,
  };
  node.cache = cache;
  const shape = hostStaticIsland(node.props);
  const metrics = node.root.islandMetrics;
  const diagnostic = shape && metrics ? {} : undefined;
  const started = diagnostic ? metricTime() : 0;
  const slots = shape && islandSlots(node, shape, depth, insideText, diagnostic);
  if (diagnostic) {
    metrics.checks++;
    metrics.verificationMs += metricTime() - started;
    if (!slots) metrics.fallbacks[diagnostic.reason] = (metrics.fallbacks[diagnostic.reason] ?? 0) + 1;
  }
  if (slots) node.cache = { id: node.id, type: node.type, hidden: false, shape: shape.id, slots };
  node.cacheDepth = depth;
  node.cacheOwner = owner;
  node.cacheInsideText = insideText;
  node.dirty = false;
  if (node.props.onLayout && !node.hidden) node.root.layoutPending.add(node.id);
  updateSegment(node, segments);
  return node.cache;
}

function walk(node, visit) {
  visit(node);
  for (const child of node.children) walk(child, visit);
}

function remove(parent, child) {
  const index = parent.children.indexOf(child);
  if (index === -1) return;
  const { events } = child.root;
  parent.children.splice(index, 1);
  child.parent = null;
  walk(child, (node) => {
    events.delete(node.id);
    child.root.segments.delete(node.id);
    child.root.layouts.delete(node.id);
    child.root.owners.delete(node.id);
    child.root.layoutPending.delete(node.id);
  });
  markDirty(parent);
}

function attach(parent, child, index) {
  if (child.parent) remove(child.parent, child);
  child.parent = parent;
  parent.children.splice(index, 0, child);
  const { events } = child.root;
  walk(child, (node) => {
    updateEvent(node, events);
    updateSegment(node, child.root.segments);
    updateLayout(node, child.root.layouts);
    if (node.cacheOwner !== undefined) child.root.owners.set(node.id, node.cacheOwner);
    if (child.root.layouts.has(node.id)) child.root.layoutPending.add(node.id);
  });
  markDirty(parent);
}

function append(parent, child) {
  attach(parent, child, parent.children.length);
}

function insert(parent, child, sibling) {
  if (child === sibling) return;
  if (child.parent) remove(child.parent, child);
  const index = parent.children.indexOf(sibling);
  attach(parent, child, index === -1 ? parent.children.length : index);
}

function setHidden(node, hidden) {
  node.hidden = hidden;
  markDirty(node);
}

const renderer = Reconciler({
  rendererPackageName: 'react-native-weapp',
  supportsMutation: true,
  isPrimaryRenderer: true,
  getPublicInstance: (instance) => instance,
  getRootHostContext: () => hostContext,
  getChildHostContext: () => hostContext,
  prepareForCommit: () => null,
  resetAfterCommit(container) {
    if (container.closed) return;
    const observer = metricObserver();
    const started = observer ? metricTime() : 0;
    const islandMetrics = observer ? { checks: 0, verificationMs: 0, fallbacks: {} } : undefined;
    container.islandMetrics = islandMetrics;
    let tree;
    try {
      tree = container.children.map((node) => serialize(node, container.events, 0, container.segments));
    } finally {
      container.islandMetrics = undefined;
    }
    if (observer) {
      const durationMs = metricTime() - started;
      let nodes = 0;
      let candidates = 0;
      for (const root of container.children) walk(root, (node) => { nodes++; if (hostStaticIsland(node.props)) candidates++; });
      let islands = 0;
      const countIslands = (items) => {
        for (const item of items) {
          if (item.shape) islands++;
          else countIslands(item.children ?? []);
        }
      };
      countIslands(tree);
      for (const children of container.segments.values()) countIslands(children);
      emitMetric(observer, { kind: 'commit', durationMs, nodes, candidates, islands, islandChecks: islandMetrics.checks, islandVerificationMs: islandMetrics.verificationMs, fallbacks: islandMetrics.fallbacks });
    }
    container.write(tree, container.segments);
  },
  preparePortalMount: noop,
  createInstance(type, props, container) {
    if (!Object.prototype.hasOwnProperty.call(hosts, type)) {
      throw new Error(`Unsupported react-native-weapp host element: ${type}`);
    }
    return createNode(container, type, props);
  },
  createTextInstance: (text, container) => createNode(container, '#text', {}, text),
  appendInitialChild: append,
  appendChild: append,
  appendChildToContainer: append,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: remove,
  removeChildFromContainer: remove,
  clearContainer(container) {
    for (const child of container.children) {
      child.parent = null;
      walk(child, (node) => {
        container.events.delete(node.id);
        container.segments.delete(node.id);
        container.layouts.delete(node.id);
        container.owners.delete(node.id);
        container.layoutPending.delete(node.id);
      });
    }
    container.children.length = 0;
  },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  commitUpdate(instance, _type, _old, props) { instance.props = props; markDirty(instance); },
  commitTextUpdate(instance, _old, text) { instance.text = text; markDirty(instance); },
  hideInstance: (node) => setHidden(node, true),
  hideTextInstance: (node) => setHidden(node, true),
  unhideInstance: (node) => setHidden(node, false),
  unhideTextInstance: (node) => setHidden(node, false),
  detachDeletedInstance: noop,
  scheduleTimeout: (callback, delay) => setTimeout(callback, delay),
  cancelTimeout: (id) => clearTimeout(id),
  noTimeout: -1,
  supportsMicrotasks: true,
  scheduleMicrotask: (callback) => { void Promise.resolve().then(callback); },
  setCurrentUpdatePriority: (next) => { priority = next; },
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  trackSchedulerEvent: noop,
  resolveEventType: () => priority === DiscreteEventPriority ? 'tap' : null,
  resolveEventTimeStamp: () => -1.1,
  shouldAttemptEagerTransition: () => false,
  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  getSuspendedCommitReason: () => null,
});

export function mount(element, write) {
  const container = { children: [], closed: false, events: new Map(), segments: new Map(), layouts: new Map(), owners: new Map(), layoutPending: new Set(), write, isContainer: true };
  const report = (error) => { throw error; };
  const root = renderer.createContainer(container, ConcurrentRoot, null, false, null, '', report, report, report, null);
  renderer.updateContainerSync(element, root, null, null);
  renderer.flushSyncWork();
  const lastHandled = { key: '', node: null };

  const LONG_PRESS_DELAY = 500;
  // nodeId -> { timer, fired, consumed }
  const pressStates = new Map();

  function fireLongPress(node, sourceEvent) {
    const handler = node.props.events?.longpress;
    if (!handler) return;
    const synthetic = { ...sourceEvent, type: 'longpress', currentTarget: sourceEvent.currentTarget };
    const previous = priority;
    priority = DiscreteEventPriority;
    try {
      handler(synthetic);
      renderer.flushSyncWork();
      lastHandled.key = `longpress:${sourceEvent.timeStamp}`;
      lastHandled.node = node;
    } finally {
      priority = previous;
    }
  }

  function trackPress(container, node, event) {
    const id = node.id;
    if (event.type === 'touchstart') {
      if (!node.props.events?.longpress) return;
      const state = { timer: null, fired: false, consumed: false };
      state.timer = setTimeout(() => {
        state.fired = true;
        fireLongPress(node, event);
      }, LONG_PRESS_DELAY);
      pressStates.set(id, state);
      return;
    }
    const state = pressStates.get(id);
    if (!state) return;
    if (event.type === 'touchend' || event.type === 'touchcancel') {
      if (state.timer) clearTimeout(state.timer);
      state.timer = null;
      state.consumed = state.fired;
      if (!state.fired) pressStates.delete(id);
      return;
    }
    if (event.type === 'tap') {
      pressStates.delete(id);
      if (state.consumed) return 'suppress';
    }
  }

  return {
    dispatch(id, event) {
      const node = container.events.get(Number(id));
      // Long presses are implemented in JS rather than with bindlongpress: the mere
      // presence of a longpress binding makes WeChat suppress tap for any press held
      // longer than ~350ms, which killed tap handlers on nodes without onLongPress
      // (verified in DevTools). touchstart arms a timer; a tap is suppressed only when
      // a long press actually fired for the same node during the same press.
      if (node && (event.type === 'touchstart' || event.type === 'touchend' || event.type === 'touchcancel' || event.type === 'tap')) {
        const result = trackPress(container, node, event);
        if (result === 'suppress') return;
      }
      const handler = node?.props.events[event.type];
      if (!handler) return;
      const key = `${event.type}:${event.timeStamp}`;
      if (lastHandled.key === key) {
        for (let current = lastHandled.node?.parent; current; current = current.parent) {
          if (current === node) return;
        }
      }
      const previous = priority;
      priority = DiscreteEventPriority;
      try {
        handler(event);
        renderer.flushSyncWork();
        lastHandled.key = key;
        lastHandled.node = node;
        // A native input event can return the controlled value to WeChat.
        if (event.type === 'input' && node.props.controlled) return node.props.attributes.value;
      } finally {
        priority = previous;
      }
    },
    layout: {
      invalidate(owner) {
        for (const id of container.layouts.keys()) {
          if (owner === undefined || (container.owners.get(id) ?? 0) === owner) container.layoutPending.add(id);
        }
      },
      pending(owner) {
        const items = [];
        for (const id of [...container.layoutPending]) {
          const node = container.layouts.get(id);
          if (!node) {
            container.layoutPending.delete(id);
            continue;
          }
          const nodeOwner = container.owners.get(id) ?? 0;
          if (owner !== undefined && nodeOwner !== owner) continue;
          container.layoutPending.delete(id);
          const parent = node.parent?.isContainer ? null : node.parent;
          items.push({ id, owner: nodeOwner, parent: parent?.id ?? null, parentOwner: parent ? container.owners.get(parent.id) ?? 0 : 0 });
        }
        return items;
      },
      all(owner) {
        return [...container.layouts.keys()].flatMap((id) => {
          const nodeOwner = container.owners.get(id) ?? 0;
          if (owner !== undefined && nodeOwner !== owner) return [];
          const node = container.layouts.get(id);
          const parent = node.parent?.isContainer ? null : node.parent;
          return [{ id, owner: nodeOwner, parent: parent?.id ?? null, parentOwner: parent ? container.owners.get(parent.id) ?? 0 : 0 }];
        });
      },
      report(id, rect, parentRect) {
        const node = container.layouts.get(Number(id));
        if (!node || !rect) return;
        const round = (value) => Math.round(value * 100) / 100;
        const layout = {
          x: round((rect.left ?? 0) - (parentRect?.left ?? 0)),
          y: round((rect.top ?? 0) - (parentRect?.top ?? 0)),
          width: round(rect.width ?? 0),
          height: round(rect.height ?? 0),
        };
        const previous = node.lastLayout;
        if (previous && previous.x === layout.x && previous.y === layout.y && previous.width === layout.width && previous.height === layout.height) return;
        node.lastLayout = layout;
        node.props.onLayout(layoutEvent(node, layout));
        renderer.flushSyncWork();
      },
    },
    unmount() {
      container.closed = true;
      container.events.clear();
      container.segments.clear();
      container.layouts.clear();
      container.owners.clear();
      container.layoutPending.clear();
      renderer.updateContainerSync(null, root, null, null);
      renderer.flushSyncWork();
    },
  };
}

export function runDiscreteWork(callback) {
  const previous = priority;
  priority = DiscreteEventPriority;
  try {
    callback();
    renderer.flushSyncWork();
  } finally {
    priority = previous;
  }
}
