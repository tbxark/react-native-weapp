import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import rows from './rows';

declare const globalThis: {
  expoWeappBenchmark?: { begin(action: 'increment' | 'show-list'): void };
};

export default function BenchmarkPage() {
  const [count, setCount] = useState(0);
  const [showList, setShowList] = useState(false);
  return (
    <View>
      <Text>Count: {count}</Text>
      <Pressable onPress={() => {
        globalThis.expoWeappBenchmark?.begin('increment');
        setCount((value) => value + 1);
      }}><Text>Increment</Text></Pressable>
      <Pressable onPress={() => {
        if (showList) return;
        globalThis.expoWeappBenchmark?.begin('show-list');
        setShowList(true);
      }}><Text>Show 100 rows</Text></Pressable>
      <View>
        {showList && rows.map((row: string) => <View key={row}><Text>{row}</Text></View>)}
      </View>
    </View>
  );
}
