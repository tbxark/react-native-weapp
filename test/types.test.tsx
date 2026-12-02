import { createRef } from 'react';
import { FlatList, ScrollView, Text, type ListHandle, type ScrollViewHandle } from 'react-native-weapp';
import { mountDom } from 'react-native-weapp/web';

const listRef = createRef<ListHandle>();
const scrollRef = createRef<ScrollViewHandle>();
const rows = [{ title: 'First' }];
const list = <FlatList ref={listRef} data={rows} renderItem={({ item }) => <Text>{item.title}</Text>} />;
const scrollView = <ScrollView ref={scrollRef}>{list}</ScrollView>;

listRef.current?.scrollToIndex({ index: 0 });
scrollRef.current?.scrollTo({ y: 10 });
mountDom(scrollView, document.createElement('div')).unmount();

// @ts-expect-error ScrollView and FlatList expose different imperative methods.
<FlatList ref={scrollRef} data={rows} />;
