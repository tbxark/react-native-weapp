import { Tabs } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

function SurfaceTabBar({ state, descriptors, emitter, navigateToTab, insets }) {
  return (
    <View testID="surface-tabbar" style={{ flexDirection: 'row', paddingBottom: insets.bottom }}>
      {state.routes.map((route, index) => (
        <Pressable
          key={route.key}
          testID={`tab-${route.name}`}
          onPress={() => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (state.index !== index && !event.defaultPrevented) navigateToTab(route.key);
          }}
        >
          <Text>{descriptors[route.key]?.options?.title ?? route.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <SurfaceTabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'SurfaceHome' }} />
      <Tabs.Screen name="more" options={{ title: 'SurfaceMore' }} />
    </Tabs>
  );
}
