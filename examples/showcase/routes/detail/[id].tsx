import { router, useIsFocused, useLocalSearchParams, usePathname } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { Action, Case, Note, Result, colors, styles } from '../../Kit';
import { AppHeader } from '../../Showcase';

export default function ShowcaseDetail() {
  const params = useLocalSearchParams();
  const pathname = usePathname();
  const focused = useIsFocused();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppHeader title="路由详情" subtitle="动态参数与页面返回" back />
      <ScrollView testID="route-detail-scroll" style={{ flex: 1 }} contentContainerStyle={{ padding: 18, gap: 14 }}>
        <Case title="动态参数与路径" description="预期：id 为 42，source 为 showcase；返回后首页状态应保留。">
          <Result id="route-detail-result">{`id=${String(params.id ?? '')} · source=${String(params.source ?? '')} · pathname=${pathname} · focus=${focused}`}</Result>
          <Action
            id="route-back"
            label="返回 Showcase"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          />
          <Note>Web 预览使用 hash 路由；小程序使用原生页面栈。</Note>
        </Case>
      </ScrollView>
    </View>
  );
}
