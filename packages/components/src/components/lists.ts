import {
  Fragment,
  createElement,
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Dimensions } from '../apis/apis.js';
import { runDiscreteWork } from '@react-native-weapp/runtime/runtime/renderer';
import { RefreshControl, ScrollView, View } from './primitives.js';

const itemKey = (item: any, index: any) => String(item?.key ?? item?.id ?? index);
const arrayItem = (data: any, index: any) => data[index];
const arrayCount = (data: any) => data?.length ?? 0;
const noop = () => {};
const headerMeasurement = Symbol('header measurement');
const footerMeasurement = Symbol('footer measurement');
const validLength = (length: any) => Number.isFinite(length) && length >= 0;

function renderSlot(slot: any, props?: any) {
  if (slot == null || isValidElement(slot)) return slot;
  return createElement(slot, props);
}

function sameRange(a: any, b: any) {
  return a.first === b.first && a.last === b.last;
}

function clampRange(range: any, count: any) {
  if (count <= 0) return { first: 0, last: -1 };
  const first = Math.max(0, Math.min(count - 1, range.first));
  const last = Math.max(first - 1, Math.min(count - 1, range.last));
  return { first, last };
}

function mergeVisible(current: any, target: any) {
  const visible = { first: target.visibleFirst, last: target.visibleLast };
  if (visible.last < visible.first) return current;
  if (visible.last < current.first || visible.first > current.last) return visible;
  return {
    first: Math.max(target.first, Math.min(current.first, visible.first)),
    last: Math.min(target.last, Math.max(current.last, visible.last)),
  };
}

function expandRange(current: any, target: any, amount: any) {
  let before = Math.max(0, current.first - target.first);
  let after = Math.max(0, target.last - current.last);
  let growBefore = 0;
  let growAfter = 0;
  while (amount > 0 && (before > 0 || after > 0)) {
    if (before >= after && before > 0) {
      before -= 1;
      growBefore += 1;
    } else if (after > 0) {
      after -= 1;
      growAfter += 1;
    } else {
      break;
    }
    amount -= 1;
  }
  return { first: current.first - growBefore, last: current.last + growAfter };
}

const ListCell = memo(function ListCell({ row, makeLayout, extent, horizontal }: any) {
  const onLayout = useMemo(() => (extent == null ? makeLayout(row.key) : undefined), [row.key, extent, makeLayout]);
  return createElement(
    View,
    {
      style: { flexShrink: 0, [horizontal ? 'width' : 'height']: extent },
      onLayout,
    },
    row.render(),
  );
});

function WindowedList({
  rows,
  empty,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
  onRefresh,
  refreshing,
  refreshControl,
  initialNumToRender = 10,
  windowSize = 21,
  maxToRenderPerBatch = 10,
  updateCellsBatchingPeriod = 50,
  onEndReached,
  onEndReachedThreshold = 2,
  onViewableItemsChanged,
  viewabilityConfig,
  viewabilityConfigCallbackPairs,
  initialScrollIndex,
  onScroll,
  onLayout,
  horizontal = false,
  ref,
  ...scroll
}: any) {
  const count = rows.length;
  const initialRow =
    initialScrollIndex == null ? -1 : rows.findIndex((row: any) => row.itemIndexes?.includes(initialScrollIndex));
  const firstInitial = Math.max(0, initialRow - Math.floor(initialNumToRender / 2));
  const initialRange = () => clampRange({ first: firstInitial, last: firstInitial + initialNumToRender - 1 }, count);
  const [range, setRange] = useState(initialRange);
  const [scrollPosition, setScrollPosition] = useState({ x: 0, y: 0 });
  const [viewportLayout, setViewportLayout] = useState<any>({});
  const axis = horizontal ? 'x' : 'y';
  const size = horizontal ? 'width' : 'height';
  const offset = scrollPosition[axis];
  const viewportMeasured = viewportLayout[size] > 0;
  const viewport = viewportMeasured ? viewportLayout[size] : Dimensions.get('window')[size];
  const [measureVersion, setMeasureVersion] = useState(0);
  const measured = useMemo(() => new Map(), [horizontal]);
  const scrollRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const endRef = useRef({ length: null, fired: false });
  const viewabilityRef = useRef(new WeakMap());
  const defaultViewabilityKeyRef = useRef({});
  const didInitialScroll = useRef(false);
  const interactedRef = useRef(false);

  const keys = useMemo(() => new Set(rows.map((row: any) => row.key)), [rows]);
  useEffect(() => {
    for (const key of measured.keys()) {
      if (typeof key === 'string' && !keys.has(key)) measured.delete(key);
    }
  }, [keys, measured]);

  const geometry = useMemo(() => {
    let sum = 0;
    let measuredCount = 0;
    for (const [key, value] of measured) {
      if (!keys.has(key)) continue;
      sum += value;
      measuredCount += 1;
    }
    const average = measuredCount ? sum / measuredCount : 50;
    const starts: any[] = [];
    const lengths: any[] = [];
    let cursor = 0;
    for (const row of rows) {
      const length = validLength(row.layout?.length) ? row.layout.length : (measured.get(row.key) ?? average);
      const start = Number.isFinite(row.layout?.offset) ? Math.max(cursor, row.layout.offset) : cursor;
      starts.push(start);
      lengths.push(length);
      cursor = start + length;
    }
    return {
      starts,
      lengths,
      rowsLength: cursor,
      header: measured.get(headerMeasurement) ?? 0,
      footer: measured.get(footerMeasurement) ?? 0,
    };
  }, [rows, keys, measured, measureVersion]);

  const locate = (position: any) => {
    if (!count) return 0;
    const relative = position - geometry.header;
    let first = 0;
    let last = count - 1;
    while (first < last) {
      const middle = Math.floor((first + last) / 2);
      if (relative < geometry.starts[middle] + geometry.lengths[middle]) last = middle;
      else first = middle + 1;
    }
    return first;
  };

  const targetFor = (scrollOffset: any, viewportLength: any) => {
    if (!count) return { first: 0, last: -1, visibleFirst: 0, visibleLast: -1 };
    const overscan = (viewportLength * (windowSize - 1)) / 2;
    const visibleFirst = locate(scrollOffset);
    const visibleLast = locate(scrollOffset + Math.max(0, viewportLength));
    return clampRangeTarget({
      first: locate(scrollOffset - overscan),
      last: locate(scrollOffset + viewportLength + overscan),
      visibleFirst,
      visibleLast,
    });
  };

  const clampRangeTarget = (target: any) => ({
    ...clampRange(target, count),
    visibleFirst: Math.max(0, Math.min(Math.max(0, count - 1), target.visibleFirst)),
    visibleLast: Math.max(-1, Math.min(count - 1, target.visibleLast)),
  });

  const target = useMemo(() => targetFor(offset, viewport), [offset, viewport, geometry, count, windowSize]);
  const targetKey = `${target.first}:${target.last}:${target.visibleFirst}:${target.visibleLast}`;

  useEffect(() => {
    if (!interactedRef.current && !viewportMeasured) return;
    setRange((current: any) => {
      const merged = clampRange(mergeVisible(current, target), count);
      return sameRange(current, merged) ? current : merged;
    });
  }, [targetKey, count, viewportMeasured]);

  useLayoutEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (target.first >= range.first && target.last <= range.last) return undefined;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      runDiscreteWork(() =>
        setRange((current: any) => {
          const next = clampRange(expandRange(current, target, maxToRenderPerBatch), count);
          return sameRange(current, next) ? current : next;
        }),
      );
    }, updateCellsBatchingPeriod);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [targetKey, range.first, range.last, maxToRenderPerBatch, updateCellsBatchingPeriod, count]);

  const totalLength = geometry.header + geometry.rowsLength + geometry.footer;
  const evaluateEndReached = (scrollOffset: any = offset) => {
    if (!onEndReached || viewport <= 0) return;
    const distance = totalLength - (scrollOffset + viewport);
    if (endRef.current.length !== totalLength) endRef.current = { length: totalLength, fired: false };
    if (!endRef.current.fired && distance <= onEndReachedThreshold * viewport) {
      endRef.current.fired = true;
      onEndReached({ distanceFromEnd: distance });
    }
  };

  useEffect(() => evaluateEndReached(), [totalLength, offset, viewport, onEndReached, onEndReachedThreshold]);

  const handleScroll = (event: any) => {
    interactedRef.current = true;
    const { x = 0, y = 0 } = event.nativeEvent?.contentOffset ?? {};
    const next = horizontal ? x : y;
    setScrollPosition((current: any) => (current.x === x && current.y === y ? current : { x, y }));
    const immediate = targetFor(next, viewport);
    setRange((current: any) => {
      const merged = clampRange(mergeVisible(current, immediate), count);
      return sameRange(current, merged) ? current : merged;
    });
    evaluateEndReached(next);
    onScroll?.(event);
  };

  const measureKey = useCallback(
    (key: any) => (event: any) => {
      const length = event.nativeEvent?.layout?.[size];
      if (validLength(length) && measured.get(key) !== length) {
        measured.set(key, length);
        setMeasureVersion((version: any) => version + 1);
      }
    },
    [measured, size],
  );

  const handleListLayout = (event: any) => {
    const { width, height } = event.nativeEvent?.layout ?? {};
    setViewportLayout((current: any) =>
      current.width === width && current.height === height ? current : { width, height },
    );
    onLayout?.(event);
  };

  const scrollToOffset = ({ offset: next = 0, animated = true }: any = {}) => {
    runDiscreteWork(() =>
      scrollRef.current?.scrollTo?.(horizontal ? { x: next, y: 0, animated } : { x: 0, y: next, animated }),
    );
  };
  const scrollToRow = (rowIndex: any, { animated = true, viewPosition = 0, viewOffset = 0 }: any) => {
    if (rowIndex < 0) return;
    const length = geometry.lengths[rowIndex] ?? 0;
    const start = geometry.header + geometry.starts[rowIndex];
    scrollToOffset({ offset: Math.max(0, start - viewPosition * (viewport - length) - viewOffset), animated });
  };

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex({ index, ...options }: any = {}) {
        scrollToRow(
          rows.findIndex((row: any) => row.itemIndexes?.includes(index)),
          options,
        );
      },
      scrollToOffset,
      scrollToEnd(options: any) {
        runDiscreteWork(() => scrollRef.current?.scrollToEnd?.(options));
      },
      scrollToItem({ item, ...options }: any = {}) {
        scrollToRow(
          rows.findIndex((row: any) => row.items?.includes(item)),
          options,
        );
      },
      recordInteraction: noop,
      flashScrollIndicators: noop,
      getScrollableNode: () => null,
    }),
    [rows, geometry, viewport, horizontal],
  );

  useEffect(() => {
    if (didInitialScroll.current || initialRow < 0) return;
    didInitialScroll.current = true;
    const start = geometry.header + geometry.starts[initialRow];
    setScrollPosition((current: any) => ({ ...current, [axis]: start }));
    setRange(initialRange());
    scrollToOffset({ offset: start, animated: false });
  }, [initialRow]);

  useEffect(() => {
    const pairs = viewabilityConfigCallbackPairs ?? [
      { viewabilityConfig: viewabilityConfig ?? {}, onViewableItemsChanged },
    ];
    if (!pairs.some((pair: any) => pair.onViewableItemsChanged)) return;
    const viewportStart = offset;
    const viewportEnd = offset + viewport;
    for (const pair of pairs) {
      if (!pair.onViewableItemsChanged) continue;
      const config = pair.viewabilityConfig ?? {};
      const itemThreshold = config.itemVisiblePercentThreshold;
      const coverageThreshold = config.viewAreaCoveragePercentThreshold;
      const next = new Map();
      const entries: any[] = [];
      const trackKeys: any[] = [];
      for (const [rowIndex, row] of rows.entries()) {
        if (!row.itemIndexes?.length) continue;
        const start = geometry.header + geometry.starts[rowIndex];
        const end = start + geometry.lengths[rowIndex];
        const overlap = Math.max(0, Math.min(end, viewportEnd) - Math.max(start, viewportStart));
        const itemPercent = end === start ? 0 : (overlap / (end - start)) * 100;
        const coverage = viewport ? (overlap / viewport) * 100 : 0;
        const viewable =
          overlap > 0 &&
          (itemThreshold == null || itemPercent >= itemThreshold) &&
          (coverageThreshold == null || coverage >= coverageThreshold);
        for (const [position, itemIndex] of row.itemIndexes.entries()) {
          const key = row.itemKeys?.[position] ?? `${row.key}:${itemIndex}`;
          const entry = {
            item: row.items?.[position],
            key,
            index: itemIndex,
            isViewable: viewable,
            section: row.section,
          };
          const trackKey = `${row.key}:${key}`;
          next.set(trackKey, entry);
          trackKeys.push(trackKey);
          entries.push(entry);
        }
      }
      // The default pair is recreated on each effect; its tracking key must not be.
      const trackingKey = viewabilityConfigCallbackPairs == null ? defaultViewabilityKeyRef.current : pair;
      const previous = viewabilityRef.current.get(trackingKey) ?? new Map();
      const changed: any[] = [];
      entries.forEach((entry: any, index: any) => {
        if ((previous.get(trackKeys[index])?.isViewable ?? false) !== entry.isViewable) changed.push(entry);
      });
      for (const [key, entry] of previous) {
        if (entry.isViewable && !next.has(key)) changed.push({ ...entry, isViewable: false });
      }
      viewabilityRef.current.set(trackingKey, next);
      if (changed.length)
        pair.onViewableItemsChanged({ viewableItems: entries.filter((entry: any) => entry.isViewable), changed });
    }
  });

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const refresh = refreshControl ?? (onRefresh && createElement(RefreshControl, { onRefresh, refreshing }));
  if (empty) {
    return createElement(
      ScrollView,
      {
        ...scroll,
        horizontal,
        onScroll: handleScroll,
        onLayout: handleListLayout,
        refreshControl: refresh,
        ref: scrollRef,
      },
      renderSlot(ListHeaderComponent),
      renderSlot(ListEmptyComponent),
      renderSlot(ListFooterComponent),
    );
  }

  const first = Math.max(0, Math.min(range.first, count - 1));
  const last = Math.max(first - 1, Math.min(range.last, count - 1));
  const top = count ? geometry.starts[first] : 0;
  // The last rendered cell also occupies any space up to the next row.
  const renderedEnd = last >= first ? (geometry.starts[last + 1] ?? geometry.rowsLength) : top;
  const bottom = Math.max(0, geometry.rowsLength - renderedEnd);
  const spacer = (length: any, key: any) =>
    length > 0
      ? createElement(View, {
          key,
          style: horizontal ? { width: length, flexShrink: 0 } : { height: length, flexShrink: 0 },
        })
      : null;
  const cells: any[] = [];
  for (let index = first; index <= last; index += 1) {
    const row = rows[index];
    const extent = (geometry.starts[index + 1] ?? geometry.rowsLength) - geometry.starts[index];
    const fixed = validLength(row.layout?.length);
    cells.push(
      createElement(ListCell, {
        key: `row:${row.key}`,
        row,
        makeLayout: measureKey,
        horizontal,
        extent: fixed ? extent : undefined,
      }),
    );
    if (!fixed) cells.push(spacer(extent - geometry.lengths[index], `$gap-${index}`));
  }
  return createElement(
    ScrollView,
    {
      ...scroll,
      horizontal,
      onScroll: handleScroll,
      onLayout: handleListLayout,
      refreshControl: refresh,
      ref: scrollRef,
    },
    createElement(View, { key: '$header', onLayout: measureKey(headerMeasurement) }, renderSlot(ListHeaderComponent)),
    spacer(top, '$top'),
    cells,
    spacer(bottom, '$bottom'),
    createElement(View, { key: '$footer', onLayout: measureKey(footerMeasurement) }, renderSlot(ListFooterComponent)),
  );
}

const separators = { highlight: noop, unhighlight: noop, updateProps: noop };

export function VirtualizedList({
  data,
  getItem = arrayItem,
  getItemCount = arrayCount,
  renderItem,
  keyExtractor = itemKey,
  ItemSeparatorComponent,
  numColumns = 1,
  columnWrapperStyle,
  ...props
}: any) {
  const count = getItemCount(data);
  const columns = Number.isInteger(numColumns) && numColumns > 0 && !props.horizontal ? numColumns : 1;
  const rows: any[] = [];
  for (let rowStart = 0; rowStart < count; rowStart += columns) {
    const indexes: any[] = [];
    const items: any[] = [];
    const rowKeys: any[] = [];
    for (let index = rowStart; index < Math.min(rowStart + columns, count); index++) {
      const item = getItem(data, index);
      indexes.push(index);
      items.push(item);
      rowKeys.push(String(keyExtractor(item, index)));
    }
    const key = columns === 1 ? rowKeys[0] : JSON.stringify(rowKeys);
    rows.push({
      key,
      kind: 'item',
      itemIndexes: indexes,
      itemKeys: rowKeys,
      items,
      layout: props.getItemLayout?.(data, rowStart),
      render() {
        const rendered = indexes.map((index: any, position: any) =>
          renderItem?.({
            item: items[position],
            index,
            separators,
            key: rowKeys[position],
          }),
        );
        const content =
          columns === 1
            ? rendered[0]
            : createElement(
                View,
                { style: [{ flexDirection: 'row' }, columnWrapperStyle] },
                rendered.map((child: any, position: any) =>
                  createElement(View, { key: rowKeys[position], style: { flexShrink: 0 } }, child),
                ),
              );
        return [
          createElement(Fragment, { key: 'content' }, content),
          rowStart + columns < count && ItemSeparatorComponent
            ? createElement(ItemSeparatorComponent, { key: 'separator', leadingItem: items[items.length - 1] })
            : null,
        ];
      },
    });
  }
  return createElement(WindowedList, { ...props, rows, empty: count === 0 });
}

export function FlatList(props: any) {
  return createElement(VirtualizedList, { ...props, getItem: arrayItem, getItemCount: arrayCount });
}

export function SectionList({
  sections = [],
  renderItem,
  renderSectionHeader,
  renderSectionFooter,
  SectionSeparatorComponent,
  ItemSeparatorComponent,
  keyExtractor = itemKey,
  ...props
}: any) {
  const rows: any[] = [];
  sections.forEach((section: any, sectionIndex: any) => {
    const sectionKey = String(section.key ?? sectionIndex);
    if (renderSectionHeader)
      rows.push({
        key: JSON.stringify([sectionKey, 'header']),
        kind: 'header',
        section,
        render: () => renderSectionHeader({ section }),
      });
    const render = section.renderItem ?? renderItem;
    const getKey = section.keyExtractor ?? keyExtractor;
    const separator = section.ItemSeparatorComponent ?? ItemSeparatorComponent;
    section.data.forEach((item: any, index: any) => {
      const key = String(getKey(item, index));
      rows.push({
        key: JSON.stringify([sectionKey, 'item', key]),
        kind: 'item',
        itemIndexes: [index],
        itemKeys: [key],
        items: [item],
        section,
        render: () => [
          createElement(Fragment, { key: 'content' }, render?.({ item, index, section, separators })),
          index + 1 < section.data.length
            ? renderSlot(separator, { key: 'separator', leadingItem: item, section })
            : null,
        ],
      });
    });
    if (renderSectionFooter)
      rows.push({
        key: JSON.stringify([sectionKey, 'footer']),
        kind: 'footer',
        section,
        render: () => renderSectionFooter({ section }),
      });
    if (sectionIndex + 1 < sections.length && SectionSeparatorComponent) {
      rows.push({
        key: JSON.stringify([sectionKey, 'separator']),
        kind: 'separator',
        section,
        render: () => renderSlot(SectionSeparatorComponent, { section }),
      });
    }
  });
  if (props.getItemLayout)
    rows.forEach((row: any, index: any) => {
      row.layout = props.getItemLayout(sections, index);
    });
  return createElement(WindowedList, { ...props, rows, empty: sections.length === 0 });
}

export const VirtualizedSectionList = SectionList;
