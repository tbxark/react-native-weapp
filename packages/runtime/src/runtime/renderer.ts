import Reconciler from 'react-reconciler';
import {
  ConcurrentRoot,
  DefaultEventPriority,
  DiscreteEventPriority,
  NoEventPriority,
} from 'react-reconciler/constants.js';
import { hosts, templateDepth } from '@react-native-weapp/host-spec';
import { hostStaticIsland } from './static-islands.js';
import { emitMetric, metricObserver, metricTime } from './metrics.js';
import { encodeKeyedChildren } from './keyed-children.js';

const noop = () => {};
const hostContext: Record<string, any> = {};
const customHosts: Record<string, any> =
  typeof __RN_WEAPP_CUSTOM_HOSTS__ !== 'undefined' && __RN_WEAPP_CUSTOM_HOSTS__ ? __RN_WEAPP_CUSTOM_HOSTS__ : {};
const keyedChildrenEnabled = typeof __RN_WEAPP_KEYED_CHILDREN__ !== 'undefined' && __RN_WEAPP_KEYED_CHILDREN__;
const keyedChildrenThreshold = 64;
let priority = NoEventPriority;
let nextId = 1;

function createNode(container: any, type: any, props: any, text: any = '') {
  return {
    id: nextId++,
    type,
    props,
    text,
    hidden: false,
    children: [],
    layoutChildren: 0,
    cls: '',
    classDirty: true,
    parent: null,
    root: container,
    dirty: true,
    cache: null,
    cacheDepth: -1,
    segmentChildren: undefined,
  };
}

function markDirty(node: any) {
  for (let current = node; current && !current.isContainer; current = current.parent) current.dirty = true;
}

function updateEvent(node: any, events: any) {
  if (node.props.events && !node.hidden) events.set(node.id, node);
  else events.delete(node.id);
}

function updateSegment(node: any, segments: any) {
  if (node.segmentChildren) segments.set(node.id, node.segmentChildren);
  else segments.delete(node.id);
}

function updateLayout(node: any, layouts: any) {
  if (node.props.onLayout && !node.hidden) layouts.set(node.id, node);
  else layouts.delete(node.id);
}

function updateAnim(node: any, animNodes: any) {
  if (node.props.onAnimEnd && !node.hidden) animNodes.set(node.id, node);
  else animNodes.delete(node.id);
}

function layoutEvent(node: any, layout: any) {
  let propagationStopped = false;
  let defaultPrevented = false;
  const target = String(node.id);
  return {
    type: 'layout',
    timeStamp: Date.now(),
    nativeEvent: { layout },
    target,
    currentTarget: target,
    bubbles: false,
    cancelable: true,
    persist() {},
    isPropagationStopped: () => propagationStopped,
    isDefaultPrevented: () => defaultPrevented,
    stopPropagation() {
      propagationStopped = true;
    },
    preventDefault() {
      defaultPrevented = true;
    },
  };
}

function joinedText(node: any) {
  if (node.hidden) return '';
  if (node.type === '#text') return node.text;
  return node.children.map((child: any) => joinedText(child)).join('');
}

function pointerClass(pointerEvents: any) {
  if (pointerEvents === 'none') return 'rnw-pe-none';
  if (pointerEvents === 'box-none') return 'rnw-box-none';
  if (pointerEvents === 'box-only') return 'rnw-box-only';
  return '';
}

function islandSlots(node: any, shape: any, depth: any, insideText: any, diagnostic: any) {
  const reject = (reason: any) => {
    if (diagnostic) diagnostic.reason = reason;
    return false;
  };
  if (insideText) return reject('text-ancestor');
  if (shape?.version !== 1 || !Array.isArray(shape.nodes) || typeof shape.id !== 'string')
    return reject('invalid-shape');
  const slots: any[] = [];
  let index = 0;
  function visit(current: any, path: any) {
    const expected = shape.nodes[index];
    if (
      !expected ||
      expected.slot !== index ||
      expected.type !== current.type ||
      expected.path.length !== path.length ||
      expected.path.some((part: any, i: any) => part !== path[i])
    )
      return reject('structure');
    if (depth + path.length >= templateDepth) return reject('depth-boundary');
    if (current.hidden) return reject('hidden');
    if (current.segmentChildren) return reject('segment-boundary');
    index++;
    if (current.type === '#text') {
      slots.push({ id: current.id, text: current.text });
    } else {
      if (
        !['view', 'text'].includes(current.type) ||
        current.props.events ||
        current.props.onLayout ||
        current.props.pointerEvents != null ||
        current.props.testID != null ||
        (current.props.attributes && Object.keys(current.props.attributes).length)
      )
        return reject('unsupported-props');
      if (current.type === 'text') {
        const value = current.props.children;
        if (!((typeof value === 'string' && value.length) || typeof value === 'number'))
          return reject('non-scalar-text');
      }
      const cache = current.cache.shape ? current.cache.slots[0] : current.cache;
      slots.push({ id: current.id, testID: cache.testID, style: cache.style, cls: cache.cls });
    }
    return current.children.every((child: any, childIndex: any) => visit(child, [...path, childIndex]));
  }
  if (visit(node, []) && index === shape.nodes.length) return slots;
  if (diagnostic && !diagnostic.reason) diagnostic.reason = 'structure';
}

function samePlainSnapshot(previous: any, next: any) {
  return (
    previous &&
    !previous.shape &&
    !previous.childRows &&
    !next.childRows &&
    (previous.testID ?? '') === (next.testID ?? '') &&
    (previous.text ?? '') === (next.text ?? '') &&
    (previous.style ?? '') === (next.style ?? '') &&
    Boolean(previous.hidden) === Boolean(next.hidden) &&
    (previous.cls ?? '') === (next.cls ?? '') &&
    Boolean(previous.watchMove) === Boolean(next.watchMove) &&
    previous.anim === next.anim &&
    Boolean(previous.segment) === Boolean(next.segment) &&
    previous.attributes === next.attributes &&
    (previous.children?.length ?? 0) === (next.children?.length ?? 0) &&
    (!next.children || next.children.every((child: any, index: number) => child === previous.children[index]))
  );
}

function serialize(
  node: any,
  events: any,
  depth: number,
  segments: any,
  owner = 0,
  insideText = false,
  reuseListSnapshots = false,
) {
  updateEvent(node, events);
  updateLayout(node, node.root.layouts);
  updateAnim(node, node.root.animNodes);
  node.root.owners.set(node.id, owner);
  if (!node.dirty && node.cacheDepth === depth && node.cacheOwner === owner && node.cacheInsideText === insideText) {
    updateSegment(node, segments);
    return node.cache;
  }
  let children: any[] = [];
  let segment = false;
  const atBoundary = depth % templateDepth === templateDepth - 1;
  const isolateSegment = node.props.isolate === true && !insideText && node.type !== 'text';
  const useKeyedChildren =
    keyedChildrenEnabled &&
    node.props.keyedChildren === true &&
    !insideText &&
    !atBoundary &&
    !isolateSegment &&
    (node.type === 'view' || node.type === 'scroll-view') &&
    (node.children.length >= keyedChildrenThreshold || (node.children.length > 0 && Boolean(node.cache?.childRows)));
  const reuseSnapshots = reuseListSnapshots || useKeyedChildren || isolateSegment;
  node.segmentChildren = undefined;
  if ((atBoundary || isolateSegment) && node.children.length) {
    if (node.type === 'text') {
      const text = joinedText(node);
      children = [{ id: -node.id, type: '#text', ...(text ? { text } : {}) }];
    } else {
      segment = true;
      node.segmentChildren = node.children.map((child: any) =>
        serialize(child, events, 0, segments, node.id, insideText, reuseSnapshots),
      );
    }
  } else {
    children = node.children.map((child: any) =>
      serialize(child, events, depth + 1, segments, owner, insideText || node.type === 'text', reuseSnapshots),
    );
  }
  if (node.classDirty) {
    const base = node.props.baseClass ?? '';
    const layout = node.props.onLayout || node.layoutChildren ? `rn-l${node.id}` : '';
    const pointer = pointerClass(node.props.pointerEvents);
    node.cls = [base, layout, pointer].filter(Boolean).join(' ');
    node.classDirty = false;
  }
  const watchMove = Boolean(node.props.events?.longpress || node.props.events?.touchmove);
  const anim = node.props.anim ? { ...node.props.anim, nodeId: node.id } : node.props.anim;
  const cache: Record<string, any> = {
    id: node.id,
    type: node.type,
    ...(node.props.testID ? { testID: node.props.testID } : {}),
    ...(node.text ? { text: node.text } : {}),
    ...(node.props.style ? { style: node.props.style } : {}),
    ...(node.hidden ? { hidden: true } : {}),
    ...(node.cls ? { cls: node.cls } : {}),
    ...(watchMove && { watchMove: true }),
    ...(anim !== undefined && { anim }),
    ...(node.props.attributes && { attributes: node.props.attributes }),
    ...(segment && { segment: true }),
    ...(useKeyedChildren ? encodeKeyedChildren(children) : children.length ? { children } : {}),
  };
  // Reuse unchanged serialized rows even when React has recomputed their props.
  node.cache = reuseSnapshots && samePlainSnapshot(node.cache, cache) ? node.cache : cache;
  const shape = hostStaticIsland(node.props);
  const metrics = node.root.islandMetrics;
  const diagnostic: any = shape && metrics ? {} : undefined;
  const started = diagnostic ? metricTime() : 0;
  const slots = shape && islandSlots(node, shape, depth, insideText, diagnostic);
  if (diagnostic) {
    metrics.checks++;
    metrics.verificationMs += metricTime() - started;
    if (!slots) metrics.fallbacks[diagnostic.reason] = (metrics.fallbacks[diagnostic.reason] ?? 0) + 1;
  }
  if (slots) node.cache = { id: node.id, type: node.type, shape: shape.id, slots };
  node.cacheDepth = depth;
  node.cacheOwner = owner;
  node.cacheInsideText = insideText;
  node.dirty = false;
  if (node.props.onLayout && !node.hidden) node.root.layoutPending.add(node.id);
  updateSegment(node, segments);
  return node.cache;
}

function walk(node: any, visit: any) {
  visit(node);
  for (const child of node.children) walk(child, visit);
}

function remove(parent: any, child: any) {
  const index = parent.children.indexOf(child);
  if (index === -1) return;
  const { events } = child.root;
  parent.children.splice(index, 1);
  if (!parent.isContainer && child.props.onLayout) {
    parent.layoutChildren--;
    parent.classDirty = true;
  }
  child.parent = null;
  walk(child, (node: any) => {
    events.delete(node.id);
    child.root.segments.delete(node.id);
    child.root.layouts.delete(node.id);
    child.root.animNodes.delete(node.id);
    child.root.owners.delete(node.id);
    child.root.layoutPending.delete(node.id);
  });
  child.root.layoutDirty = true;
  markDirty(parent);
}

function attach(parent: any, child: any, index: any) {
  if (child.parent) remove(child.parent, child);
  child.parent = parent;
  parent.children.splice(index, 0, child);
  if (!parent.isContainer && child.props.onLayout) {
    parent.layoutChildren++;
    parent.classDirty = true;
  }
  const { events } = child.root;
  walk(child, (node: any) => {
    updateEvent(node, events);
    updateSegment(node, child.root.segments);
    updateLayout(node, child.root.layouts);
    updateAnim(node, child.root.animNodes);
    if (node.cacheOwner !== undefined) child.root.owners.set(node.id, node.cacheOwner);
    if (child.root.layouts.has(node.id)) child.root.layoutPending.add(node.id);
  });
  child.root.layoutDirty = true;
  markDirty(parent);
}

function append(parent: any, child: any) {
  attach(parent, child, parent.children.length);
}

function insert(parent: any, child: any, sibling: any) {
  if (child === sibling) return;
  if (child.parent) remove(child.parent, child);
  const index = parent.children.indexOf(sibling);
  attach(parent, child, index === -1 ? parent.children.length : index);
}

function setHidden(node: any, hidden: any) {
  node.hidden = hidden;
  node.root.layoutDirty = true;
  markDirty(node);
  // Descendants can stay cached while an ancestor is hidden. Remeasure them
  // when it returns, even if a previous pending query was already consumed.
  if (!hidden)
    walk(node, (child: any) => {
      if (child.props.onLayout) child.root.layoutPending.add(child.id);
    });
}

const renderer = Reconciler({
  rendererPackageName: 'react-native-weapp',
  supportsMutation: true,
  isPrimaryRenderer: true,
  getPublicInstance: (instance: any) => instance,
  getRootHostContext: () => hostContext,
  getChildHostContext: () => hostContext,
  prepareForCommit: () => null,
  resetAfterCommit(container: any) {
    container.cleanupPresses?.();
    if (container.closed) return;
    const observer = metricObserver();
    const started = observer ? metricTime() : 0;
    const islandMetrics: any = observer ? { checks: 0, verificationMs: 0, fallbacks: {} } : undefined;
    container.islandMetrics = islandMetrics;
    let tree: any;
    try {
      tree = container.children.map((node: any) => serialize(node, container.events, 0, container.segments));
    } finally {
      container.islandMetrics = undefined;
    }
    if (observer) {
      const durationMs = metricTime() - started;
      let nodes = 0;
      let candidates = 0;
      for (const root of container.children)
        walk(root, (node: any) => {
          nodes++;
          if (hostStaticIsland(node.props)) candidates++;
        });
      let islands = 0;
      const countIslands = (items: any) => {
        for (const item of items) {
          if (item.shape) islands++;
          else if (item.childRows) {
            for (const bucket of item.childRows) if (bucket) countIslands(Object.values(bucket));
          } else countIslands(item.children ?? []);
        }
      };
      countIslands(tree);
      for (const children of container.segments.values()) countIslands(children);
      emitMetric(observer, {
        kind: 'commit',
        durationMs,
        nodes,
        candidates,
        islands,
        islandChecks: islandMetrics.checks,
        islandVerificationMs: islandMetrics.verificationMs,
        fallbacks: islandMetrics.fallbacks,
      });
    }
    const layoutDirty = container.layoutDirty;
    container.layoutDirty = false;
    container.write(tree, container.segments, layoutDirty);
  },
  preparePortalMount: noop,
  createInstance(type: any, props: any, container: any) {
    if (
      !Object.prototype.hasOwnProperty.call(hosts, type) &&
      !Object.prototype.hasOwnProperty.call(customHosts, type)
    ) {
      throw new Error(`Unsupported react-native-weapp host element: ${type}`);
    }
    return createNode(container, type, props);
  },
  createTextInstance: (text: any, container: any) => createNode(container, '#text', {}, text),
  appendInitialChild: append,
  appendChild: append,
  appendChildToContainer: append,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: remove,
  removeChildFromContainer: remove,
  clearContainer(container: any) {
    for (const child of container.children) {
      child.parent = null;
      walk(child, (node: any) => {
        container.events.delete(node.id);
        container.segments.delete(node.id);
        container.layouts.delete(node.id);
        container.animNodes.delete(node.id);
        container.owners.delete(node.id);
        container.layoutPending.delete(node.id);
      });
    }
    container.children.length = 0;
  },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  commitUpdate(instance: any, _type: any, _old: any, props: any) {
    const layoutChanged = Boolean(instance.props.onLayout) !== Boolean(props.onLayout);
    if (
      layoutChanged ||
      instance.props.pointerEvents !== props.pointerEvents ||
      instance.props.baseClass !== props.baseClass
    )
      instance.classDirty = true;
    if (layoutChanged && instance.parent && !instance.parent.isContainer) {
      instance.parent.layoutChildren += props.onLayout ? 1 : -1;
      instance.parent.classDirty = true;
    }
    if (
      instance.props.style !== props.style ||
      instance.props.attributes !== props.attributes ||
      instance.props.baseClass !== props.baseClass ||
      Boolean(instance.props.onLayout) !== Boolean(props.onLayout) ||
      instance.props.children !== props.children
    ) {
      instance.root.layoutDirty = true;
    }
    instance.props = props;
    markDirty(instance);
  },
  commitTextUpdate(instance: any, _old: any, text: any) {
    instance.text = text;
    instance.root.layoutDirty = true;
    markDirty(instance);
  },
  hideInstance: (node: any) => setHidden(node, true),
  hideTextInstance: (node: any) => setHidden(node, true),
  unhideInstance: (node: any) => setHidden(node, false),
  unhideTextInstance: (node: any) => setHidden(node, false),
  detachDeletedInstance: noop,
  scheduleTimeout: (callback: any, delay: any) => setTimeout(callback, delay),
  cancelTimeout: (id: any) => clearTimeout(id),
  noTimeout: -1,
  supportsMicrotasks: true,
  scheduleMicrotask: (callback: any) => {
    void Promise.resolve().then(callback);
  },
  setCurrentUpdatePriority: (next: any) => {
    priority = next;
  },
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  trackSchedulerEvent: noop,
  resolveEventType: () => (priority === DiscreteEventPriority ? 'tap' : null),
  resolveEventTimeStamp: () => -1.1,
  shouldAttemptEagerTransition: () => false,
  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  startSuspendingCommit: noop,
  suspendOnActiveViewTransition: noop,
  waitForCommitToBeReady: () => null,
  getSuspendedCommitReason: () => null,
});

export function mount(element: any, write: any): any {
  const container: any = {
    children: [],
    closed: false,
    events: new Map(),
    segments: new Map(),
    layouts: new Map(),
    animNodes: new Map(),
    owners: new Map(),
    layoutPending: new Set(),
    layoutDirty: true,
    write,
    isContainer: true,
  };
  const report = (error: any) => {
    throw error;
  };
  const reportCaught = (error: any) => {
    console.error(error);
  };
  const root = renderer.createContainer(
    container,
    ConcurrentRoot,
    null,
    false,
    null,
    '',
    report,
    reportCaught,
    report,
    null,
  );
  if (typeof __RN_WEAPP_METRICS__ !== 'undefined' && __RN_WEAPP_METRICS__) {
    const { createElement, Profiler } = require('react');
    element = createElement(
      Profiler,
      {
        id: 'root',
        onRender(_id: string, phase: string, actualDuration: number) {
          const observer = metricObserver();
          if (observer) emitMetric(observer, { kind: 'react-render', phase, durationMs: actualDuration });
        },
      },
      element,
    );
  }
  renderer.updateContainerSync(element, root, null, null);
  renderer.flushSyncWork();
  const handledEvents = new Map();
  const trackedStarts = new Map();
  const LONG_PRESS_DELAY = 500;
  const defaultTouch = Symbol('default touch');
  // Node -> touch identifier -> timer and fired state.
  const pressStates = new Map();

  function isVisible(node: any) {
    let current = node;
    while (current && !current.isContainer) {
      if (current.hidden) return false;
      current = current.parent;
    }
    return current === container && !container.closed;
  }

  function clearPresses(node: any, states: any) {
    for (const state of states.values()) {
      if (state.timer !== null) clearTimeout(state.timer);
    }
    pressStates.delete(node);
  }

  // React may remove and reattach a keyed node during one commit. Only prune
  // after the commit, when its actual attachment and visibility are known.
  container.cleanupPresses = () => {
    for (const [node, states] of pressStates) {
      if (!isVisible(node) || !node.props.events?.longpress) clearPresses(node, states);
    }
  };

  function eventKey(event: any) {
    // Without a timestamp, a target, and either a target ID or touch ID, distinct
    // events cannot be distinguished from bubbling. Deliver both rather than guess;
    // a genuinely bubbled event may then reach both nested handlers.
    if (event.timeStamp == null || !event.target) return null;
    const target = event.target.dataset?.nodeId ?? event.target.id;
    const touches = event.changedTouches?.map((touch: any) => touch.identifier ?? null) ?? [];
    if ((target == null || target === '') && !touches.some((touch: any) => touch != null)) return null;
    return JSON.stringify([event.type, event.timeStamp, target == null ? null : String(target), touches]);
  }

  function rememberPath(records: any, node: any, event: any) {
    const key = eventKey(event);
    if (key === null) return;
    const ancestors = new Set();
    for (let current = node.parent; current && !current.isContainer; current = current.parent) ancestors.add(current);
    records.delete(key);
    if (ancestors.size) records.set(key, ancestors);
    // Native events may be interleaved, but old paths must not accumulate indefinitely.
    if (records.size > 64) records.delete(records.keys().next().value);
  }

  function isBubbled(records: any, node: any, event: any) {
    const key = eventKey(event);
    const ancestors = key === null ? null : records.get(key);
    if (!ancestors?.delete(node)) return false;
    if (!ancestors.size) records.delete(key);
    return true;
  }

  function fireLongPress(node: any, sourceEvent: any) {
    const handler = node.props.events?.longpress;
    if (!handler || !isVisible(node)) return;
    const synthetic = { ...sourceEvent, type: 'longpress' };
    rememberPath(handledEvents, node, synthetic);
    const previous = priority;
    priority = DiscreteEventPriority;
    try {
      handler(synthetic);
      renderer.flushSyncWork();
    } finally {
      priority = previous;
    }
  }

  function trackPress(node: any, event: any) {
    let states = pressStates.get(node);
    let touches = event.changedTouches?.map((touch: any) => touch.identifier ?? defaultTouch) ?? [defaultTouch];
    if (!touches.length) touches = [defaultTouch];
    if (event.type === 'touchstart') {
      // Even a bubbled start handled by a descendant may belong to a second
      // finger, so it makes an existing unidentified ancestor press ambiguous.
      if (states?.has(defaultTouch)) states.get(defaultTouch).ambiguous = true;
      if (!node.props.events?.longpress || isBubbled(trackedStarts, node, event)) return;
      rememberPath(trackedStarts, node, event);
      if (!states) pressStates.set(node, (states = new Map()));
      for (const touch of new Set(touches)) {
        const previous = states.get(touch);
        if (previous?.timer != null) clearTimeout(previous.timer);
        // An identifier-less press cannot be distinguished from another overlapping
        // touch, even if that other touch ends before an identifier-less tap.
        if (touch !== defaultTouch && states.has(defaultTouch)) states.get(defaultTouch).ambiguous = true;
        const ambiguous = touch === defaultTouch && states.size > 0;
        const changedTouch = event.changedTouches?.find((item: any) => (item.identifier ?? defaultTouch) === touch);
        const point = changedTouch ?? event.changedTouches?.[0] ?? event.touches?.[0];
        const startX = point?.pageX ?? point?.clientX ?? point?.x;
        const startY = point?.pageY ?? point?.clientY ?? point?.y;
        const state: any = { timer: null, fired: false, ended: false, ambiguous, startX, startY };
        const sourceEvent = changedTouch ? { ...event, changedTouches: [changedTouch] } : event;
        state.timer = setTimeout(() => {
          if (states.get(touch) !== state || !isVisible(node)) return;
          state.timer = null;
          state.fired = true;
          fireLongPress(node, sourceEvent);
        }, LONG_PRESS_DELAY);
        states.set(touch, state);
      }
      return;
    }
    if (!states) return;
    if (event.type === 'touchmove') {
      for (const touch of new Set(touches)) {
        const state = states.get(touch);
        if (!state || state.timer === null || state.startX == null || state.startY == null) continue;
        const point =
          event.changedTouches?.find((item: any) => (item.identifier ?? defaultTouch) === touch) ??
          event.touches?.find((item: any) => (item.identifier ?? defaultTouch) === touch) ??
          event.changedTouches?.[0] ??
          event.touches?.[0];
        const moveX = point?.pageX ?? point?.clientX ?? point?.x;
        const moveY = point?.pageY ?? point?.clientY ?? point?.y;
        if (moveX != null && moveY != null && Math.hypot(moveX - state.startX, moveY - state.startY) > 10) {
          clearTimeout(state.timer);
          state.timer = null;
          states.delete(touch);
        }
      }
      if (!states.size) pressStates.delete(node);
      return;
    }
    // A tap without an identifier cannot be assigned to an identified touch:
    // another finger may have already ended and its state may have been removed.
    let suppress = false;
    for (const touch of new Set(touches)) {
      const state = states.get(touch);
      if (!state) continue;
      if (state.timer !== null) clearTimeout(state.timer);
      state.timer = null;
      if (event.type === 'tap' && state.fired && !state.ambiguous) suppress = true;
      if (event.type === 'touchend' && state.fired) {
        state.ended = true;
        states.delete(touch);
        states.set(touch, state);
      } else {
        states.delete(touch);
      }
    }
    // Some platforms never attach identifiers to tap events. Bound unmatched
    // completed presses without evicting still-held touches or guessing a match.
    let ended = [...states.values()].filter((state: any) => state.ended).length;
    for (const [touch, state] of states) {
      if (ended <= 64) break;
      if (state.ended) {
        states.delete(touch);
        ended--;
      }
    }
    if (!states.size) pressStates.delete(node);
    if (suppress) return 'suppress';
  }

  return {
    dispatch(id: any, event: any) {
      const node = container.events.get(Number(id));
      // Long presses are implemented in JS rather than with bindlongpress: the mere
      // presence of a longpress binding makes WeChat suppress tap for any press held
      // longer than ~350ms, which killed tap handlers on nodes without onLongPress
      // (verified in DevTools). touchstart arms a timer; a tap is suppressed only when
      // a long press actually fired for the same node during the same press.
      if (!node || !isVisible(node)) return;
      if (
        event.type === 'touchstart' ||
        event.type === 'touchmove' ||
        event.type === 'touchend' ||
        event.type === 'touchcancel' ||
        event.type === 'tap'
      ) {
        const result = trackPress(node, event);
        if (result === 'suppress') {
          rememberPath(handledEvents, node, event);
          return;
        }
      }
      const handler = node.props.events[event.type];
      if (!handler || isBubbled(handledEvents, node, event)) return;
      // The callback may synchronously delete or move the target.
      rememberPath(handledEvents, node, event);
      const previous = priority;
      priority = DiscreteEventPriority;
      try {
        handler(event);
        if (event.type === 'load' && node.type === 'image' && container.layouts.size) {
          container.layoutDirty = true;
          container.onImageLoad?.(node);
        }
        renderer.flushSyncWork();
        // A native input event can return the controlled value to WeChat.
        if (event.type === 'input' && node.props.controlled) return node.props.attributes.value;
      } finally {
        priority = previous;
      }
    },
    layout: {
      invalidate(owner: any) {
        for (const id of container.layouts.keys()) {
          if (owner === undefined || (container.owners.get(id) ?? 0) === owner) container.layoutPending.add(id);
        }
      },
      pending(owner?: any) {
        const items: any[] = [];
        for (const id of [...container.layoutPending]) {
          const node = container.layouts.get(id);
          if (!node) {
            container.layoutPending.delete(id);
            continue;
          }
          if (!isVisible(node)) continue;
          const nodeOwner = container.owners.get(id) ?? 0;
          if (owner !== undefined && nodeOwner !== owner) continue;
          container.layoutPending.delete(id);
          const parent = node.parent?.isContainer ? null : node.parent;
          items.push({
            id,
            owner: nodeOwner,
            parent: parent?.id ?? null,
            parentOwner: parent ? (container.owners.get(parent.id) ?? 0) : 0,
          });
        }
        return items;
      },
      item(id: any) {
        const node = container.layouts.get(Number(id));
        if (!node || !isVisible(node)) return;
        const parent = node.parent?.isContainer ? null : node.parent;
        return {
          id: node.id,
          owner: container.owners.get(node.id) ?? 0,
          parent: parent?.id ?? null,
          parentOwner: parent ? (container.owners.get(parent.id) ?? 0) : 0,
        };
      },
      all(owner?: any) {
        return [...container.layouts.keys()].flatMap((id: any) => {
          const nodeOwner = container.owners.get(id) ?? 0;
          if (owner !== undefined && nodeOwner !== owner) return [];
          const node = container.layouts.get(id);
          if (!isVisible(node)) return [];
          const parent = node.parent?.isContainer ? null : node.parent;
          return [
            {
              id,
              owner: nodeOwner,
              parent: parent?.id ?? null,
              parentOwner: parent ? (container.owners.get(parent.id) ?? 0) : 0,
            },
          ];
        });
      },
      report(id: any, rect: any, parentRect: any) {
        const node = container.layouts.get(Number(id));
        if (!node || !rect || !isVisible(node)) return;
        const round = (value: any) => Math.round(value * 100) / 100;
        const layout = {
          x: round((rect.left ?? 0) - (parentRect?.left ?? 0)),
          y: round((rect.top ?? 0) - (parentRect?.top ?? 0)),
          width: round(rect.width ?? 0),
          height: round(rect.height ?? 0),
        };
        const previous = node.lastLayout;
        if (
          previous &&
          previous.x === layout.x &&
          previous.y === layout.y &&
          previous.width === layout.width &&
          previous.height === layout.height
        )
          return;
        node.lastLayout = layout;
        node.props.onLayout(layoutEvent(node, layout));
        renderer.flushSyncWork();
      },
    },
    animEnd(detail: any) {
      const node = container.animNodes.get(Number(detail?.nodeId));
      if (!node || !isVisible(node)) return;
      const previous = priority;
      priority = DiscreteEventPriority;
      try {
        node.props.onAnimEnd?.(detail);
        renderer.flushSyncWork();
      } finally {
        priority = previous;
      }
    },
    set onImageLoad(callback: any) {
      container.onImageLoad = callback;
    },
    unmount() {
      container.closed = true;
      container.cleanupPresses();
      handledEvents.clear();
      trackedStarts.clear();
      container.events.clear();
      container.segments.clear();
      container.layouts.clear();
      container.animNodes.clear();
      container.owners.clear();
      container.layoutPending.clear();
      renderer.updateContainerSync(null, root, null, null);
      renderer.flushSyncWork();
    },
  };
}

export function runDiscreteWork(callback: any) {
  const previous = priority;
  priority = DiscreteEventPriority;
  try {
    callback();
    renderer.flushSyncWork();
  } finally {
    priority = previous;
  }
}
