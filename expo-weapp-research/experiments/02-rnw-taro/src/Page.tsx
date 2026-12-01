import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

// The inline View distinguishes host creation from atomic CSS registration.
export default function Page() {
  const [count, setCount] = useState(0);
  return (
    <View style={styles.container}>
      <Text>Count: {count}</Text>
      <Pressable style={styles.button} onPress={() => setCount((value) => value + 1)}>
        <Text>Increment via RNW Pressable</Text>
      </Pressable>
      <View style={{ padding: 12 }} onClick={() => setCount((value) => value + 1)}>
        <Text>Increment via click</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#eee' },
  button: { marginVertical: 8 },
});
