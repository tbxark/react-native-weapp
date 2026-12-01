import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useLayout } from './Layout';

export default function HomeScreen() {
  const router = useRouter();
  const layout = useLayout();
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Text>Home · Layout count {layout.visits}</Text>
      <Pressable onPress={() => layout.increment()}><Text>Increment layout count</Text></Pressable>
      <Pressable onPress={() => router.push({ pathname: '/product/[id]', params: { id: 'sku / 42' } })}>
        <Text>Open product</Text>
      </Pressable>
    </View>
  );
}
