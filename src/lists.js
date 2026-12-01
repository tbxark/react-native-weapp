import { Fragment, createElement, isValidElement } from 'react';
import { RefreshControl, ScrollView, View } from './primitives.js';

const itemKey = (item, index) => String(item?.key ?? item?.id ?? index);
const arrayItem = (data, index) => data[index];
const arrayCount = (data) => data?.length ?? 0;

function renderSlot(slot, props) {
  if (slot == null || isValidElement(slot)) return slot;
  return createElement(slot, props);
}

function List({ children, empty, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, onRefresh, refreshing, refreshControl, ...scroll }) {
  const refresh = refreshControl ?? (onRefresh && createElement(RefreshControl, { onRefresh, refreshing }));
  return createElement(ScrollView, { ...scroll, refreshControl: refresh },
    renderSlot(ListHeaderComponent), empty ? renderSlot(ListEmptyComponent) : children, renderSlot(ListFooterComponent));
}

export function VirtualizedList({ data, getItem = arrayItem, getItemCount = arrayCount, renderItem, keyExtractor = itemKey,
  ItemSeparatorComponent, numColumns = 1, columnWrapperStyle, ...scroll }) {
  const count = getItemCount(data);
  const columns = Number.isInteger(numColumns) && numColumns > 0 && !scroll.horizontal ? numColumns : 1;
  const rows = [];
  for (let row = 0; row < count; row += columns) {
    const items = [];
    for (let index = row; index < Math.min(row + columns, count); index++) {
      const item = getItem(data, index);
      items.push({ key: keyExtractor(item, index), child: renderItem?.({ item, index, separators: { highlight() {}, unhighlight() {}, updateProps() {} } }) });
    }
    if (columns === 1) {
      rows.push(createElement(Fragment, { key: items[0].key }, items[0].child));
    } else {
      rows.push(createElement(View, { key: items[0].key, style: [{ flexDirection: 'row' }, columnWrapperStyle] },
        items.map(({ key, child }) => createElement(Fragment, { key }, child))));
    }
    if (row + columns < count && ItemSeparatorComponent) {
      rows.push(createElement(ItemSeparatorComponent, { key: `separator:${items[0].key}`, leadingItem: getItem(data, row + items.length - 1) }));
    }
  }
  return createElement(List, { ...scroll, empty: count === 0 }, rows);
}

export function FlatList(props) {
  return createElement(VirtualizedList, { ...props, getItem: arrayItem, getItemCount: arrayCount });
}

export function SectionList({ sections = [], renderItem, renderSectionHeader, renderSectionFooter, SectionSeparatorComponent,
  ItemSeparatorComponent, keyExtractor = itemKey, ...scroll }) {
  const children = sections.map((section, sectionIndex) => {
    const render = section.renderItem ?? renderItem;
    const getKey = section.keyExtractor ?? keyExtractor;
    const separator = section.ItemSeparatorComponent ?? ItemSeparatorComponent;
    const items = section.data.map((item, index) => createElement(Fragment, { key: getKey(item, index) },
      render?.({ item, index, section, separators: { highlight() {}, unhighlight() {}, updateProps() {} } }),
      index + 1 < section.data.length ? renderSlot(separator, { leadingItem: item, section }) : null));
    return createElement(Fragment, { key: section.key ?? sectionIndex }, renderSectionHeader?.({ section }), items,
      renderSectionFooter?.({ section }), sectionIndex + 1 < sections.length ? renderSlot(SectionSeparatorComponent, { section }) : null);
  });
  return createElement(List, { ...scroll, empty: sections.length === 0 }, children);
}

export const VirtualizedSectionList = SectionList;
