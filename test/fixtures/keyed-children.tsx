import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native-weapp';

const initialRows = Array.from({ length: 64 }, (_, index) => index);

function StatefulRow({ prefix }: { prefix: string }) {
  const [count, setCount] = useState(0);
  return (
    <View testID={`${prefix}-row-0`}>
      <Pressable testID={`${prefix}-increment`} onPress={() => setCount((value) => value + 1)}>
        <Text testID={`${prefix}-count`}>{count}</Text>
      </Pressable>
      <TextInput testID={`${prefix}-input`} defaultValue="original" />
    </View>
  );
}

function rows(prefix: string, items: number[]) {
  return items.map((item) =>
    item === 0 ? (
      <StatefulRow key={item} prefix={prefix} />
    ) : (
      <Text key={item} testID={`${prefix}-row-${item}`}>
        {item}
      </Text>
    ),
  );
}

export default function KeyedChildrenFixture({ query }: { query: Record<string, string> }) {
  const [items, setItems] = useState(initialRows);
  const [keyed, setKeyed] = useState(true);
  const keyedRows = rows('keyed', items);
  return (
    <View>
      <Pressable
        testID="insert"
        onPress={() => setItems((current) => (current.includes(-1) ? current : [-1, ...current]))}
      >
        <Text>Insert</Text>
      </Pressable>
      <Pressable testID="remove" onPress={() => setItems((current) => current.filter((item) => item !== -1))}>
        <Text>Remove</Text>
      </Pressable>
      <Pressable testID="shrink" onPress={() => setItems((current) => current.slice(0, -1))}>
        <Text>Shrink</Text>
      </Pressable>
      <Pressable testID="clear" onPress={() => setItems([])}>
        <Text>Clear</Text>
      </Pressable>
      <Pressable testID="restore" onPress={() => setItems(initialRows)}>
        <Text>Restore</Text>
      </Pressable>
      <Pressable testID="toggle" onPress={() => setKeyed((value) => !value)}>
        <Text>Toggle</Text>
      </Pressable>
      {query.scroll ? (
        <ScrollView keyedChildren={keyed} horizontal={query.scroll === 'horizontal'} testID="keyed-list">
          {keyedRows}
        </ScrollView>
      ) : (
        <View keyedChildren={keyed} testID="keyed-list">
          {keyedRows}
        </View>
      )}
      <View testID="plain-list">{rows('plain', items)}</View>
    </View>
  );
}
