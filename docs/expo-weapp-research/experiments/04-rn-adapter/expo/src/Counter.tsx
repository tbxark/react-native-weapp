import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { readNativeWindow } from './native-window';

export default function Counter() {
  const [count, setCount] = useState(0);
  const [windowWidth, setWindowWidth] = useState<number>();
  const [nativeError, setNativeError] = useState(false);

  function showWindowWidth() {
    try {
      setWindowWidth(readNativeWindow());
      setNativeError(false);
    } catch {
      setNativeError(true);
    }
  }

  return (
    <View style={styles.container}>
      <Text>Count: {count}</Text>
      <Pressable style={styles.button} onPress={() => setCount((value) => value + 1)}>
        <Text>Increment</Text>
      </Pressable>
      <Text>Platform: {Platform.OS}</Text>
      {String(Platform.OS) === 'weapp' && (
        <Pressable style={styles.button} onPress={showWindowWidth}>
          <Text>Read wx.getWindowInfo</Text>
        </Pressable>
      )}
      {windowWidth !== undefined && <Text>Native width: {windowWidth}</Text>}
      {nativeError && <Text>Native window API failed</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    marginVertical: 8,
    padding: 16,
    backgroundColor: '#eeeeee',
    borderRadius: 8,
  },
});
