import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

export default function RootLayout() {
  return <SafeAreaProvider style={{ flex: 1, height: '100%' }}><Stack screenOptions={{ headerShown: false }} /></SafeAreaProvider>;
}