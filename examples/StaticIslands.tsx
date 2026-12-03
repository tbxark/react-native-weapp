import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

declare const __RNW_STATIC_PROBE_METRICS__: boolean;

if (typeof __RNW_STATIC_PROBE_METRICS__ !== 'undefined' && __RNW_STATIC_PROBE_METRICS__ && typeof wx !== 'undefined') {
  const records: Record<string, unknown>[] = [];
  wx.__rnWeappMetricRecords = records;
  wx.__rnWeappMetrics = (record: Record<string, unknown>) => {
    if (records.length < 10000) records.push(record);
  };
}

const values = ['静态岛文本', null, ['动态', '子节点'], 2026];

export default function StaticIslands() {
  const [index, setIndex] = useState(0);
  const [wide, setWide] = useState(false);
  const [layout, setLayout] = useState('等待测量');
  const [presses, setPresses] = useState(0);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 14 }}>
      <Text style={{ fontSize: 22, fontWeight: '700' }}>静态岛验证</Text>
      <Text>切换文本和宽度，检查显示、回退及恢复是否正常。</Text>
      <View
        testID="island-container"
        style={{ alignSelf: 'flex-start' }}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setLayout(`${Math.round(width)} × ${Math.round(height)}`);
        }}
      >
        <View style={{ width: wide ? 220 : 140, padding: 12, backgroundColor: '#dceaff' }}>
          <Text>{values[index]}</Text>
        </View>
      </View>
      <Text testID="island-state">{`状态 ${index + 1}/4；布局 ${layout}`}</Text>
      <Pressable
        testID="island-next"
        onPress={() => setIndex((current) => (current + 1) % values.length)}
        style={{ padding: 12, backgroundColor: '#e7e7e7' }}
      >
        <Text>切换文本</Text>
      </Pressable>
      <Pressable
        testID="island-resize"
        onPress={() => setWide((current) => !current)}
        style={{ padding: 12, backgroundColor: '#e7e7e7' }}
      >
        <Text>切换宽度</Text>
      </Pressable>
      <Pressable
        testID="island-press"
        onPress={() => setPresses((current) => current + 1)}
        style={{ padding: 12, backgroundColor: '#e7e7e7' }}
      >
        <Text>{`点击计数：${presses}`}</Text>
      </Pressable>
      <Pressable
        testID="open-verify"
        onPress={() => wx.navigateTo({ url: '/pages/verify/index' })}
        style={{ padding: 12, backgroundColor: '#e7e7e7' }}
      >
        <Text>打开列表与深层视图验证</Text>
      </Pressable>
    </ScrollView>
  );
}
