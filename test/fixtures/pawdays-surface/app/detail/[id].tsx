import { useLocalSearchParams, usePathname } from 'expo-router';
import { Text, View } from 'react-native';

export default function DetailScreen() {
  const params = useLocalSearchParams();
  const pathname = usePathname();
  return (
    <View>
      <Text testID="detail-params">{JSON.stringify(params)}</Text>
      <Text testID="detail-pathname">{pathname}</Text>
    </View>
  );
}
