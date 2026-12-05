import { keyedChildrenBuckets } from '@react-native-weapp/host-spec';

type Child = { id: number };

export function encodeKeyedChildren(children: Child[]) {
  const childRows: (Record<string, Child> | null)[] = Array(keyedChildrenBuckets).fill(null);
  const order = children.map((child) => {
    // Buckets let setData delete records by replacing only the affected bucket.
    const bucket = child.id % keyedChildrenBuckets;
    (childRows[bucket] ??= {})[`n${child.id}`] = child;
    return { id: child.id };
  });
  return { children: order, childRows };
}
