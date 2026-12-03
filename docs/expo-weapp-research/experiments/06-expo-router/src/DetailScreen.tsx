import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useLayout } from './Layout';

export default function DetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const layout = useLayout();
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Text>Product {id} · Layout count {layout.visits}</Text>
      <Pressable onPress={() => router.back()}><Text>Back</Text></Pressable>
    </View>
  );
}
