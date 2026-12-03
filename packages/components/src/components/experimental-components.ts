import { Fragment, createElement } from 'react';
import { View } from './primitives.js';

export function experimental_LayoutConformance({ children }: any) {
  return children;
}

export class VirtualArray {
  #items;
  constructor(items: any) {
    this.#items = Array.from(items);
  }
  get size() {
    return this.#items.length;
  }
  at(index: any) {
    if (!Number.isInteger(index) || index < 0 || index >= this.size)
      throw new RangeError(`Invalid collection index: ${index}`);
    return this.#items[index];
  }
}

export function createVirtualCollectionView(Layout: any) {
  return function Collection({ items, children, itemToKey, testID, ...props }: any) {
    const rows = Array.from({ length: items.size }, (_: any, index: any) => {
      const item = items.at(index);
      const key = itemToKey?.(item) ?? String(item?.id ?? index);
      return createElement(Fragment, { key }, children(item, key));
    });
    return createElement(Layout, { ...props, testID, spacer: null }, rows);
  };
}

export const VirtualColumn = createVirtualCollectionView(View);
export const VirtualRow = createVirtualCollectionView(({ style, ...props }: any) =>
  createElement(View, { ...props, style: [{ flexDirection: 'row' }, style] }),
);
