import { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  SectionList,
  StyleSheet,
  Text,
  View,
  VirtualizedList,
  VirtualizedSectionList,
  type ListHandle,
} from 'react-native';
import { Case, Action, Result, Note, styles, colors } from './Kit';

type Item = { id: string; label: string };
type DemoSection = { key: string; title: string; data: Item[] };
type ScrollEvent = { nativeEvent: { contentOffset: { x: number; y: number } } };

const FLAT_HEIGHT = 48;
const flatItems = Array.from({ length: 120 }, (_, index) => ({ id: String(index), label: `项目 ${index}` }));
const horizontalItems = Array.from({ length: 12 }, (_, index) => ({ id: String(index), label: `横向 ${index}` }));
const columnItems = Array.from({ length: 24 }, (_, index) => ({ id: String(index), label: `列项 ${index}` }));
const emptyItems: Item[] = [];
const filledItems: Item[] = [{ id: 'one', label: '已有一条数据' }];
const sections: DemoSection[] = [
  {
    key: 'morning',
    title: '上午',
    data: [
      { id: 'm1', label: '咖啡' },
      { id: 'm2', label: '茶' },
      { id: 'm3', label: '牛奶' },
    ],
  },
  {
    key: 'afternoon',
    title: '下午',
    data: [
      { id: 'a1', label: '面包' },
      { id: 'a2', label: '水果' },
      { id: 'a3', label: '点心' },
    ],
  },
];
const virtualData = {
  items: Array.from({ length: 20 }, (_, index) => ({ id: String(index), label: `虚拟数据 ${index}` })),
};
const viewabilityConfig = { itemVisiblePercentThreshold: 50 };

function useScrollOffset(axis: 'x' | 'y') {
  const [offset, setOffset] = useState<number | null>(null);
  const onScroll = useCallback(
    (event: ScrollEvent) => {
      const next = event.nativeEvent.contentOffset[axis];
      if (Number.isFinite(next)) setOffset(next);
    },
    [axis],
  );
  return { offset, onScroll };
}

function offsetLabel(offset: number | null) {
  return offset === null ? '尚未收到 onScroll' : `onScroll 偏移 ${offset.toFixed(1)}`;
}

function SectionItemSeparator({ leadingItem, section }: { leadingItem: Item; section: DemoSection }) {
  return (
    <View testID={`list-section-item-separator-${section.key}-${leadingItem.id}`} style={localStyles.itemSeparator} />
  );
}

function SectionSeparator({ section }: { section: DemoSection }) {
  return <View testID={`list-section-separator-${section.key}`} style={localStyles.sectionSeparator} />;
}

export default function ListDemos() {
  const flatRef = useRef<ListHandle>(null);
  const [requestedIndex, setRequestedIndex] = useState<number | null>(null);
  const [requestError, setRequestError] = useState(false);
  const [flatScroll, setFlatScroll] = useState<{ count: number; y: number } | null>(null);
  const [end, setEnd] = useState<{ count: number; distance: number } | null>(null);
  const [visible, setVisible] = useState('尚未收到回调');
  const visibleRef = useRef('尚未收到回调');
  const [empty, setEmpty] = useState(true);
  const horizontalScroll = useScrollOffset('x');
  const columnScroll = useScrollOffset('y');
  const sectionScroll = useScrollOffset('y');
  const virtualScroll = useScrollOffset('y');
  const virtualSectionScroll = useScrollOffset('y');

  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
    const indexes = viewableItems.map((entry) => entry.index).filter((index): index is number => index !== null);
    const next = indexes.length ? indexes.join(', ') : '无';
    if (visibleRef.current !== next) {
      visibleRef.current = next;
      setVisible(next);
    }
  }, []);

  const scrollFlat = (index: number) => {
    if (!flatRef.current) {
      setRequestError(true);
      return;
    }
    setRequestError(false);
    setRequestedIndex(index);
    flatRef.current.scrollToIndex({ index, animated: false });
  };

  return (
    <View style={styles.stack} testID="list-demos">
      <View testID="list-case-flat">
        <Case
          title="FlatList 窗口与滚动"
          badge="120 项"
          description="预期：在固定高度窗口内滚动；跳转到索引 30 或开头，继续滚到底部可观察末端回调。"
        >
          <View style={styles.row}>
            <Action
              id="list-scroll-to-start"
              label="跳转开头"
              secondary={requestedIndex !== 0}
              onPress={() => scrollFlat(0)}
            />
            <Action
              id="list-scroll-to-30"
              label="跳转索引 30"
              secondary={requestedIndex !== 30}
              onPress={() => scrollFlat(30)}
            />
          </View>
          <FlatList
            ref={flatRef}
            testID="list-flat"
            style={localStyles.flatViewport}
            data={flatItems}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View testID={`list-flat-item-${item.id}`} style={localStyles.flatItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            getItemLayout={(_, index) => ({ length: FLAT_HEIGHT, offset: FLAT_HEIGHT * index, index })}
            initialNumToRender={8}
            windowSize={3}
            maxToRenderPerBatch={8}
            onScroll={(event) =>
              setFlatScroll((previous) => ({ count: (previous?.count ?? 0) + 1, y: event.nativeEvent.contentOffset.y }))
            }
            onEndReachedThreshold={0.5}
            onEndReached={({ distanceFromEnd }) =>
              setEnd((previous) => ({ count: (previous?.count ?? 0) + 1, distance: distanceFromEnd }))
            }
            viewabilityConfig={viewabilityConfig}
            onViewableItemsChanged={onViewableItemsChanged}
          />
          <Result id="list-flat-result">{`最近跳转请求：${requestError ? 'ref 不可用，未发出请求' : requestedIndex === null ? '无' : `索引 ${requestedIndex}`}\nonScroll：${flatScroll ? `${flatScroll.count} 次，y=${flatScroll.y.toFixed(1)}` : '尚未收到'}\nonEndReached：${end ? `${end.count} 次，distance=${end.distance.toFixed(1)}` : '尚未收到'}\n可见索引：${visible}`}</Result>
          <Note>
            按钮高亮互斥，表示最近的请求而非滚动成功；可重复点击。可见项和末端距离由当前环境的布局与事件计算，初始测量前可能使用估算。相同内容长度的末端回调通常只触发一次。
          </Note>
          <Note>
            本实现不支持 inverted；minimumViewTime 和 waitForInteraction 被忽略，scrollEventThrottle 不生效。单个
            onViewableItemsChanged 可能重复通知，此处只显示最近的可见索引；显示结果不是其他平台的真机结论。
          </Note>
        </Case>
      </View>

      <View testID="list-case-empty">
        <Case
          title="FlatList 空状态"
          description="预期：空数组显示 ListEmptyComponent；添加数据后显示条目，清空后再次显示空状态。"
        >
          <Action
            id="list-empty-toggle"
            label={empty ? '添加一项' : '清空列表'}
            onPress={() => setEmpty((value) => !value)}
          />
          <FlatList
            testID="list-empty"
            style={localStyles.smallViewport}
            data={empty ? emptyItems : filledItems}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View testID={`list-empty-item-${item.id}`} style={localStyles.simpleItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            ListEmptyComponent={
              <Text testID="list-empty-placeholder" style={localStyles.emptyText}>
                列表为空
              </Text>
            }
          />
          <Result id="list-empty-result">{`当前数据：${empty ? 0 : 1} 项`}</Result>
        </Case>
      </View>

      <View testID="list-case-horizontal">
        <Case title="FlatList 横向" description="预期：在独立窗口左右滚动，条目横向排列，onScroll 的 x 偏移变化。">
          <FlatList
            testID="list-horizontal"
            style={localStyles.horizontalViewport}
            horizontal
            data={horizontalItems}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View testID={`list-horizontal-item-${item.id}`} style={localStyles.horizontalItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            getItemLayout={(_, index) => ({ length: 104, offset: 104 * index, index })}
            initialNumToRender={6}
            windowSize={3}
            onScroll={horizontalScroll.onScroll}
          />
          <Result id="list-horizontal-result">{offsetLabel(horizontalScroll.offset)}</Result>
        </Case>
      </View>

      <View testID="list-case-columns">
        <Case title="FlatList 多列" description="预期：24 项按三列排列，纵向滚动可看到后续行。">
          <FlatList
            testID="list-columns"
            style={localStyles.mediumViewport}
            data={columnItems}
            numColumns={3}
            columnWrapperStyle={localStyles.columns}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View testID={`list-columns-item-${item.id}`} style={localStyles.columnItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            getItemLayout={(_, index) => ({ length: 52, offset: Math.floor(index / 3) * 52, index })}
            initialNumToRender={4}
            windowSize={3}
            onScroll={columnScroll.onScroll}
          />
          <Result id="list-columns-result">{offsetLabel(columnScroll.offset)}</Result>
        </Case>
      </View>

      <View testID="list-case-section">
        <Case
          title="SectionList 分组"
          description="预期：滚动依次看到列表头尾、每组头尾、组内分隔线以及两组之间的分隔线。"
        >
          <SectionList<Item, DemoSection>
            testID="list-section"
            style={localStyles.sectionViewport}
            sections={sections}
            keyExtractor={(item) => item.id}
            ListHeaderComponent={
              <Text testID="list-section-list-header" style={localStyles.listEdge}>
                列表头
              </Text>
            }
            ListFooterComponent={
              <Text testID="list-section-list-footer" style={localStyles.listEdge}>
                列表尾
              </Text>
            }
            renderSectionHeader={({ section }) => (
              <Text testID={`list-section-header-${section.key}`} style={localStyles.sectionHeader}>
                {section.title} · 组头
              </Text>
            )}
            renderSectionFooter={({ section }) => (
              <Text testID={`list-section-footer-${section.key}`} style={localStyles.sectionFooter}>
                {section.title} · 组尾
              </Text>
            )}
            renderItem={({ item }) => (
              <View testID={`list-section-item-${item.id}`} style={localStyles.simpleItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            ItemSeparatorComponent={SectionItemSeparator}
            SectionSeparatorComponent={SectionSeparator}
            onScroll={sectionScroll.onScroll}
          />
          <Result id="list-section-result">{offsetLabel(sectionScroll.offset)}</Result>
          <Note>不等高的组头、组尾和分隔线依赖测量与估算，滚动时可能出现位置抖动。</Note>
        </Case>
      </View>

      <View testID="list-case-virtual">
        <Case
          title="VirtualizedList 自定义数据"
          description="预期：通过 getItem / getItemCount 从对象读取 20 项，纵向滚动查看后续项目。"
        >
          <VirtualizedList
            testID="list-virtual"
            style={localStyles.mediumViewport}
            data={virtualData}
            getItem={(data, index) => data.items[index]}
            getItemCount={(data) => data.items.length}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View testID={`list-virtual-item-${item.id}`} style={localStyles.virtualItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            getItemLayout={(_, index) => ({ length: 44, offset: 44 * index, index })}
            initialNumToRender={5}
            windowSize={3}
            onScroll={virtualScroll.onScroll}
          />
          <Result id="list-virtual-result">{offsetLabel(virtualScroll.offset)}</Result>
        </Case>
      </View>

      <View testID="list-case-virtual-section">
        <Case title="VirtualizedSectionList 分组" description="预期：在独立窗口中滚动，看到两组标题和对应条目。">
          <VirtualizedSectionList<Item, DemoSection>
            testID="list-virtual-section"
            style={localStyles.mediumViewport}
            sections={sections}
            keyExtractor={(item) => item.id}
            renderSectionHeader={({ section }) => (
              <Text testID={`list-virtual-section-header-${section.key}`} style={localStyles.sectionHeader}>
                {section.title}
              </Text>
            )}
            renderItem={({ item }) => (
              <View testID={`list-virtual-section-item-${item.id}`} style={localStyles.virtualItem}>
                <Text style={styles.label}>{item.label}</Text>
              </View>
            )}
            onScroll={virtualSectionScroll.onScroll}
          />
          <Result id="list-virtual-section-result">{offsetLabel(virtualSectionScroll.offset)}</Result>
          <Note>当前实现将 VirtualizedSectionList 直接映射到 SectionList，不代表完整的原生 RN 行为。</Note>
        </Case>
      </View>
    </View>
  );
}

const localStyles = StyleSheet.create({
  flatViewport: { height: 192, flexGrow: 0, flexShrink: 0, backgroundColor: colors.background },
  smallViewport: { height: 80, flexGrow: 0, flexShrink: 0, backgroundColor: colors.background },
  mediumViewport: { height: 156, flexGrow: 0, flexShrink: 0, backgroundColor: colors.background },
  sectionViewport: { height: 192, flexGrow: 0, flexShrink: 0, backgroundColor: colors.background },
  horizontalViewport: {
    width: '100%',
    maxWidth: 340,
    height: 80,
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: colors.background,
  },
  flatItem: {
    height: FLAT_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  simpleItem: { height: 40, justifyContent: 'center', paddingHorizontal: 12 },
  emptyText: { padding: 12, color: colors.muted },
  horizontalItem: {
    width: 104,
    height: 72,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: colors.line,
  },
  columns: { gap: 6 },
  columnItem: {
    width: 76,
    height: 52,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  listEdge: { padding: 8, color: colors.primary, backgroundColor: colors.primaryLight },
  sectionHeader: { padding: 8, color: colors.ink, fontWeight: '700', backgroundColor: colors.primaryLight },
  sectionFooter: { padding: 8, color: colors.muted, backgroundColor: colors.surface },
  itemSeparator: { height: 2, backgroundColor: colors.line },
  sectionSeparator: { height: 8, backgroundColor: colors.primaryLight },
  virtualItem: {
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
});
