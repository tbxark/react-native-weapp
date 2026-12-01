import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

export default function Page() {
  const [status, setStatus] = useState('');
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Pressable onPress={async () => {
        try {
          await Clipboard.setStringAsync('Expo WeApp PoC');
          setStatus('Copied to clipboard');
        } catch {
          setStatus('Clipboard failed');
        }
      }}><Text>Copy sample text</Text></Pressable>
      <Pressable onPress={async () => {
        try {
          await Location.getCurrentPositionAsync();
          setStatus('Location received');
        } catch {
          setStatus('Location unavailable or permission denied');
        }
      }}><Text>Request foreground location</Text></Pressable>
      <Text>{status}</Text>
    </View>
  );
}
