import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

const periods = { today: '¥2,486', week: '¥16,842' } as const;
const orders = [
  { id: '1', product: '冰美式 ×1' },
  { id: '2', product: '手冲埃塞俄比亚日晒咖啡 ×1' },
  { id: '3', product: '埃塞俄比亚冷萃 ×1' },
];

export default function Dashboard() {
  const [period, setPeriod] = useState<keyof typeof periods>('today');
  const [filtered, setFiltered] = useState(false);
  const visible = filtered ? orders.filter((order) => order.id !== '1') : orders;
  return (
    <ScrollView>
      <Text>北岛咖啡</Text>
      <Text>{periods[period]}</Text>
      <Pressable testID="period-本周" onPress={() => setPeriod('week')}>
        <Text>本周</Text>
      </Pressable>
      <Text>{String(visible.length)}</Text>
      <Text>{`${visible.length} 笔订单`}</Text>
      <Pressable testID="filter-orders" onPress={() => setFiltered((value) => !value)}>
        <Text>筛选订单</Text>
      </Pressable>
      {visible.map((order) => (
        <View key={order.id}>
          <Text>{order.product}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
