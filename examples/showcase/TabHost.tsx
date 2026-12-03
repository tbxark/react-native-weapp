import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabs } from './catalog';
import { colors } from './Kit';
import { ShowcaseTab } from './Showcase';

// Tab screens render inside one WeChat page. Navigating between tab pages
// creates a new page on first visit, which shows a blank frame for the whole load.
// The module value restores the tab when the web preview remounts the route.
let lastTab = 'index';

export default function TabHost() {
  const [active, setActive] = useState(lastTab);
  const select = (id: string) => {
    lastTab = id;
    setActive(id);
  };
  const insets = useSafeAreaInsets();
  return (
    <View style={host.root}>
      <View style={host.content}>
        <ShowcaseTab tabId={active} />
      </View>
      <View style={[bar.container, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <View style={bar.row}>
          {tabs.map((item) => {
            const focused = active === item.route;
            return (
              <Pressable
                key={item.route}
                testID={`tab-${item.route}`}
                onPress={() => {
                  if (!focused) select(item.route);
                }}
                style={bar.item}
              >
                <View style={[bar.glyph, focused && bar.glyphActive]}>
                  <Text style={[bar.glyphText, focused && bar.glyphTextActive]}>{item.glyph}</Text>
                </View>
                <Text style={[bar.label, focused && bar.labelActive]}>{item.title}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const host = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1 },
});

const bar = StyleSheet.create({
  container: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 7 },
  row: { flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, alignItems: 'center', gap: 3, minHeight: 48, justifyContent: 'center' },
  glyph: {
    width: 25,
    height: 25,
    borderRadius: 13,
    backgroundColor: '#eef3fa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphActive: { backgroundColor: colors.primary },
  glyphText: { color: colors.muted, fontSize: 10, fontWeight: '800' },
  glyphTextActive: { color: '#fff' },
  label: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  labelActive: { color: colors.primary },
});
