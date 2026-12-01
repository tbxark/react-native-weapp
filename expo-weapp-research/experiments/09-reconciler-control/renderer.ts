import Reconciler from 'react-reconciler';
import { ConcurrentRoot, DefaultEventPriority, DiscreteEventPriority, NoEventPriority } from 'react-reconciler/constants';
import type { ReactNode } from 'react';

type Props = { style?: Record<string, string | number>; onClick?: (event: unknown) => void; scrollY?: boolean };
type Host = {
  type: string;
  id: number;
  props: Props;
  text?: string;
  children: Host[];
};
type Parent = { children: Host[] };
type Tree = { type: string; id: number; text?: string; style: string; children: Tree[]; scrollY?: boolean };
type Container = Parent & { write(tree: Tree[]): void; taps: Map<number, NonNullable<Props['onClick']>> };

const noop = () => {};
const hostContext = {};
let nextId = 1;
let priority = NoEventPriority;

function css(style: Props['style']) {
  return Object.entries(style ?? {}).map(([name, value]) => {
    const property = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    return `${property}:${value}`;
  }).join(';');
}

function serialize(node: Host, container: Container): Tree {
  if (node.props.onClick) container.taps.set(node.id, node.props.onClick);
  return {
    type: node.type,
    id: node.id,
    ...(node.text !== undefined && { text: node.text }),
    ...(node.type === 'scroll-view' && { scrollY: Boolean(node.props.scrollY) }),
    style: css(node.props.style),
    children: node.children.map((child) => serialize(child, container)),
  };
}

function remove(parent: Parent, child: Host) {
  const index = parent.children.indexOf(child);
  if (index >= 0) parent.children.splice(index, 1);
}

function append(parent: Parent, child: Host) {
  remove(parent, child);
  parent.children.push(child);
}

function insert(parent: Parent, child: Host, sibling: Host) {
  remove(parent, child);
  parent.children.splice(parent.children.indexOf(sibling), 0, child);
}

const renderer = Reconciler({
  rendererPackageName: 'expo-weapp-reconciler-control',
  supportsMutation: true,
  isPrimaryRenderer: true,
  getPublicInstance: (instance: Host) => instance,
  getRootHostContext: () => hostContext,
  getChildHostContext: () => hostContext,
  prepareForCommit: () => null,
  resetAfterCommit(container: Container) {
    container.taps.clear();
    container.write(container.children.map((node) => serialize(node, container)));
  },
  preparePortalMount: noop,
  createInstance: (type: string, props: Props): Host => ({ type, props, id: nextId++, children: [] }),
  createTextInstance: (text: string): Host => ({ type: '#text', text, props: {}, id: nextId++, children: [] }),
  appendInitialChild: append,
  appendChild: append,
  appendChildToContainer: append,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: remove,
  removeChildFromContainer: remove,
  clearContainer(container: Container) { container.children.length = 0; },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  commitUpdate(instance: Host, _type: string, _old: Props, props: Props) { instance.props = props; },
  commitTextUpdate(instance: Host, _old: string, text: string) { instance.text = text; },
  detachDeletedInstance: noop,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  supportsMicrotasks: true,
  scheduleMicrotask: (callback: () => void) => { void Promise.resolve().then(callback); },
  setCurrentUpdatePriority: (next: number) => { priority = next; },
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

export function mount(element: ReactNode, write: Container['write']) {
  const container: Container = { children: [], taps: new Map(), write };
  const report = (error: unknown) => { throw error; };
  const root = renderer.createContainer(container, ConcurrentRoot, null, false, null, '', report, report, report, null);
  renderer.updateContainerSync(element, root, null, null);
  renderer.flushSyncWork();
  return {
    tap(id: number, event: unknown) {
      const saved = priority;
      priority = DiscreteEventPriority;
      try {
        container.taps.get(Number(id))?.(event);
        renderer.flushSyncWork();
      } finally {
        priority = saved;
      }
    },
    unmount() {
      renderer.updateContainerSync(null, root, null, null);
      renderer.flushSyncWork();
    },
  };
}
