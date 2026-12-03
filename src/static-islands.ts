const elements = new WeakMap();
const hosts = new WeakMap();

export function markStaticIsland(element: any, shape: any) {
  if (element?.props && typeof element.props === 'object') {
    const previous = elements.get(element.props);
    elements.set(element.props, previous === undefined || previous?.id === shape.id ? shape : null);
  }
  return element;
}

export function transferStaticIsland(props: any, element: any) {
  const shape = elements.get(props);
  if (shape && element?.props) hosts.set(element.props, shape);
  return element;
}

export function hostStaticIsland(props: any) {
  return hosts.get(props);
}

export default markStaticIsland;
