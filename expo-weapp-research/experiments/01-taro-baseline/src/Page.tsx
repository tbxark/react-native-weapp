import { Text, View } from '@tarojs/components';
import { useState } from 'react';

export default function Page() {
  const [count, setCount] = useState(0);
  return (
    <View style={{ padding: '16px' }}>
      <Text>Count: {count}</Text>
      <View onClick={() => setCount((value) => value + 1)}><Text>Increment</Text></View>
    </View>
  );
}
