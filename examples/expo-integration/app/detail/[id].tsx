import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, Text } from 'react-native';
import { Action, Section, styles } from '../../components';

export default function Detail() {
  const { id, count } = useLocalSearchParams();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>详情</Text>
      <Section title="路由参数">
        <Text
          testID="detail-params"
          style={styles.text}
        >{`id: ${String(id ?? '')} · count: ${String(count ?? '')}`}</Text>
        <Action
          testID="back"
          label="返回首页"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </Section>
    </ScrollView>
  );
}
