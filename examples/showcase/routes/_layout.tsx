import { Stack } from 'expo-router';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

export default function RootLayout() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics} style={{ flex: 1, height: '100%' }}>
      <Stack screenOptions={{ headerShown: false }} />
    </SafeAreaProvider>
  );
}
