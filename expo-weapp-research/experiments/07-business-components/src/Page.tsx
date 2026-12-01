import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { create } from 'zustand';

type Item = { id: number; title: string };
declare const wx: {
  getWindowInfo(): { windowWidth: number };
  request(options: {
    url: string;
    success(response: { statusCode: number; data: unknown }): void;
    fail(error: unknown): void;
  }): void;
};

const useSelection = create<{ selected: number; select(id: number): void }>((set) => ({
  selected: 0,
  select: (id) => set({ selected: id }),
}));
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const initialItems = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, title: `Item ${index + 1}` }));

function requestItems(): Promise<Item[]> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: 'https://jsonplaceholder.typicode.com/posts',
      success({ statusCode, data }) {
        if (statusCode !== 200 || !Array.isArray(data)) {
          reject(new Error(`Unexpected response (${statusCode})`));
          return;
        }
        resolve(data);
      },
      fail: reject,
    });
  });
}

function FormAndList() {
  const [filter, setFilter] = useState('');
  const [width, setWidth] = useState<number>();
  const selected = useSelection((state) => state.selected);
  const select = useSelection((state) => state.select);
  const items = useQuery({ queryKey: ['items'], queryFn: requestItems, enabled: false });
  return (
    <View style={{ padding: 16, gap: 8 }}>
      <TextInput value={filter} onChangeText={setFilter} placeholder="Filter items" style={{ height: 40 }} />
      <Image source={{ uri: 'https://picsum.photos/id/10/160/90' }} style={{ width: 160, height: 90 }} />
      <Pressable onPress={() => { void items.refetch(); }}><Text>Fetch items</Text></Pressable>
      <Pressable onPress={() => setWidth(wx.getWindowInfo().windowWidth)}><Text>Read window width</Text></Pressable>
      {width !== undefined && <Text>Width {width}</Text>}
      {items.isFetching && <Text>Loading…</Text>}
      {items.isError && <Text>Request failed</Text>}
      <Text>Selected {selected || 'none'}</Text>
      <ScrollView style={{ height: 200 }}>
        {(items.data ?? initialItems).filter((item) => item.title.toLowerCase().includes(filter.toLowerCase()))
          .map((item) => (
            <Pressable key={item.id} style={{ padding: 8 }} onPress={() => select(item.id)}>
              <Text>{item.title}</Text>
            </Pressable>
          ))}
      </ScrollView>
    </View>
  );
}

export default function Page() {
  return <QueryClientProvider client={client}><FormAndList /></QueryClientProvider>;
}
