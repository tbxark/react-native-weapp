import React, { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

const initialItems = Array.from({ length: 100 }, (_, index) => index);
const listLayout = (_data, index) => ({ length: 100, offset: index * 100, index });
const renderItem = ({ item }) => <View testID={`cell-${item}`}><View><Text>{`item ${item}`}</Text></View></View>;

function StaticText() {
  const [count, setCount] = useState(0);
  return <View>
    <View><Text>fixed</Text><View testID="value"><View><Text>{`sample ${count}`}</Text></View></View></View>
    <View><Text>fixed</Text><Text>fixed</Text></View>
    <Pressable testID="advance" onPress={() => setCount((value) => value + 1)}><Text>advance</Text></Pressable>
  </View>;
}

function Fallback() {
  const [step, setStep] = useState(0);
  const values = ['visible', null, ['left', 'right'], 'restored'];
  return <View>
    <View testID="fallback-value"><View><Text>{values[step]}</Text></View></View>
    <Pressable testID="advance" onPress={() => setStep((current) => (current + 1) % values.length)}><Text>advance</Text></Pressable>
  </View>;
}

function DynamicStyle() {
  const [step, setStep] = useState(0);
  const styles = [
    { color: '#123456', width: 80 },
    { color: '#654321', width: '60%' },
    { color: '#345678', width: 120 },
  ];
  return <View>
    <View testID="styled" style={[{ padding: 4, width: 40 }, styles[step]]}><View style={styles[step]}><Text>fixed</Text></View></View>
    <Pressable testID="advance" onPress={() => setStep((value) => (value + 1) % styles.length)}><Text>advance</Text></Pressable>
  </View>;
}

function List() {
  const [items, setItems] = useState(initialItems);
  return <View>
    <Pressable testID="insert" onPress={() => setItems((current) => [-1, ...current])}><Text>insert</Text></Pressable>
    <Pressable testID="remove" onPress={() => setItems((current) => current.filter((item) => item !== -1))}><Text>remove</Text></Pressable>
    <FlatList testID="list" data={items} renderItem={renderItem} keyExtractor={(item) => String(item)}
      getItemLayout={listLayout} initialNumToRender={8} windowSize={1} maxToRenderPerBatch={100}
      updateCellsBatchingPeriod={100000} />
  </View>;
}

function Deep({ depth }) {
  const [count, setCount] = useState(0);
  let child = <View testID="deep-leaf"><View><Text>{`sample ${count}`}</Text></View></View>;
  for (let index = 0; index < depth; index += 1) child = <View>{child}</View>;
  return <>
    <Pressable testID="advance" onPress={() => setCount((value) => value + 1)}><Text>advance</Text></Pressable>
    {child}
  </>;
}

export default function Benchmark({ query }) {
  if (query.scenario === 'static-text') return <StaticText />;
  if (query.scenario === 'fallback') return <Fallback />;
  if (query.scenario === 'dynamic-style') return <DynamicStyle />;
  if (query.scenario === 'list') return <List />;
  return <Deep depth={Number(query.depth)} />;
}
