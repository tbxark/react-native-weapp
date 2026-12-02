import { Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabs } from '../../catalog';
import { colors } from '../../Kit';

function TabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  const active = state.routes[state.index]?.name;
  return <View style={[bar.container, { paddingBottom: Math.max(insets.bottom, 8) }]}>
    <View style={bar.row}>{state.routes.map((route: { name: string }) => {
      const item = tabs.find((entry) => entry.route === route.name);
      if (!item) return null;
      const focused = active === route.name;
      return <Pressable key={route.name} testID={`tab-${route.name}`} onPress={() => { if (!focused) navigation.navigate(route.name); }} style={bar.item}>
        <View style={[bar.glyph, focused && bar.glyphActive]}><Text style={[bar.glyphText, focused && bar.glyphTextActive]}>{item.glyph}</Text></View>
        <Text style={[bar.label, focused && bar.labelActive]}>{item.title}</Text>
      </Pressable>;
    })}</View>
  </View>;
}

export default function TabsLayout() {
  return <Tabs screenOptions={{ headerShown: false }} tabBar={(props: any) => <TabBar {...props} />}>
    {tabs.map((item) => <Tabs.Screen key={item.route} name={item.route} options={{ title: item.title }} />)}
  </Tabs>;
}

const bar = StyleSheet.create({
  container: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 7 },
  row: { flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, alignItems: 'center', gap: 3, minHeight: 48, justifyContent: 'center' },
  glyph: { width: 25, height: 25, borderRadius: 13, backgroundColor: '#eef3fa', alignItems: 'center', justifyContent: 'center' },
  glyphActive: { backgroundColor: colors.primary },
  glyphText: { color: colors.muted, fontSize: 10, fontWeight: '800' },
  glyphTextActive: { color: '#fff' },
  label: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  labelActive: { color: colors.primary },
});