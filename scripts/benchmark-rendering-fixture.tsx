import React, { useEffect, useState } from 'react';
import { Animated, Easing, FlatList, Pressable, Text, View, useAnimatedValue } from 'react-native';

const thousandItems = Array.from({ length: 1000 }, (_, index) => index);
const rowStyle = { padding: 4, height: 24, backgroundColor: '#eeeeee' };
const textStyle = { fontSize: 12, color: '#222222' };

const initialItems = Array.from({ length: 100 }, (_, index) => index);
const listLayout = (_data, index) => ({ length: 100, offset: index * 100, index });
const renderItem = ({ item }) => (
  <View testID={`cell-${item}`}>
    <View>
      <Text>{`item ${item}`}</Text>
    </View>
  </View>
);

function StaticText() {
  const [count, setCount] = useState(0);
  return (
    <View>
      <View>
        <Text>fixed</Text>
        <View testID="value">
          <View>
            <Text>{`sample ${count}`}</Text>
          </View>
        </View>
      </View>
      <View>
        <Text>fixed</Text>
        <Text>fixed</Text>
      </View>
      <Pressable testID="advance" onPress={() => setCount((value) => value + 1)}>
        <Text>advance</Text>
      </Pressable>
    </View>
  );
}

function Fallback() {
  const [step, setStep] = useState(0);
  const values = ['visible', null, ['left', 'right'], 'restored'];
  return (
    <View>
      <View testID="fallback-value">
        <View>
          <Text>{values[step]}</Text>
        </View>
      </View>
      <Pressable testID="advance" onPress={() => setStep((current) => (current + 1) % values.length)}>
        <Text>advance</Text>
      </Pressable>
    </View>
  );
}

function DynamicStyle() {
  const [step, setStep] = useState(0);
  const styles = [
    { color: '#123456', width: 80 },
    { color: '#654321', width: '60%' },
    { color: '#345678', width: 120 },
  ];
  return (
    <View>
      <View testID="styled" style={[{ padding: 4, width: 40 }, styles[step]]}>
        <View style={styles[step]}>
          <Text>fixed</Text>
        </View>
      </View>
      <Pressable testID="advance" onPress={() => setStep((value) => (value + 1) % styles.length)}>
        <Text>advance</Text>
      </Pressable>
    </View>
  );
}

function List() {
  const [items, setItems] = useState(initialItems);
  return (
    <View>
      <Pressable testID="insert" onPress={() => setItems((current) => [-1, ...current])}>
        <Text>insert</Text>
      </Pressable>
      <Pressable testID="remove" onPress={() => setItems((current) => current.filter((item) => item !== -1))}>
        <Text>remove</Text>
      </Pressable>
      <FlatList
        testID="list"
        data={items}
        renderItem={renderItem}
        keyExtractor={(item) => String(item)}
        getItemLayout={listLayout}
        initialNumToRender={8}
        windowSize={1}
        maxToRenderPerBatch={100}
        updateCellsBatchingPeriod={100000}
      />
    </View>
  );
}

function LargeTree() {
  const [count, setCount] = useState(0);
  return (
    <View>
      <Text testID="value">{`large label ${count}`}</Text>
      <Pressable testID="advance" onPress={() => setCount((value) => value + 1)}>
        <Text>advance</Text>
      </Pressable>
      {thousandItems.map((item) => (
        <View key={item} testID={`cell-large-${item}`} style={rowStyle}>
          <Text style={textStyle}>{`large row ${item}`}</Text>
        </View>
      ))}
    </View>
  );
}

function KeyedList() {
  const [items, setItems] = useState(thousandItems);
  return (
    <View keyedChildren>
      <Pressable
        testID="insert"
        onPress={() => setItems((current) => [...current.slice(0, 500), -1, ...current.slice(500)])}
      >
        <Text>insert</Text>
      </Pressable>
      <Pressable testID="remove" onPress={() => setItems((current) => current.filter((item) => item !== -1))}>
        <Text>remove</Text>
      </Pressable>
      <Pressable
        testID="reorder"
        onPress={() =>
          setItems((current) => {
            const next = [...current];
            [next[500], next[501]] = [next[501], next[500]];
            return next;
          })
        }
      >
        <Text>reorder</Text>
      </Pressable>
      {items.map((item) => (
        <View key={item} testID={`cell-keyed-${item}`} style={rowStyle}>
          <Text style={textStyle}>{`keyed item ${item}`}</Text>
        </View>
      ))}
    </View>
  );
}

function FrequentText() {
  const [count, setCount] = useState(0);
  return (
    <View>
      <Text testID="value">{`frequent ${count}`}</Text>
      <Pressable testID="advance" onPress={() => setCount((value) => value + 1)}>
        <Text>advance</Text>
      </Pressable>
    </View>
  );
}

function Animation60() {
  const progress = useAnimatedValue(0);
  useEffect(() => () => progress.stopAnimation(), [progress]);
  return (
    <View>
      <Animated.View
        testID="animated"
        style={{
          opacity: progress,
          transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 120] }) }],
        }}
      >
        <Text>animated fixture</Text>
      </Animated.View>
      <Pressable
        testID="animate"
        onPress={() =>
          Animated.timing(progress, {
            toValue: 1,
            duration: 960,
            easing: Easing.linear,
            useNativeDriver: false,
          }).start()
        }
      >
        <Text>animate</Text>
      </Pressable>
    </View>
  );
}

function Deep({ depth }) {
  const [count, setCount] = useState(0);
  let child = (
    <View testID="deep-leaf">
      <View>
        <Text>{`sample ${count}`}</Text>
      </View>
    </View>
  );
  for (let index = 0; index < depth; index += 1) child = <View>{child}</View>;
  return (
    <>
      <Pressable testID="advance" onPress={() => setCount((value) => value + 1)}>
        <Text>advance</Text>
      </Pressable>
      {child}
    </>
  );
}

function DeepSiblings({ depth }) {
  const [counts, setCounts] = useState([0, 0]);
  const advanceBoth = () => setCounts((values) => values.map((value) => value + 1));
  return (
    <>
      <Pressable testID="advance-left" onPress={() => setCounts(([left, right]) => [left + 1, right])}>
        <Text>left</Text>
      </Pressable>
      <Pressable testID="advance-both" onPress={advanceBoth}>
        <Text>both</Text>
      </Pressable>
      <Pressable
        testID="advance-batch"
        onPress={() => {
          advanceBoth();
          advanceBoth();
          advanceBoth();
        }}
      >
        <Text>batch</Text>
      </Pressable>
      {counts.map((count, branch) => {
        let child = (
          <View testID={`branch-${branch}`}>
            <View>
              <Text>{`branch ${branch}: ${count}`}</Text>
            </View>
          </View>
        );
        for (let index = 0; index < depth; index++) child = <View>{child}</View>;
        return <React.Fragment key={branch}>{child}</React.Fragment>;
      })}
    </>
  );
}

export default function Benchmark({ query }) {
  if (query.scenario === 'static-text') return <StaticText />;
  if (query.scenario === 'fallback') return <Fallback />;
  if (query.scenario === 'dynamic-style') return <DynamicStyle />;
  if (query.scenario === 'list') return <List />;
  if (query.scenario === 'large-tree') return <LargeTree />;
  if (query.scenario === 'keyed-list') return <KeyedList />;
  if (query.scenario === 'frequent-text') return <FrequentText />;
  if (query.scenario === 'animation-60') return <Animation60 />;
  if (query.scenario === 'deep-siblings') return <DeepSiblings depth={Number(query.depth)} />;
  return <Deep depth={Number(query.depth)} />;
}
