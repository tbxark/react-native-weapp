import Reconciler from 'react-reconciler';
import { ConcurrentRoot, DefaultEventPriority, DiscreteEventPriority, NoEventPriority } from 'react-reconciler/constants.js';
import { hosts, templateDepth } from './host.js';

const noop = () => {};
const hostContext = {};
let priority = NoEventPriority;

function createNode(container, type, props, text = '') {
  return { id: container.nextId++, type, props, text, hidden: false, children: [] };
}

function serialize(node, events, depth) {
  if (depth >= templateDepth) {
    throw new Error(`react-native-weapp supports up to ${templateDepth} levels of rendered nodes`);
  }
  if (node.props.events && !node.hidden) events.set(node.id, node);
  return {
    id: node.id,
    type: node.type,
    testID: node.props.testID ?? '',
    text: node.text,
    style: node.props.style ?? '',
    hidden: node.hidden,
    ...(node.props.attributes && { attributes: node.props.attributes }),
    children: node.children.map((child) => serialize(child, events, depth + 1)),
  };
}

function remove(parent, child) {
  const index = parent.children.indexOf(child);
  if (index !== -1) parent.children.splice(index, 1);
}

function append(parent, child) {
  remove(parent, child);
  parent.children.push(child);
}

function insert(parent, child, sibling) {
  if (child === sibling) return;
  remove(parent, child);
  parent.children.splice(parent.children.indexOf(sibling), 0, child);
}

function setHidden(node, hidden) {
  node.hidden = hidden;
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
    const events = new Map();
    const tree = container.children.map((node) => serialize(node, events, 0));
    container.events = events;
    container.write(tree);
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
  clearContainer(container) { container.children.length = 0; },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  commitUpdate(instance, _type, _old, props) { instance.props = props; },
  commitTextUpdate(instance, _old, text) { instance.text = text; },
  hideInstance: (node) => setHidden(node, true),
  hideTextInstance: (node) => setHidden(node, true),
  unhideInstance: (node) => setHidden(node, false),
  unhideTextInstance: (node) => setHidden(node, false),
  detachDeletedInstance: noop,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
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
  const container = { children: [], nextId: 1, closed: false, events: new Map(), write };
  const report = (error) => { throw error; };
  const root = renderer.createContainer(container, ConcurrentRoot, null, false, null, '', report, report, report, null);
  renderer.updateContainerSync(element, root, null, null);
  renderer.flushSyncWork();

  return {
    dispatch(id, event) {
      const node = container.events.get(Number(id));
      const handler = node?.props.events[event.type];
      if (!handler) return;
      const previous = priority;
      priority = DiscreteEventPriority;
      try {
        handler(event);
        renderer.flushSyncWork();
        // A native input event can return the controlled value to WeChat.
        if (event.type === 'input' && node.props.controlled) return node.props.attributes.value;
      } finally {
        priority = previous;
      }
    },
    unmount() {
      container.closed = true;
      container.events.clear();
      renderer.updateContainerSync(null, root, null, null);
      renderer.flushSyncWork();
    },
  };
}
