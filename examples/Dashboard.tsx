import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

const palette = {
  backdrop: '#eeeae1',
  paper: '#fffcf6',
  ink: '#1f2823',
  muted: '#54635a',
  line: '#dedfd3',
  dark: '#233c30',
  accent: '#f6d47c',
  green: '#28503e',
};

const periods = {
  今天: {
    revenue: '¥2,486',
    delta: '+12.8%',
    measures: ['86', '¥28.91', '32', '7 分钟'],
    bars: [26, 39, 33, 56, 47, 68, 51, 79, 65, 87, 72, 58],
    axis: ['09:00', '12:00', '15:00', '18:00'],
  },
  本周: {
    revenue: '¥16,842',
    delta: '+8.4%',
    measures: ['561', '¥30.02', '184', '8 分钟'],
    bars: [39, 61, 58, 82, 70, 96, 77],
    axis: ['周一', '周三', '周五', '周日'],
  },
} as const;

const labels = ['完成订单', '平均客单', '回头客', '平均出杯'];
const orders = [
  { id: '086', product: '燕麦拿铁 ×2 · 海盐可颂 ×1', time: '15:42', total: '¥78.00', done: false },
  { id: '085', product: '冰美式 ×1', time: '15:38', total: '¥22.00', done: true },
  {
    id: '084',
    product: '手冲埃塞俄比亚日晒咖啡 ×1 · 伯爵茶巴斯克蛋糕 ×1',
    time: '15:32',
    total: '¥64.00',
    done: false,
  },
  { id: '083', product: '柚子冷萃 ×2', time: '15:25', total: '¥56.00', done: true },
  { id: '082', product: '牛奶咖啡 ×1 · 肉桂卷 ×1', time: '15:19', total: '¥45.00', done: true },
  { id: '081', product: '小杯馥芮白 ×1', time: '15:10', total: '¥26.00', done: true },
];

export default function LayoutLab() {
  const [period, setPeriod] = useState<keyof typeof periods>('今天');
  const [pending, setPending] = useState(false);
  const data = periods[period];
  const visibleOrders = pending ? orders.filter((order) => !order.done) : orders;

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.scroll}>
        <View style={styles.content}>
          <View style={styles.header}>
            <View style={styles.identity}>
              <View style={styles.logo}>
                <Text style={styles.logoText}>N</Text>
              </View>
              <View>
                <Text style={styles.store}>北岛咖啡</Text>
                <Text style={styles.caption}>滨江店 · 门店运营</Text>
              </View>
            </View>
            <View style={styles.open}>
              <View style={styles.dot} />
              <Text style={styles.openText}>营业中</Text>
            </View>
          </View>

          <View style={styles.heading}>
            <View>
              <Text style={styles.caption}>12 月 1 日 · 周二</Text>
              <Text style={styles.title}>经营概览</Text>
            </View>
            <View style={styles.switcher}>
              {(['今天', '本周'] as const).map((item) => (
                <Pressable
                  key={item}
                  testID={`period-${item}`}
                  onPress={() => setPeriod(item)}
                  style={[styles.switchButton, item === period && styles.switchActive]}
                >
                  <Text style={[styles.switchLabel, item === period && styles.switchLabelActive]}>{item}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.hero}>
            <View style={styles.heroRing} />
            <View style={styles.heroRingInner} />
            <View style={styles.heroTop}>
              <Text style={styles.heroLabel}>{period}营业额</Text>
              <Text style={styles.growth}>{data.delta}</Text>
            </View>
            <Text style={styles.revenue}>{data.revenue}</Text>
            <View style={styles.chart}>
              {data.bars.map((height, index) => (
                <View
                  key={index}
                  style={[styles.bar, { height }, index === data.bars.length - 3 && styles.barActive]}
                />
              ))}
            </View>
            <View style={styles.axis}>
              {data.axis.map((tick) => (
                <Text key={tick} style={styles.axisLabel}>
                  {tick}
                </Text>
              ))}
            </View>
          </View>

          <View style={styles.grid}>
            {labels.map((label, index) => (
              <View key={label} style={styles.metric}>
                <Text style={styles.metricLabel}>{label}</Text>
                <Text style={styles.metricValue}>{data.measures[index]}</Text>
              </View>
            ))}
          </View>

          <View style={styles.orders}>
            <View style={styles.orderHeading}>
              <View>
                <Text style={styles.sectionTitle}>最近订单</Text>
                <Text style={styles.caption}>{visibleOrders.length} 笔订单</Text>
              </View>
              <Pressable testID="filter-orders" onPress={() => setPending((value) => !value)} style={styles.filter}>
                <Text style={styles.filterText}>{pending ? '查看全部' : '仅看备餐中'}</Text>
              </Pressable>
            </View>
            {visibleOrders.map((order) => (
              <View key={order.id} style={styles.order}>
                <View style={styles.orderNumber}>
                  <Text style={styles.orderNumberText}>{order.id}</Text>
                </View>
                <View style={styles.orderDescription}>
                  <Text style={styles.product}>{order.product}</Text>
                  <Text style={styles.caption}>
                    {order.time} · {order.done ? '已完成' : '备餐中'}
                  </Text>
                </View>
                <Text style={styles.total}>{order.total}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { width: '100%', height: '100%', backgroundColor: palette.backdrop },
  scroll: { height: '100%' },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 36,
    boxSizing: 'border-box',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 19,
    borderBottomWidth: 1,
    borderBottomColor: palette.line,
    borderStyle: 'solid',
  },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.dark,
  },
  logoText: { fontSize: 21, fontWeight: '700', color: palette.accent },
  store: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: palette.ink },
  caption: { fontSize: 11, lineHeight: 16, color: palette.muted },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#e0e8d8',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 16,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#467554' },
  openText: { fontSize: 11, color: palette.green, fontWeight: '600' },
  heading: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: 19,
    marginBottom: 12,
  },
  title: { fontSize: 27, lineHeight: 36, fontWeight: '700', color: palette.ink },
  switcher: { flexDirection: 'row', backgroundColor: '#e1e1d6', padding: 3, borderRadius: 11 },
  switchButton: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  switchActive: { backgroundColor: palette.dark },
  switchLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: palette.muted },
  switchLabelActive: { color: palette.paper },
  hero: { backgroundColor: palette.dark, borderRadius: 20, padding: 18, overflow: 'hidden' },
  heroRing: {
    position: 'absolute',
    right: -45,
    top: -86,
    width: 225,
    height: 225,
    borderRadius: 113,
    borderWidth: 1,
    borderColor: '#58705b',
    borderStyle: 'solid',
  },
  heroRingInner: {
    position: 'absolute',
    right: -18,
    top: -59,
    width: 172,
    height: 172,
    borderRadius: 86,
    borderWidth: 1,
    borderColor: '#58705b',
    borderStyle: 'solid',
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: { fontSize: 13, color: '#d0e0cf' },
  growth: {
    fontSize: 12,
    lineHeight: 19,
    fontWeight: '700',
    color: palette.accent,
    backgroundColor: '#405944',
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  revenue: { fontSize: 37, lineHeight: 50, fontWeight: '700', letterSpacing: -1, color: palette.paper },
  chart: {
    height: 102,
    marginTop: 3,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#607760',
    borderStyle: 'solid',
  },
  bar: { flex: 1, backgroundColor: '#78947a', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barActive: { backgroundColor: palette.accent },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 7 },
  axisLabel: { fontSize: 10, color: '#d0e0cf' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, marginVertical: 12 },
  metric: {
    width: '48.7%',
    minHeight: 67,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: palette.line,
    borderStyle: 'solid',
    borderRadius: 12,
    backgroundColor: palette.paper,
    boxSizing: 'border-box',
  },
  metricLabel: { fontSize: 11, lineHeight: 16, color: palette.muted },
  metricValue: { fontSize: 20, lineHeight: 27, fontWeight: '700', color: palette.ink },
  orders: {
    backgroundColor: palette.paper,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.line,
    borderStyle: 'solid',
    paddingHorizontal: 13,
  },
  orderHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12 },
  sectionTitle: { fontSize: 17, lineHeight: 24, fontWeight: '700', color: palette.ink },
  filter: { backgroundColor: '#e8e9dd', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 7 },
  filterText: { color: palette.green, fontSize: 11, fontWeight: '600' },
  order: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: palette.line,
    borderStyle: 'solid',
  },
  orderNumber: {
    width: 33,
    height: 33,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#edeee5',
    borderRadius: 8,
  },
  orderNumberText: { fontSize: 11, fontWeight: '700', color: palette.green },
  orderDescription: { flex: 1, minWidth: 0 },
  product: { fontSize: 12, lineHeight: 17, color: palette.ink, fontWeight: '600' },
  total: { fontSize: 12, fontWeight: '700', color: palette.ink },
});
