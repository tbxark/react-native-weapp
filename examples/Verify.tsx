import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { parse, useLinkingURL } from 'expo-linking';
import DateTimePicker from '@react-native-community/datetimepicker';

const Nest = ({ depth, children }: { depth: number; children: ReactNode }) =>
  depth === 0 ? (
    <>{children}</>
  ) : (
    <View>
      <Nest depth={depth - 1}>{children}</Nest>
    </View>
  );

const rows = Array.from({ length: 2000 }, (_, index) => ({ id: String(index) }));

function Row({ id, mounted }: { id: string; mounted: Set<string> }) {
  useEffect(() => {
    mounted.add(id);
    return () => {
      mounted.delete(id);
    };
  }, [id, mounted]);
  return (
    <View style={styles.row}>
      <Text>{`row ${id}`}</Text>
    </View>
  );
}

export default function Verify() {
  const [deep, setDeep] = useState(0);
  const [inner, setInner] = useState(0);
  const [outer, setOuter] = useState(0);
  const [layout, setLayout] = useState('none');
  const [deepLayout, setDeepLayout] = useState('none');
  const [ends, setEnds] = useState(0);
  const [viewable, setViewable] = useState('none');
  const [mountedCount, setMountedCount] = useState(0);
  const [anim, setAnim] = useState('0');
  const [date, setDate] = useState(() => new Date(2025, 4, 10));
  const [dateEvent, setDateEvent] = useState('waiting');
  const entryURL = useLinkingURL();
  const entryLabel = entryURL ? parse(entryURL).queryParams?.label : undefined;
  const mounted = useRef(new Set<string>()).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const id = opacity.addListener(({ value }) => setAnim(value.toFixed(1)));
    Animated.timing(opacity, { toValue: 1, duration: 400, useNativeDriver: false }).start();
    const timer = setInterval(() => setMountedCount(mounted.size), 200);
    return () => {
      opacity.removeListener(id);
      clearInterval(timer);
    };
  }, [opacity, mounted]);

  return (
    <ScrollView style={{ flex: 1 }} testID="root-scroll">
      <Text testID="status-entry">{`entry:${entryURL ?? 'none'} label:${entryLabel ?? 'none'}`}</Text>
      <DateTimePicker
        testID="verify-date"
        value={date}
        mode="date"
        style={styles.button}
        minimumDate={new Date(2024, 0, 1)}
        maximumDate={new Date(2026, 11, 31)}
        onValueChange={(_, next) => {
          setDate(next);
          setDateEvent(`selected:${next.getFullYear()}-${next.getMonth() + 1}-${next.getDate()}`);
        }}
        onDismiss={() => setDateEvent('dismissed')}
      />
      <Text testID="status-date">{dateEvent}</Text>
      <Text testID="status-deep">{`deep:${deep}`}</Text>
      <Nest depth={20}>
        <Pressable testID="deep-press" onPress={() => setDeep((n) => n + 1)} style={styles.button}>
          <Text testID="deep-label">{`tap deep (20 levels) x${deep}`}</Text>
        </Pressable>
        <View
          style={{ width: 90, height: 30, backgroundColor: '#cfe' }}
          onLayout={(e) => setDeepLayout(`${e.nativeEvent.layout.width}x${e.nativeEvent.layout.height}`)}
        />
      </Nest>
      <Text testID="status-deep-layout">{`deep-layout:${deepLayout}`}</Text>

      <Text testID="status-press">{`inner:${inner} outer:${outer}`}</Text>
      <Pressable testID="outer-press" onPress={() => setOuter((n) => n + 1)} style={styles.button}>
        <Text testID="plain-child">plain child (outer only)</Text>
        <Pressable testID="inner-press" onPress={() => setInner((n) => n + 1)} style={[styles.button, styles.shadow]}>
          <Text>inner (inner only)</Text>
        </Pressable>
      </Pressable>

      <View
        style={{ width: 120, height: 40, backgroundColor: '#fde' }}
        onLayout={(e) => setLayout(`${e.nativeEvent.layout.width}x${e.nativeEvent.layout.height}`)}
      />
      <Text testID="status-layout">{`layout:${layout}`}</Text>

      <Animated.View style={[styles.box, { opacity }]}>
        <Text>anim</Text>
      </Animated.View>
      <Text testID="status-anim">{`anim:${anim}`}</Text>

      <Text testID="status-list">{`mounted:${mountedCount} ends:${ends} viewable:${viewable}`}</Text>
      <View style={{ height: 300 }}>
        <FlatList
          testID="list"
          data={rows}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <Row id={item.id} mounted={mounted} />}
          onEndReachedThreshold={0.5}
          onEndReached={() => setEnds((n) => n + 1)}
          onViewableItemsChanged={({ viewableItems }) =>
            setViewable(
              viewableItems.length
                ? `${viewableItems[0].index}-${viewableItems[viewableItems.length - 1].index}`
                : 'none',
            )
          }
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  button: { padding: 10, margin: 6, backgroundColor: '#def', borderRadius: 6 },
  shadow: { shadowColor: '#000', shadowOpacity: 0.3, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4 },
  box: { margin: 6, padding: 10, backgroundColor: '#fed' },
  row: { height: 40, justifyContent: 'center', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: '#eee' },
});
