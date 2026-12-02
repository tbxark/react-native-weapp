import { createRef } from 'react';
import { Animated, FlatList, Linking, ScrollView, Text, View, type ListHandle, type ScrollViewHandle } from 'react-native-weapp';
import { mountDom } from 'react-native-weapp/web';

const listRef = createRef<ListHandle>();
const scrollRef = createRef<ScrollViewHandle>();
const rows = [{ title: 'First' }];
const list = <FlatList ref={listRef} data={rows} renderItem={({ item }) => <Text>{item.title}</Text>} />;
const scrollView = <ScrollView ref={scrollRef}>{list}</ScrollView>;

listRef.current?.scrollToIndex({ index: 0 });
listRef.current?.scrollToItem({ item: rows[0], viewPosition: 0.5, viewOffset: 10 });
scrollRef.current?.scrollTo({ y: 10 });
mountDom(scrollView, document.createElement('div')).unmount();
Linking.addEventListener('url', ({ url }) => url.startsWith('/')).remove();

// @ts-expect-error ScrollView and FlatList expose different imperative methods.
<FlatList ref={scrollRef} data={rows} />;

const opacity = new Animated.Value(0);
const translation = opacity.interpolate({ inputRange: [0, 1], outputRange: [0, 100] });
const clamped = Animated.diffClamp(translation, 0, 48);
clamped.addListener(({ value }) => value.toFixed(2));
Animated.event([null, { dx: opacity }] as const)(null, { dx: 5 });
opacity.addListener(({ value }) => value.toFixed(2));
Animated.timing(opacity, { toValue: 1, useNativeDriver: false }).start();
<Animated.View style={[false, { opacity, transform: [{ translateX: translation }] }]} />;
<Animated.ScrollView ref={scrollRef} style={{ opacity }} />;
const AnimatedView = Animated.createAnimatedComponent(View);
<AnimatedView testID="animated" style={{ opacity }} />;

// @ts-expect-error Plain views take resolved style values.
<View style={{ opacity }} />;
